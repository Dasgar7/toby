import test from 'node:test';
import assert from 'node:assert/strict';
import { agentReducer, initialAgentState, type AgentAction } from '../src/agent';
import { runAgent, continueAnswer } from '../src/runner';
import { CONFIG } from '../src/config';
import type { FetchLike } from '../src/api';
import type { BotProfile, ChatMessage } from '../src/types';

const encoder = new TextEncoder();

function sse(events: Array<Record<string, unknown>>, status = 200, ok = status >= 200 && status < 300) {
  const raw = events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
  const queue = raw ? [encoder.encode(raw)] : [];
  return {
    ok,
    status,
    headers: { get: (_name: string) => null },
    body: { getReader: () => ({ read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true, value: undefined }) }) },
    text: async () => raw,
    json: async () => JSON.parse(raw),
  };
}

function json(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) };
}

const profile: BotProfile = { name: 'Toby', personality: 'Keep it short.', notifications: false };

function collect() {
  let state = initialAgentState({
    id: 'a1', role: 'assistant', text: '', createdAt: '2026-01-01T00:00:00.000Z', steps: [], thoughts: [], status: 'thinking',
  });
  const actions: AgentAction[] = [];
  const dispatch = (action: AgentAction) => {
    actions.push(action);
    state = agentReducer(state, action);
  };
  return { dispatch, actions, get message(): ChatMessage { return state.message; } };
}

function withToken<T>(fn: () => Promise<T>): Promise<T> {
  const old = CONFIG.zenSessionToken;
  CONFIG.zenSessionToken = 'a-real-token-value-123';
  return fn().finally(() => {
    CONFIG.zenSessionToken = old;
  });
}

test('runner answers a plain question with GNX Smith and finishes cleanly', async () => {
  await withToken(async () => {
    let chatBody: any = null;
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.endsWith('/api/chat')) {
        chatBody = JSON.parse(init.body);
        return sse([{ type: 'text-delta', delta: 'Hi ' }, { type: 'text-delta', delta: 'there.' }]);
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const c = collect();
    let finished: boolean | null = null;
    await runAgent({
      text: 'hey', history: [], chatId: 'c1', messageId: 'a1', profile,
      signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl,
      onFinish: r => { finished = r.ok; },
    });
    const m = c.message;
    assert.equal(m.status, 'done');
    assert.equal(m.text, 'Hi there.');
    assert.equal(m.steps.length, 1);
    assert.equal(m.steps[0]!.kind, 'think');
    assert.equal(m.steps[0]!.status, 'done');
    assert.equal(m.limited, undefined);
    assert.equal(finished, true);
    assert.equal(chatBody.mode, 'instant');
    assert.equal(chatBody.threadId, 'c1');
    assert.deepEqual(Object.keys(chatBody).sort(), ['messages', 'mode', 'threadId']);
    assert.match(chatBody.messages[0].parts[0].text, /Keep it short\./);
  });
});

test('runner researches with GNX Search and gives the pages to the brain', async () => {
  await withToken(async () => {
    let chatText = '';
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.includes('gnx-search')) {
        const body = JSON.parse(init.body);
        assert.equal(body.query, 'latest AI news');
        return json({
          sources: [
            { title: 'Agent news', url: 'https://news.example/a', site: 'news.example' },
            { title: 'Second page', url: 'https://blog.example/b' },
          ],
          parts: [{ text: 'Agents are doing real work now.', url: 'https://news.example/a' }],
        });
      }
      if (url.endsWith('/api/chat')) {
        chatText = JSON.parse(init.body).messages.at(-1).parts[0].text;
        return sse([{ type: 'text-delta', delta: 'Here is the news.' }]);
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const c = collect();
    await runAgent({
      text: 'Search the latest AI news', history: [], chatId: 'c1', messageId: 'a1', profile,
      signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl,
    });
    const m = c.message;
    assert.equal(m.status, 'done');
    const search = m.steps.find(s => s.kind === 'search');
    assert.ok(search, 'a search step was added');
    assert.equal(search!.status, 'done');
    assert.equal(search!.detail, 'latest AI news');
    assert.equal(search!.sources?.length, 2);
    assert.ok(search!.lines?.some(line => line.includes('news.example')));
    assert.equal(m.sources?.length, 2);
    assert.match(chatText, /Web research for "latest AI news"/);
    assert.match(chatText, /Agents are doing real work now\./);
  });
});

test('runner keeps the answer when the brain is not connected, and marks the step red', async () => {
  const old = CONFIG.zenSessionToken;
  CONFIG.zenSessionToken = '';
  try {
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('gnx-search')) {
        return json({ sources: [{ title: 'A', url: 'https://a.example/x' }], parts: [] });
      }
      throw new Error('chat should not be called without a token');
    };
    const c = collect();
    await runAgent({
      text: 'Search the latest AI news', history: [], chatId: 'c1', messageId: 'a1', profile,
      signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl,
    });
    const m = c.message;
    assert.equal(m.status, 'error');
    assert.match(m.error || '', /not connected to GNX Smith/);
    assert.equal(m.steps.find(s => s.kind === 'search')!.status, 'done');
    assert.equal(m.steps.find(s => s.kind === 'think')!.status, 'done');
  } finally {
    CONFIG.zenSessionToken = old;
  }
});

test('runner generates an image, shows it inline and records it in the library', async () => {
  await withToken(async () => {
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('/v1/image.jpg')) {
        assert.match(url, /prompt=Cozy%20cabin/);
        return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, text: async () => '', json: async () => ({}) };
      }
      if (url.endsWith('/api/chat')) return sse([{ type: 'text-delta', delta: 'Here is your cabin.' }]);
      throw new Error(`unexpected fetch ${url}`);
    };
    const library: any[] = [];
    const c = collect();
    await runAgent({
      text: 'Draw a cozy cabin in the snow', history: [], chatId: 'c1', messageId: 'a1', profile,
      signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl, onLibrary: item => library.push(item),
    });
    const m = c.message;
    assert.equal(m.status, 'done');
    assert.equal(m.image?.prompt, 'Cozy cabin in the snow');
    assert.match(m.image?.url || '', /^https:\/\/gnx-image\.onrender\.com\/v1\/image\.jpg\?prompt=/);
    assert.equal(m.steps.find(s => s.kind === 'image')!.status, 'done');
    assert.equal(library.length, 1);
    assert.equal(library[0].kind, 'image');
  });
});

test('runner sends app builds to Lurk, follows the live steps and returns the app link', async () => {
  await withToken(async () => {
    const oldLurk = CONFIG.lurkSessionToken;
    CONFIG.lurkSessionToken = 'a-real-genex-token-123';
    try {
      const fetchImpl: FetchLike = async (url, init) => {
        if (url.includes('lurk')) {
          assert.equal(init.headers.Authorization, 'Bearer a-real-genex-token-123');
          return sse([
            { type: 'job', jobId: 'job_1' },
            { type: 'step', step: { id: 'plan', label: 'Planning the app', status: 'running' } },
            { type: 'delta', text: 'Planning a habit tracker.' },
            { type: 'step', step: { id: 'plan', label: 'Planned Habit Tracker', status: 'done' } },
            { type: 'preview', path: '/api/preview/tok/index.html' },
            { type: 'result', reply: 'Built it.', project: { name: 'Habit Tracker', files: [{ path: 'index.html' }] } },
          ]);
        }
        if (url.endsWith('/api/chat')) return sse([{ type: 'text-delta', delta: 'Your app is ready: https://lurk-vibe.vercel.app/api/preview/tok/index.html' }]);
        throw new Error(`unexpected fetch ${url}`);
      };
      const library: any[] = [];
      const c = collect();
      await runAgent({
        text: 'Build me a habit tracker web app', history: [], chatId: 'c1', messageId: 'a1', profile,
        signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl, onLibrary: item => library.push(item),
      });
      const m = c.message;
      assert.equal(m.status, 'done');
      assert.equal(m.app?.title, 'Habit Tracker');
      assert.equal(m.app?.url, 'https://lurk-vibe.vercel.app/api/preview/tok/index.html');
      const lurk = m.steps.find(s => s.kind === 'lurk')!;
      assert.equal(lurk.status, 'done');
      assert.ok(lurk.lines?.some(line => line.startsWith('✓ Planned Habit Tracker')));
      assert.ok(lurk.lines?.some(line => line.startsWith('Lurk: Planning a habit tracker.')));
      assert.equal(library[0].kind, 'app');
      assert.match(m.text, /preview\/tok\/index\.html/);
    } finally {
      CONFIG.lurkSessionToken = oldLurk;
    }
  });
});

test('runner without a Lurk token marks the Lurk step red with a clear message and still answers', async () => {
  await withToken(async () => {
    const oldLurk = CONFIG.lurkSessionToken;
    CONFIG.lurkSessionToken = '';
    try {
      const fetchImpl: FetchLike = async (url) => {
        if (url.endsWith('/api/chat')) return sse([{ type: 'text-delta', delta: 'I could not hand this to Lurk yet.' }]);
        throw new Error(`unexpected fetch ${url}`);
      };
      const c = collect();
      await runAgent({
        text: 'Build me a habit tracker web app', history: [], chatId: 'c1', messageId: 'a1', profile,
        signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl,
      });
      const m = c.message;
      const lurk = m.steps.find(s => s.kind === 'lurk')!;
      assert.equal(lurk.status, 'error');
      assert.match(lurk.detail || '', /Genex session token/);
      assert.equal(m.status, 'done');
      assert.equal(m.text, 'I could not hand this to Lurk yet.');
    } finally {
      CONFIG.lurkSessionToken = oldLurk;
    }
  });
});

test('runner runs a code block on the cloud computer and records the file and run', async () => {
  await withToken(async () => {
    let sandboxBody: any = null;
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.includes('wandbox')) {
        sandboxBody = JSON.parse(init.body);
        return json({ status: '0', program_output: '4\n', program_error: '', compiler_error: '' });
      }
      if (url.endsWith('/api/chat')) return sse([{ type: 'text-delta', delta: 'The output is 4.' }]);
      throw new Error(`unexpected fetch ${url}`);
    };
    const files: any[] = [];
    const runs: any[] = [];
    const c = collect();
    await runAgent({
      text: 'Run this:\n```python\nprint(2 + 2)\n```', history: [], chatId: 'c1', messageId: 'a1', profile,
      signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl,
      onWorkspaceFile: f => files.push(f), onWorkspaceRun: r => runs.push(r),
    });
    const m = c.message;
    assert.equal(m.status, 'done');
    assert.deepEqual(sandboxBody, { compiler: 'cpython-3.12.16', code: 'print(2 + 2)' });
    const computer = m.steps.find(s => s.kind === 'computer')!;
    assert.equal(computer.status, 'done');
    assert.equal(computer.output, '4');
    assert.equal(files.length, 1);
    assert.equal(files[0].language, 'python');
    assert.match(files[0].name, /\.py$/);
    assert.equal(runs.at(-1).status, 'done');
  });
});

test('runner saves a document to the library after a writing task', async () => {
  await withToken(async () => {
    const fetchImpl: FetchLike = async (url) => {
      if (url.endsWith('/api/chat')) return sse([{ type: 'text-delta', delta: 'Hi Dasgar, could we meet on Friday?' }]);
      throw new Error(`unexpected fetch ${url}`);
    };
    const library: any[] = [];
    const c = collect();
    await runAgent({
      text: 'Write a short email asking for a meeting', history: [], chatId: 'c1', messageId: 'a1', profile,
      signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl, onLibrary: item => library.push(item),
    });
    const m = c.message;
    assert.equal(m.status, 'done');
    const doc = m.steps.find(s => s.kind === 'doc')!;
    assert.equal(doc.status, 'done');
    assert.equal(doc.doc?.title, 'Email asking for a meeting');
    assert.equal(library.length, 1);
    assert.equal(library[0].kind, 'doc');
    assert.match(library[0].content, /Friday/);
  });
});

test('runner auto continues when the model hits its limit, and Continue adds to the same answer', async () => {
  await withToken(async () => {
    let call = 0;
    const fetchImpl: FetchLike = async (url, init) => {
      if (!url.endsWith('/api/chat')) throw new Error(`unexpected fetch ${url}`);
      call += 1;
      if (call === 1) return sse([{ type: 'text-delta', delta: 'Part one. ' }, { type: 'limit' }]);
      if (call === 2) return sse([{ type: 'text-delta', delta: 'Part two.' }]);
      const body = JSON.parse(init.body);
      assert.match(body.messages.at(-2).parts[0].text, /Part one\. Part two\./);
      return sse([{ type: 'text-delta', delta: ' Part three.' }]);
    };
    const c = collect();
    await runAgent({
      text: 'Tell me a long story about a bear', history: [], chatId: 'c1', messageId: 'a1', profile,
      signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl,
    });
    assert.equal(c.message.text, 'Part one. Part two.');
    assert.equal(c.message.limited, undefined, 'auto continue cleared the limit flag');

    const history: ChatMessage[] = [{ id: 'u1', role: 'user', text: 'Tell me more', createdAt: '2026-01-01T00:00:00.000Z', steps: [], thoughts: [], status: 'done' }];
    await continueAnswer({
      history, partial: 'Part one. Part two.', chatId: 'c1', profile,
      signal: new AbortController().signal, dispatch: c.dispatch, fetchImpl,
    });
    assert.equal(c.message.text, 'Part one. Part two. Part three.');
    assert.equal(c.message.status, 'done');
  });
});

test('runner stops cleanly when the user cancels', async () => {
  await withToken(async () => {
    const controller = new AbortController();
    const c = collect();
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('gnx-search')) {
        controller.abort();
        return json({ sources: [], parts: [] });
      }
      throw new Error('chat should not be called after stop');
    };
    await runAgent({
      text: 'Search the latest AI news', history: [], chatId: 'c1', messageId: 'a1', profile,
      signal: controller.signal, dispatch: c.dispatch, fetchImpl,
    });
    assert.equal(c.message.status, 'stopped');
  });
});
