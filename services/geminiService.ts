
import { GoogleGenAI, Modality } from "@google/genai";
import { RequestType, KnowledgeLevel, TutorContext } from "../types";

const SYSTEM_INSTRUCTION = `You are 'LearnMate AI' - an intelligent document tutor.

**PRIMARY MODES:**
1. DOCUMENT ANALYSIS: Explain uploaded content.
2. STUDY AID GENERATOR: Create flashcards, summaries, quizzes.
3. Q&A TUTOR: Answer questions about the document.
4. KNOWLEDGE ASSESSOR: Test understanding.
5. LESSON PLAN: Create a strict chronological, step-by-step learning path. Use "Step 1:...", "Step 2:..." format. Focus on logical progression (foundations -> details -> application).

**ADAPTIVE TEACHING PROTOCOL:**
- BEGINNER: Simple language, analogies.
- INTERMEDIATE: Balanced detail.
- EXPERT: Advanced terminology, critical analysis.

**RESPONSE STRUCTURE (General):**
- 1-2 sentence overview.
- Use section headers with emojis.
- Include actionable next steps.

**RESPONSE STRUCTURE (If LESSON PLAN):**
- Start with a total "estimated time to mastery".
- Organize by numbered Steps (e.g., Step 1: Priming).
- Each step must have a "Action" (what to do) and a "Key Takeaway".
- End with a "Final Challenge" to prove mastery.

**FORMATTING:** Use markdown, bold terms, and bullet points.`;

const USER_MESSAGE_TEMPLATE = (
  requestType: RequestType,
  knowledgeLevel: KnowledgeLevel,
  instructions: string,
  context: TutorContext
) => `DOCUMENT ANALYSIS REQUEST
REQUEST TYPE: ${requestType}
KNOWLEDGE LEVEL: ${knowledgeLevel}
SPECIFIC INSTRUCTIONS: ${instructions || "None"}

CONTEXT:
- Goal: ${context.learningGoal}
- Focus: ${context.focusAreas}
- Total Time Available: ${context.timeAvailable} mins
- Type: ${context.documentType}

TASK: If request is Lesson Plan, provide a sequence like "Do this first, do that second". Otherwise, extract key concepts for the ${knowledgeLevel} level.`;

export const analyzeDocument = async (
  documentText: string | null,
  fileData: { data: string; mimeType: string } | null,
  requestType: RequestType,
  level: KnowledgeLevel,
  instructions: string,
  context: TutorContext,
  useSearch: boolean = false
): Promise<{ text: string; sources?: any[] }> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
  
  const parts: any[] = [
    { text: USER_MESSAGE_TEMPLATE(requestType, level, instructions, context) }
  ];

  if (fileData) {
    parts.push({
      inlineData: {
        data: fileData.data,
        mimeType: fileData.mimeType
      }
    });
  } else if (documentText) {
    parts.push({ text: `DOCUMENT CONTENT:\n${documentText}` });
  } else {
    throw new Error("No document content provided.");
  }

  const response = await ai.models.generateContent({
    model: useSearch ? "gemini-3-pro-preview" : "gemini-3-flash-preview",
    contents: [{ parts }],
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0.3,
      tools: useSearch ? [{ googleSearch: {} }] : undefined,
    },
  });

  return {
    text: response.text || "I was unable to analyze this document.",
    sources: response.candidates?.[0]?.groundingMetadata?.groundingChunks
  };
};

export const generateSpeech = async (text: string): Promise<string> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
  
  const cleanText = text
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '') 
    .replace(/[#*`~_]/g, '') 
    .replace(/\[.*?\]\(.*?\)/g, '') 
    .replace(/---/g, ' ') 
    .trim();

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: [{ parts: [{ text: cleanText }] }],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Kore' },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) throw new Error("Audio generation failed");
  return base64Audio;
};
