
import React, { useState, useEffect, useRef } from 'react';
import { RequestType, KnowledgeLevel, TutorContext, AnalysisSession } from './types';
import { analyzeDocument, generateSpeech } from './services/geminiService';

// --- Utility: Audio Decoding ---
function decodeBase64(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(data: Uint8Array, ctx: AudioContext): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const buffer = ctx.createBuffer(1, dataInt16.length, 24000);
  const channelData = buffer.getChannelData(0);
  for (let i = 0; i < dataInt16.length; i++) {
    channelData[i] = dataInt16[i] / 32768.0;
  }
  return buffer;
}

// --- Components ---

const LoadingIndicator = ({ message }: { message?: string }) => (
  <div className="flex flex-col items-center justify-center p-12 space-y-6">
    <div className="relative">
      <div className="w-16 h-16 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
      <div className="absolute inset-0 flex items-center justify-center">
        <i className="fa-solid fa-brain text-indigo-400 animate-pulse"></i>
      </div>
    </div>
    <div className="text-center">
      <p className="text-slate-800 font-bold">{message || "Thinking..."}</p>
      <p className="text-xs text-slate-400 mt-1">This might take a few seconds</p>
    </div>
  </div>
);

const MarkdownViewer: React.FC<{ content: string }> = ({ content }) => {
  const formatted = content
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/^# (.*$)/gm, '<h1>$1</h1>')
    .replace(/^## (.*$)/gm, '<h2>$1</h2>')
    .replace(/^### (.*$)/gm, '<h3>$1</h3>')
    .replace(/^---$/gm, '<hr class="my-6 border-slate-200" />')
    .replace(/^- (.*$)/gm, '<li>$1</li>')
    .replace(/\n\n/g, '</p><p>')
    .replace(/\n/g, '<br/>');

  return (
    <div 
      className="markdown-content bg-white p-8 md:p-10 rounded-3xl shadow-sm border border-slate-100 leading-relaxed"
      dangerouslySetInnerHTML={{ __html: `<p>${formatted}</p>` }}
    />
  );
};

const AudioWaveIcon = () => (
  <div className="flex items-end gap-[2px] h-3 w-4">
    <div className="w-[2px] bg-white animate-[bounce_0.6s_infinite_0.1s] h-1"></div>
    <div className="w-[2px] bg-white animate-[bounce_0.6s_infinite_0.2s] h-3"></div>
    <div className="w-[2px] bg-white animate-[bounce_0.6s_infinite_0.3s] h-2"></div>
    <div className="w-[2px] bg-white animate-[bounce_0.6s_infinite_0.4s] h-1.5"></div>
  </div>
);

// --- Main App ---

interface AttachedFile {
  data: string;
  mimeType: string;
  name: string;
}

const App: React.FC = () => {
  const [documentText, setDocumentText] = useState('');
  const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null);
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [useSearch, setUseSearch] = useState(false);
  const [requestType, setRequestType] = useState<RequestType>(RequestType.EXPLAIN);
  const [level, setLevel] = useState<KnowledgeLevel>(KnowledgeLevel.BEGINNER);
  const [instructions, setInstructions] = useState('');
  const [context, setContext] = useState<TutorContext>({
    timeAvailable: '30',
    learningGoal: 'General understanding',
    focusAreas: 'Key concepts',
    outputFormat: 'Markdown',
    documentType: 'Document'
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [response, setResponse] = useState<string | null>(null);
  const [sources, setSources] = useState<any[]>([]);
  const [history, setHistory] = useState<AnalysisSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);

  const stopAudio = () => {
    if (audioSourceRef.current) {
      try { audioSourceRef.current.stop(); } catch (e) {}
      audioSourceRef.current = null;
    }
    setIsAudioPlaying(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsReadingFile(true);
    const isPDF = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (isPDF) {
        setAttachedFile({ data: result.split(',')[1], mimeType: 'application/pdf', name: file.name });
        setDocumentText(''); 
      } else {
        setDocumentText(result);
        setAttachedFile(null); 
      }
      setIsReadingFile(false);
    };
    if (isPDF) reader.readAsDataURL(file);
    else reader.readAsText(file);
    if (e.target) e.target.value = '';
  };

  const handleStartAnalysis = async () => {
    if (!documentText.trim() && !attachedFile) {
      alert('Attach a PDF or paste text first!');
      return;
    }
    stopAudio();
    setIsLoading(true);
    setResponse(null);
    setSources([]);
    try {
      const result = await analyzeDocument(
        documentText || null, 
        attachedFile ? { data: attachedFile.data, mimeType: attachedFile.mimeType } : null,
        requestType, level, instructions, context, useSearch
      );
      setResponse(result.text);
      if (result.sources) setSources(result.sources);
      const title = attachedFile ? attachedFile.name : (documentText.slice(0, 30) + '...');
      const newSession: AnalysisSession = {
        id: Date.now().toString(),
        title,
        timestamp: Date.now(),
        requestType,
        level,
        response: result.text
      };
      setHistory(prev => [newSession, ...prev]);
      setActiveSessionId(newSession.id);
    } catch (error) {
      console.error(error);
      alert('Tutoring failed. Try a smaller file.');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePlayAudio = async () => {
    if (isAudioPlaying) { stopAudio(); return; }
    if (!response || isAudioLoading) return;
    setIsAudioLoading(true);
    try {
      const base64Audio = await generateSpeech(response);
      if (!audioContextRef.current) audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      const ctx = audioContextRef.current;
      if (ctx.state === 'suspended') await ctx.resume();
      const audioBuffer = await decodeAudioData(decodeBase64(base64Audio), ctx);
      stopAudio(); 
      const sourceNode = ctx.createBufferSource();
      sourceNode.buffer = audioBuffer;
      sourceNode.connect(ctx.destination);
      sourceNode.onended = () => setIsAudioPlaying(false);
      audioSourceRef.current = sourceNode;
      sourceNode.start();
      setIsAudioPlaying(true);
    } catch (error) {
      alert("Audio generation failed.");
    } finally {
      setIsAudioLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden text-slate-900 selection:bg-indigo-100">
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between z-30 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="bg-indigo-600 w-12 h-12 rounded-2xl flex items-center justify-center text-white shadow-xl shadow-indigo-100 rotate-3">
            <i className="fa-solid fa-graduation-cap text-xl"></i>
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight flex items-center gap-2">LearnMate <span className="text-indigo-600">AI</span></h1>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Cognitive Learning Interface</p>
          </div>
        </div>
        <button onClick={() => window.location.reload()} className="px-4 py-2 bg-slate-50 text-slate-600 rounded-xl text-xs font-black uppercase border border-slate-200"><i className="fa-solid fa-plus mr-2"></i> Reset</button>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-80 bg-white border-r border-slate-200 flex flex-col hidden xl:flex overflow-y-auto scrollbar-hide">
          <div className="p-6 space-y-8">
            <div>
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 block">Advanced Tools</label>
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Deep Research</span>
                <button onClick={() => setUseSearch(!useSearch)} className={`w-10 h-5 rounded-full relative transition-all ${useSearch ? 'bg-indigo-600' : 'bg-slate-300'}`}>
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all ${useSearch ? 'left-5.5' : 'left-0.5'}`}></div>
                </button>
              </div>
            </div>
            <h2 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4">Past Sessions</h2>
            <div className="space-y-3">
              {history.map(session => (
                <button key={session.id} onClick={() => { stopAudio(); setResponse(session.response); setActiveSessionId(session.id); }}
                  className={`w-full text-left p-4 rounded-2xl border transition-all ${activeSessionId === session.id ? 'bg-indigo-600 border-indigo-600 shadow-lg text-white' : 'bg-white border-slate-100 text-slate-600'}`}>
                  <div className="font-bold truncate text-xs mb-1">{session.title}</div>
                  <span className="text-[9px] font-black uppercase opacity-80">{session.requestType}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        <main className="flex-1 flex flex-col md:flex-row overflow-hidden bg-slate-50/50">
          <section className="w-full md:w-[400px] bg-white border-r border-slate-200 overflow-y-auto p-8 space-y-10 scrollbar-hide">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-slate-400 uppercase tracking-widest">Document Source</label>
                <button onClick={() => fileInputRef.current?.click()} disabled={isReadingFile} className="text-xs font-black text-indigo-600"><i className="fa-solid fa-file-pdf mr-1"></i> {isReadingFile ? "Reading..." : "Attach PDF"}</button>
                <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".pdf,.txt" className="hidden" />
              </div>
              {attachedFile ? (
                <div className="bg-indigo-50 border-2 border-indigo-100 rounded-3xl p-6 flex items-center justify-between group animate-in zoom-in">
                  <div className="flex items-center gap-4 truncate">
                    <div className="bg-white w-10 h-10 rounded-xl flex items-center justify-center text-indigo-600 border border-indigo-100"><i className="fa-solid fa-file-pdf"></i></div>
                    <div className="truncate"><p className="text-sm font-black truncate">{attachedFile.name}</p></div>
                  </div>
                  <button onClick={() => setAttachedFile(null)} className="text-slate-300 hover:text-red-500"><i className="fa-solid fa-circle-xmark text-lg"></i></button>
                </div>
              ) : (
                <textarea value={documentText} onChange={(e) => setDocumentText(e.target.value)} placeholder="Paste notes here..." className="w-full h-40 p-6 text-sm bg-slate-50 border-2 border-slate-100 rounded-3xl focus:bg-white focus:border-indigo-600 outline-none transition-all resize-none" />
              )}
            </div>

            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Learning Goal</label>
                <select value={requestType} onChange={(e) => setRequestType(e.target.value as RequestType)} className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl text-xs font-black outline-none focus:border-indigo-600">
                  {Object.values(RequestType).map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Target Level</label>
                  <select value={level} onChange={(e) => setLevel(e.target.value as KnowledgeLevel)} className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl text-xs font-black outline-none">
                    {Object.values(KnowledgeLevel).map(l => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Time (Mins)</label>
                  <input type="number" value={context.timeAvailable} onChange={(e) => setContext({...context, timeAvailable: e.target.value})} className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl text-xs font-black outline-none" />
                </div>
              </div>
            </div>

            <button onClick={handleStartAnalysis} disabled={isLoading} className="w-full h-16 bg-indigo-600 text-white rounded-3xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-4 hover:scale-[1.02] active:scale-95 transition-all disabled:opacity-50">
              {isLoading ? <i className="fa-solid fa-spinner animate-spin"></i> : <><i className="fa-solid fa-wand-magic-sparkles"></i> Analyze & Plan</>}
            </button>
          </section>

          <section className="flex-1 overflow-y-auto p-6 md:p-12 scrollbar-hide">
            <div className="max-w-3xl mx-auto space-y-8">
              {isLoading ? <LoadingIndicator message="Architecting your learning path..." /> : !response ? (
                <div className="flex flex-col items-center justify-center py-40 opacity-20 text-center"><i className="fa-solid fa-book-sparkles text-8xl mb-6"></i><h3 className="text-2xl font-black">Feed the AI</h3></div>
              ) : (
                <div className="animate-in fade-in slide-in-from-bottom-5">
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-black flex items-center gap-3"><div className="w-1.5 h-6 bg-indigo-600 rounded-full"></div> Tutor's Insights</h2>
                    <div className="flex gap-2">
                      <button onClick={handlePlayAudio} disabled={isAudioLoading} className={`px-5 py-2 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 transition-all ${isAudioPlaying ? 'bg-red-500 text-white' : 'bg-indigo-600 text-white'}`}>
                        {isAudioLoading ? <i className="fa-solid fa-spinner animate-spin"></i> : isAudioPlaying ? 'Stop' : 'Listen'}
                      </button>
                    </div>
                  </div>
                  <MarkdownViewer content={response} />
                </div>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};

export default App;
