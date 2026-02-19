
export enum RequestType {
  EXPLAIN = 'Explain This',
  LESSON_PLAN = 'Lesson Plan (Step-by-Step)',
  STUDY_GUIDE = 'Create Study Guide',
  GENERATE_QA = 'Generate Q&A',
  SUMMARIZE = 'Summarize',
  TEST_KNOWLEDGE = 'Test My Knowledge',
  CUSTOM = 'Custom Request'
}

export enum KnowledgeLevel {
  BEGINNER = 'Beginner',
  INTERMEDIATE = 'Intermediate',
  EXPERT = 'Expert'
}

export interface TutorContext {
  timeAvailable: string;
  learningGoal: string;
  focusAreas: string;
  outputFormat: string;
  documentType: string;
}

export interface AnalysisSession {
  id: string;
  title: string;
  timestamp: number;
  requestType: RequestType;
  level: KnowledgeLevel;
  response: string;
}
