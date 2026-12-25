/** Local storage for chats, profile, routines and the demo chat. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { BotProfile, Chat, Routine } from './types';
import { newId } from './types';

const KEYS = {
  chats: 'toby.chats.v1',
  profile: 'toby.profile.v1',
  onboarded: 'toby.onboarded.v1',
  routines: 'toby.routines.v1',
  demo: 'toby.demo.v1',
};

export const DEFAULT_PROFILE: BotProfile = {
  name: 'Toby',
  personality: 'Friendly, warm and direct. Short clear answers in plain words. Helpful like a smart friend.',
  notifications: false,
};

export const STARTER_PROMPTS = [
  'Research the latest AI news and sum it up for me',
  'Draw a cozy cabin in the snow at sunset',
  'Build me a habit tracker web app',
  'Write a short email asking for a meeting',
  'Run a Python script that lists prime numbers under 50',
];

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage full or unavailable: the screen keeps data in memory. */
  }
}

export const loadChats = () => readJson<Chat[]>(KEYS.chats, []).then(list => (Array.isArray(list) ? list : []));
export const saveChats = (chats: Chat[]) => writeJson(KEYS.chats, chats);

export async function loadProfile(): Promise<BotProfile> {
  const profile = await readJson<Partial<BotProfile>>(KEYS.profile, {});
  return {
    name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim() : DEFAULT_PROFILE.name,
    personality: typeof profile.personality === 'string' ? profile.personality : DEFAULT_PROFILE.personality,
    notifications: Boolean(profile.notifications),
  };
}
export const saveProfile = (profile: BotProfile) => writeJson(KEYS.profile, profile);

export async function loadOnboarded(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEYS.onboarded)) === '1';
  } catch {
    return false;
  }
}
export async function saveOnboarded(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS.onboarded, '1');
  } catch {
    /* ignore */
  }
}

export async function loadRoutines(): Promise<Routine[]> {
  const list = await readJson<Routine[]>(KEYS.routines, []);
  return Array.isArray(list) ? list.filter(r => r && typeof r.id === 'string' && typeof r.prompt === 'string') : [];
}
export const saveRoutines = (routines: Routine[]) => writeJson(KEYS.routines, routines);

/** The demo chat is added once, for screenshots and for a first look at the trail. */
export async function shouldSeedDemo(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEYS.demo)) !== '1';
  } catch {
    return false;
  }
}
export async function markDemoSeeded(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS.demo, '1');
  } catch {
    /* ignore */
  }
}

export function makeDemoChat(): Chat {
  const now = new Date();
  const iso = new Date(now.getTime() - 60_000).toISOString();
  const sources = [
    { title: 'GNX Search 1.0 · release notes', url: 'https://example.com/gnx-search', site: 'example.com' },
    { title: 'Genex newsroom', url: 'https://example.com/genex-news', site: 'example.com' },
    { title: 'AI agent weekly', url: 'https://example.com/ai-weekly', site: 'example.com' },
  ];
  const assistantId = 'demo-assistant';
  const ask = 'Find the latest AI agent news, draw a cozy cabin, and build me a habit tracker app.';
  return {
    id: 'demo-chat',
    title: 'Meet Toby',
    createdAt: iso,
    updatedAt: new Date(now.getTime() - 30_000).toISOString(),
    workspace: {
      files: [{ name: 'hello.py', language: 'python', content: 'print("Hello from Toby\'s workspace")', createdAt: iso }],
      runs: [{ id: 'demo-run', command: 'Run python script', language: 'python', status: 'done', output: "Hello from Toby's workspace", startedAt: iso, endedAt: iso }],
    },
    library: [
      { id: 'demo-lib-app', kind: 'app', title: 'Habit Tracker', subtitle: 'Built with Lurk', url: 'https://lurk-vibe.vercel.app', createdAt: iso, chatId: 'demo-chat' },
      { id: 'demo-lib-image', kind: 'image', title: 'Cozy cabin in the snow at sunset', subtitle: 'GNX Image 1.0', demo: true, createdAt: iso, chatId: 'demo-chat' },
      { id: 'demo-lib-doc', kind: 'doc', title: 'Weekly AI agent brief', subtitle: '142 words', content: 'A short brief about the latest AI agent news.', createdAt: iso, chatId: 'demo-chat' },
    ],
    messages: [
      { id: 'demo-user', role: 'user', text: ask, createdAt: iso, steps: [], thoughts: [], status: 'done' },
      {
        id: assistantId,
        role: 'assistant',
        createdAt: iso,
        text: "Here is what I found and made for you.\n\n**AI agents this week:** Genex shipped GNX Search 1.0, Lurk added live build steps, and Toby now runs every part of a job in one place. Agents are moving from chat answers to real work: research, images, documents and finished apps.\n\n**Your image:** a cozy cabin in the snow at sunset is shown above.\n\n**Your app:** Lurk built the **Habit Tracker** and it is ready to preview. Tap the Preview button to try it, or open the link below.",
        status: 'done',
        thinkingSeconds: 6,
        thinkingDone: true,
        thoughts: [
          'I will search the web for the latest AI agent news and read the best pages.',
          'I will create a picture: a cozy cabin in the snow at sunset.',
          'This job needs an app. I will hand the build to Lurk and follow every step live.',
          'Then I will put everything together in a clear answer.',
        ],
        steps: [
          { id: 'think', kind: 'think', title: 'Thinking', status: 'done', startedAt: now.getTime() - 60000, endedAt: now.getTime() - 54000, detail: 'Thought for 6s' },
          {
            id: 'search-0',
            kind: 'search',
            title: 'Search the web',
            detail: 'latest AI agent news',
            status: 'done',
            startedAt: now.getTime() - 54000,
            endedAt: now.getTime() - 51000,
            lines: ['example.com · GNX Search 1.0 release notes', 'example.com · Genex newsroom', 'example.com · AI agent weekly', 'Read 3 page sections'],
            sources,
          },
          {
            id: 'image-1',
            kind: 'image',
            title: 'Generate an image',
            detail: 'Cozy cabin in the snow at sunset',
            status: 'done',
            startedAt: now.getTime() - 51000,
            endedAt: now.getTime() - 45000,
            lines: ['Prompt: Cozy cabin in the snow at sunset'],
            image: { prompt: 'Cozy cabin in the snow at sunset', url: '', demo: true },
          },
          {
            id: 'lurk-2',
            kind: 'lurk',
            title: 'Ask Lurk to build the app',
            detail: 'Build me a habit tracker web app',
            status: 'done',
            startedAt: now.getTime() - 45000,
            endedAt: now.getTime() - 33000,
            lines: [
              '✓ Thought about the app: habits, streaks, daily check-ins',
              '✓ Planned Habit Tracker',
              '✓ Wrote 4 project files',
              '✓ Browser tests passed on desktop and phone',
              '✓ App ready: Habit Tracker',
            ],
            app: { title: 'Habit Tracker', url: 'https://lurk-vibe.vercel.app' },
          },
        ],
        image: { prompt: 'Cozy cabin in the snow at sunset', url: '', demo: true },
        app: { title: 'Habit Tracker', url: 'https://lurk-vibe.vercel.app' },
        sources,
      },
    ],
  };
}

export function makeCallRoutine(): Routine {
  return {
    id: newId(),
    title: 'Morning brief',
    prompt: 'Research the top AI news today and give me a short morning brief.',
    time: '08:00',
    repeat: 'daily',
    enabled: false,
  };
}
