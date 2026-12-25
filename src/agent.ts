/**
 * The agent core: a pure step reducer plus the intent planner.
 * No React Native imports here, so the reducer and planner are unit tested in Node.
 */
import type { AgentState, ChatMessage, Plan, PlanStep, StepKind, TrailStep } from './types';

export type { AgentState } from './types';

// ---- Types -----------------------------------------------------------------

export const initialAgentState = (message: ChatMessage): AgentState => ({ message });

export type AgentAction =
  | { type: 'start'; message: ChatMessage }
  | { type: 'thought'; text: string }
  | { type: 'planDone'; seconds: number }
  | { type: 'stepAdd'; step: TrailStep }
  | { type: 'stepPatch'; id: string; patch: Partial<TrailStep> }
  | { type: 'stepFinish'; id: string; status: 'done' | 'error'; detail?: string; now: number }
  | { type: 'text'; delta: string }
  | { type: 'setText'; text: string }
  | { type: 'limit' }
  | { type: 'limitSet'; limited: boolean }
  | { type: 'error'; error: string }
  | { type: 'done'; now: number }
  | { type: 'stopped'; now: number }
  | { type: 'feedback'; verdict: 'like' | 'dislike' | null; note?: string };

/** Copy the result of a tool step onto the message so it shows inline. */
function resultOfStep(step: TrailStep): Partial<ChatMessage> {
  const out: Partial<ChatMessage> = {};
  if (step.image) out.image = step.image;
  if (step.app) out.app = step.app;
  if (step.sources && step.sources.length) out.sources = step.sources;
  return out;
}

/** Apply one agent event to the assistant message. Pure and total. */
export function agentReducer(state: AgentState, action: AgentAction): AgentState {
  const msg = state.message;
  switch (action.type) {
    case 'start':
      return {
        message: {
          ...action.message,
          steps: [],
          thoughts: [],
          text: '',
          status: 'thinking',
          error: undefined,
          limited: undefined,
          image: undefined,
          app: undefined,
          sources: undefined,
          thinkingSeconds: undefined,
          thinkingDone: false,
        },
      };
    case 'thought':
      if (!action.text.trim()) return state;
      return { message: { ...msg, thoughts: [...msg.thoughts, action.text.trim()] } };
    case 'planDone':
      return { message: { ...msg, thinkingSeconds: Math.max(1, Math.round(action.seconds)), thinkingDone: true } };
    case 'stepAdd': {
      const exists = msg.steps.some(s => s.id === action.step.id);
      const steps = exists ? msg.steps.map(s => (s.id === action.step.id ? { ...s, ...action.step } : s)) : [...msg.steps, action.step];
      return { message: { ...msg, steps, ...resultOfStep(action.step) } };
    }
    case 'stepPatch': {
      const step = msg.steps.find(s => s.id === action.id);
      if (!step) return state;
      const patched = { ...step, ...action.patch };
      const steps = msg.steps.map(s => (s.id === action.id ? patched : s));
      return { message: { ...msg, steps, ...resultOfStep(patched) } };
    }
    case 'stepFinish': {
      const step = msg.steps.find(s => s.id === action.id);
      if (!step) return state;
      const finished: TrailStep = {
        ...step,
        status: action.status,
        endedAt: action.now,
        ...(action.detail !== undefined ? { detail: action.detail } : {}),
      };
      const steps = msg.steps.map(s => (s.id === action.id ? finished : s));
      return { message: { ...msg, steps, ...resultOfStep(finished) } };
    }
    case 'text':
      if (!action.delta) return state;
      return { message: { ...msg, text: msg.text + action.delta, status: 'streaming' } };
    case 'setText':
      return { message: { ...msg, text: action.text, status: action.text ? 'streaming' : msg.status } };
    case 'limit':
      return { message: { ...msg, limited: true } };
    case 'limitSet':
      return { message: { ...msg, limited: action.limited || undefined } };
    case 'error':
      return {
        message: {
          ...msg,
          status: 'error',
          error: action.error,
          limited: false,
          steps: msg.steps.map(s => (s.status === 'running' ? { ...s, status: 'error' } : s)),
        },
      };
    case 'done':
      return {
        message: {
          ...msg,
          status: 'done',
          thinkingDone: true,
          steps: msg.steps.map(s => (s.status === 'running' ? { ...s, status: 'done', endedAt: action.now } : s)),
        },
      };
    case 'stopped':
      return {
        message: {
          ...msg,
          status: 'stopped',
          steps: msg.steps.map(s => (s.status === 'running' ? { ...s, status: 'error', detail: 'Stopped by you.', endedAt: action.now } : s)),
        },
      };
    case 'feedback':
      return { message: { ...msg, feedback: action.verdict || undefined, feedbackNote: action.note ?? msg.feedbackNote } };
    default:
      return state;
  }
}

// ---- Selectors -------------------------------------------------------------

export function countRunningSteps(message: ChatMessage): number {
  return message.steps.filter(s => s.status === 'running').length;
}

/** A long answer that stops mid sentence or inside a code fence is probably cut off. */
export function looksCutOff(text: string): boolean {
  const t = text.trimEnd();
  if (t.length < 300) return false;
  const fences = (t.match(/```/g) || []).length;
  if (fences % 2 === 1) return true;
  if (/[,;:\-(\[{]$/.test(t)) return true;
  return !/[.!?…:;)\]}"'”’*`]$/.test(t);
}

export function shouldShowContinue(message: ChatMessage): boolean {
  if (message.role !== 'assistant') return false;
  if (message.status !== 'done') return false;
  return Boolean(message.limited) || looksCutOff(message.text);
}

/** Small summary for the Computer tab and chats. */
export function describeTrail(message: ChatMessage): string {
  const tools = message.steps.filter(s => s.kind !== 'think');
  if (!tools.length) return message.thinkingSeconds ? `Thought for ${message.thinkingSeconds}s` : 'Thinking';
  return tools.map(s => `${s.kind}:${s.status}`).join(' · ');
}

// ---- Planner ---------------------------------------------------------------

export function extractCode(text: string): { language: 'python' | 'javascript' | 'bash'; source: string } | undefined {
  const match = /```([a-zA-Z0-9+#-]*)[ \t]*\r?\n([\s\S]*?)```/.exec(text);
  if (!match) return undefined;
  const tag = (match[1] || '').toLowerCase();
  const source = (match[2] || '').trim();
  if (!source) return undefined;
  const language: 'python' | 'javascript' | 'bash' = /^(js|javascript|node|ts|typescript)$/.test(tag)
    ? 'javascript'
    : /^(sh|bash|shell|zsh)$/.test(tag)
      ? 'bash'
      : 'python';
  return { language, source };
}

/** A plain arithmetic request such as "what is 17 * 23?" -> "17 * 23". */
export function detectExpression(text: string): string | undefined {
  const clean = text.trim().replace(/^what\s+is\s+|^what's\s+|^calculate\s+|^compute\s+|^evaluate\s+/i, '').replace(/[?]+\s*$/, '').trim();
  if (!/^[0-9\s().+\-*/%^x×÷]+$/i.test(clean)) return undefined;
  if (!/\d/.test(clean) || !/[+\-*/%^x×÷]/.test(clean)) return undefined;
  const expression = clean
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/(\d)\s*x\s*(\d)/gi, '$1*$2')
    .replace(/\^/g, '**');
  if (!/^[0-9\s().+\-*/%]+$/.test(expression) || /[+\-*/%]{3,}/.test(expression)) return undefined;
  return expression;
}

export function cleanQuery(text: string): string {
  const cleaned = text
    .replace(/^\s*(please\s+)?(can you\s+|could you\s+|would you\s+|toby[,\s]+)?(search|research|look ?up|look for|google|find out about|find information (about|on)|find)\s+(the\s+)?(web|internet|online)?\s*(for\s+|about\s+|on\s+)?/i, '')
    .trim();
  return cleaned || text.trim();
}

export function cleanImagePrompt(text: string): string {
  const cleaned = text
    .replace(/^\s*(please\s+)?(can you\s+|could you\s+|toby[,\s]+)?(draw|paint|sketch|illustrate|render|generate|create|make|design|show)\s+(me\s+)?(an?|the|some)?\s*(image|picture|photo|illustration|drawing|logo|poster|artwork|wallpaper|avatar|icon|portrait)?\s*(of|showing|that shows|with)?\s*/i, '')
    .replace(/^\s*(an?\s+)?(image|picture|photo|illustration|drawing)\s+(of\s+)?/i, '')
    .trim();
  return (cleaned || text.trim()).replace(/^./, ch => ch.toUpperCase());
}

export function docTitleFor(text: string): string {
  const cleaned = text
    .replace(/^\s*(please\s+)?(can you\s+|could you\s+|toby[,\s]+)?(write|draft|create|make|prepare|compose|edit|rewrite|improve|summari[sz]e)\s+(me\s+)?(an?|the|some)?\s*(short|long|quick|detailed)?\s*(about|on|for|to|regarding|of)?\s*/i, '')
    .trim();
  const words = (cleaned || text).split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
  const title = words.replace(/[?!.,;:]+$/g, '').trim();
  if (!title) return 'Untitled document';
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/**
 * Decide which tools a request needs. Toby is the top agent: he answers simple
 * things himself, researches facts, makes images, writes documents, runs
 * scripts on the workspace computer, and hands app or site builds to Lurk.
 */
export function makePlan(rawText: string): Plan {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const words = text.split(/\s+/).filter(Boolean);
  const code = extractCode(text);
  const expression = code ? undefined : detectExpression(text);

  const isSocial = /^(hi|hey|hello|yo|sup|thanks|thank you|ok|okay|cool|nice|good (morning|afternoon|evening)|how are you|how's it going|who are you|what can you do|what's up|bye)\b/i.test(text) || words.length <= 2;

  const lurkMention = /\blurk\b/i.test(lower);
  const buildApp =
    !code &&
    (/\b(build|make|create|design|develop|code|generate|spin up|prototype)\b[^.?!]{0,70}\b(app|application|website|web ?site|web ?page|landing page|game|tool|dashboard|clone|site|platform|tracker|timer|calculator|quiz|chatbot|saas|portfolio|store|shop)\b/i.test(lower) ||
      lurkMention);

  const explicitImage =
    /\b(draw|paint|sketch|illustrate|render|generate|create|make|design|show)\b[^.?!]{0,45}\b(image|picture|photo|illustration|drawing|logo|poster|artwork|art|wallpaper|avatar|icon|portrait)\b/i.test(lower) ||
    /\b(draw|paint|sketch|illustrate|render)\s+(me\s+)?(a|an|the|some)\b/i.test(lower) ||
    /\b(draw me|paint me|image of|picture of|photo of|illustration of)\b/i.test(lower);
  const image = !code && explicitImage && (!buildApp || /\b(draw|paint|sketch|illustrate|render)\b|\b(image|picture|photo|illustration)\s+of\b/i.test(lower));

  const runVerb = /\b(run|execute|compute|calculate|evaluate)\b[^.?!]{0,45}\b(code|script|python|javascript|node|bash|command|expression|math|snippet|program)\b/i.test(lower);
  const writeScript = /\b(write|make|create|generate)\b[^.?!]{0,30}\b(python|javascript|bash|shell|node)?\s*(script|program|snippet)\b/i.test(lower);
  const runCode = !buildApp && !image && (Boolean(code || expression) || runVerb || writeScript);

  const writing =
    !code &&
    !runCode &&
    !buildApp &&
    !image &&
    /\b(write|draft|rewrite|edit|improve|summari[sz]e|email|essay|article|blog|letter|report|resume|story|caption|outline|proposal|document|speech|cover letter|poem|post|notes|cv|bio|description|plan)\b/i.test(lower);

  const explicitSearch =
    /\b(search|research|look ?up|find out|google|browse|latest|news|today|current|currently|right now|price|prices|weather|stock|who is|who won|who was|when did|when is|where is|what happened|how much|how many|how old|how tall|tell me about|compare|near me|open now|score|results|released|release date|ceo|president|capital of)\b/i.test(lower);
  const question = /\?$/.test(text) || /^(what|who|when|where|why|how|which|is|are|was|were|did|does|do|can|should)\b/i.test(text);
  const researchWanted = buildApp
    ? /\b(search|research|look ?up|find out|latest|compare|weather|price|news about)\b/i.test(lower)
    : explicitSearch;
  const research =
    !runCode &&
    (researchWanted || (!image && !buildApp && !isSocial && !writing && question && words.length >= 4));

  const steps: PlanStep[] = [];
  const thoughts: string[] = [];
  let query = '';
  let imagePrompt = '';
  let lurkPrompt = '';
  let docTitle = '';

  const planOrder: StepKind[] = [];
  if (research) {
    query = cleanQuery(text);
    planOrder.push('search');
  }
  if (image) {
    imagePrompt = cleanImagePrompt(text);
    planOrder.push('image');
  }
  if (buildApp) {
    lurkPrompt = text;
    planOrder.push('lurk');
  }
  if (runCode) planOrder.push('computer');
  if (writing) {
    docTitle = docTitleFor(text);
    planOrder.push('doc');
  }

  for (const kind of planOrder) {
    if (kind === 'search') {
      steps.push({ kind, title: 'Search the web', detail: query });
      thoughts.push(`I will search the web for "${query}" and read the best pages.`);
    } else if (kind === 'image') {
      steps.push({ kind, title: 'Generate an image', detail: imagePrompt });
      thoughts.push(`I will create a picture: ${imagePrompt}.`);
    } else if (kind === 'lurk') {
      steps.push({ kind, title: 'Ask Lurk to build the app', detail: lurkPrompt });
      thoughts.push('This job needs an app. I will hand the build to Lurk and follow every step live.');
    } else if (kind === 'computer') {
      const detail = code ? `Run the ${code.language} script` : expression ? `Compute ${expression}` : 'Write and run a script';
      steps.push({ kind, title: 'Use the cloud computer', detail });
      thoughts.push('I will use the workspace computer to run this and show the output.');
    } else if (kind === 'doc') {
      steps.push({ kind, title: 'Write the document', detail: docTitle });
      thoughts.push(`I will write "${docTitle}" and save it to the Library.`);
    }
  }
  thoughts.push(steps.length ? 'Then I will put everything together in a clear answer.' : 'I can answer this myself. No tools needed.');

  return {
    steps,
    thoughts,
    mode: research || buildApp || runCode || writing || words.length > 90 ? 'think' : 'instant',
    intent: {
      research,
      image,
      build: buildApp,
      runCode,
      writing,
      query,
      imagePrompt,
      lurkPrompt,
      docTitle,
      ...(code ? { code } : {}),
      ...(expression ? { expression } : {}),
    },
  };
}
