/** Shared data types for Toby. */

export type Source = { url: string; title: string; site?: string; snippet?: string };

export type StepKind = 'think' | 'search' | 'image' | 'doc' | 'computer' | 'lurk';
export type StepStatus = 'running' | 'done' | 'error';

export type StepImage = { prompt: string; url: string; demo?: boolean };
export type StepApp = { title: string; url: string };
export type StepDoc = { id: string; title: string };

export type TrailStep = {
  id: string;
  kind: StepKind;
  /** Short label, for example "Search the web". */
  title: string;
  /** Secondary text: the query, the image prompt, the build prompt, the command. */
  detail?: string;
  status: StepStatus;
  startedAt?: number;
  endedAt?: number;
  /** Live sub-lines: sites read, Lurk steps and thinking, command output. */
  lines?: string[];
  sources?: Source[];
  image?: StepImage;
  app?: StepApp;
  doc?: StepDoc;
  /** Text output of a computer run or a document draft. */
  output?: string;
};

export type ChatImage = { prompt: string; url: string; demo?: boolean };
export type ChatApp = { title: string; url: string };

export type MessageStatus = 'thinking' | 'streaming' | 'done' | 'error' | 'stopped';

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  /** Trail shown above the answer. Empty for user messages. */
  steps: TrailStep[];
  /** Short plan paragraphs Toby shows while he thinks. */
  thoughts: string[];
  thinkingSeconds?: number;
  thinkingDone?: boolean;
  status: MessageStatus;
  error?: string;
  /** The answer stopped at the model output limit, or looks cut off. */
  limited?: boolean;
  image?: ChatImage;
  app?: ChatApp;
  sources?: Source[];
  feedback?: 'like' | 'dislike';
  feedbackNote?: string;
};

export type AgentState = { message: ChatMessage };

export type PlanStep = { kind: StepKind; title: string; detail?: string };

export type Plan = {
  steps: PlanStep[];
  thoughts: string[];
  mode: 'instant' | 'think';
  /** What the planner understood, used by the runner. */
  intent: {
    research: boolean;
    image: boolean;
    build: boolean;
    runCode: boolean;
    writing: boolean;
    query: string;
    imagePrompt: string;
    lurkPrompt: string;
    docTitle: string;
    code?: { language: 'python' | 'javascript' | 'bash'; source: string };
    expression?: string;
  };
};

export type WorkspaceFile = {
  name: string;
  language: string;
  content: string;
  createdAt: string;
};

export type WorkspaceRun = {
  id: string;
  command: string;
  language: string;
  status: StepStatus;
  output?: string;
  startedAt: string;
  endedAt?: string;
};

export type Workspace = { files: WorkspaceFile[]; runs: WorkspaceRun[] };

export type LibraryItem = {
  id: string;
  kind: 'app' | 'image' | 'doc';
  title: string;
  subtitle?: string;
  url?: string;
  content?: string;
  demo?: boolean;
  createdAt: string;
  chatId?: string;
};

export type Routine = {
  id: string;
  title: string;
  prompt: string;
  /** HH:MM in the device local time, 24 hour clock. */
  time: string;
  repeat: 'daily' | 'once';
  enabled: boolean;
  lastRunAt?: string;
  lastResult?: string;
  /** ISO date for a once routine that already ran. */
  doneAt?: string;
};

export type BotProfile = { name: string; personality: string; notifications: boolean };

export type Chat = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  workspace: Workspace;
  library: LibraryItem[];
};

export const emptyWorkspace = (): Workspace => ({ files: [], runs: [] });

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export function titleFromText(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New chat';
  return clean.length > 48 ? `${clean.slice(0, 45).trimEnd()}…` : clean;
}

export function spaceTitleFromDoc(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
  return clean.slice(0, 60) || 'Untitled document';
}
