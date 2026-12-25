import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSseParser,
  buildZenRequest,
  streamChat,
  TobyError,
  CHAT_TOKEN_MESSAGE,
  type FetchLike,
} from '../src/api';

/** Build a fake streamed response from raw text chunks. */
function sseResponse(chunks: string[], init: { status?: number; ok?: boolean } = {}) {
  const encoder = new TextEncoder();
  const queue = chunks.map(c => encoder.encode(c));
  const status = init.status ?? 200;
  return {
    ok: init.ok ?? (status >= 200 && status < 300),
    status,
    headers: { get: (_name: string) => null },
    body: {
      getReader: () => ({
        read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true, value: undefined }),
      }),
    },
    text: async () => chunks.join(''),
  };
}

function eventChunks(events: Array<Record<string, unknown>>, splits: number[] = []): string[] {
  const raw = events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
  if (!splits.length) return [raw];
  const chunks: string[] = [];
  let last = 0;
  for (const cut of splits) {
    chunks.push(raw.slice(last, cut));
    last = cut;
  }
  chunks.push(raw.slice(last));
  return chunks;
}

test('SSE parser handles events split across chunks and ignores junk', () => {
  const events: Array<Record<string, any>> = [];
  const parser = createSseParser(e => events.push(e));
  parser.push('data: {"type":"text-delta","del');
  parser.push('ta":"Hel"}\n\ndata: not json\n\n: comment\n\n');
  parser.push('data: {"type":"text-delta","delta":"lo"}\r\n\r\n');
  parser.push('data: [DONE]\n\n');
  parser.flush();
  assert.deepEqual(events, [
    { type: 'text-delta', delta: 'Hel' },
    { type: 'text-delta', delta: 'lo' },
  ]);
});

test('buildZenRequest builds the exact Zen payload and adds tool notes only to the last user turn', () => {
  const request = buildZenRequest({
    history: [
      { role: 'user', text: 'Hi' },
      { role: 'assistant', text: 'Hello!' },
      { role: 'assistant', text: '   ' },
    ],
    text: 'What is new in AI?',
    mode: 'think',
    threadId: 't1',
    context: 'Web research: agents are big.',
    personality: 'Keep it short.',
    profileName: 'Toby',
  });
  assert.equal(request.threadId, 't1');
  assert.equal(request.mode, 'think');
  assert.equal(request.messages.length, 3);
  assert.equal(request.messages[0]!.role, 'user');
  assert.equal(request.messages[0]!.parts[0]!.text, 'Hi');
  assert.equal(request.messages[1]!.role, 'assistant');
  const last = request.messages[2]!;
  assert.equal(last.role, 'user');
  assert.match(last.parts[0]!.text, /^What is new in AI\?/);
  assert.match(last.parts[0]!.text, /Web research: agents are big\./);
  assert.match(last.parts[0]!.text, /Keep it short\./);
  assert.equal(request.messages[2]!.id, 'u2');
  assert.ok(last.parts.every(p => p.type === 'text'));
});

test('streamChat posts the payload to /api/chat and streams text', async () => {
  let seenUrl = '';
  let seenInit: any = null;
  const fetchImpl: FetchLike = async (url, init) => {
    seenUrl = url;
    seenInit = init;
    return sseResponse(eventChunks([{ type: 'text-delta', delta: 'Hel' }, { type: 'text-delta', delta: 'lo' }], [40]));
  };
  const request = buildZenRequest({ history: [], text: 'Hi', mode: 'instant', threadId: 't1' });
  const deltas: string[] = [];
  const result = await streamChat({ request, token: 'a-real-token-value-123', fetchImpl, onText: d => deltas.push(d) });
  assert.equal(result.text, 'Hello');
  assert.equal(result.limited, false);
  assert.deepEqual(deltas, ['Hel', 'lo']);
  assert.equal(seenUrl, 'https://zen-auth-r6tc.onrender.com/api/chat');
  assert.equal(seenInit.method, 'POST');
  assert.equal(seenInit.headers.Authorization, 'Bearer a-real-token-value-123');
  assert.equal(seenInit.headers.Accept, 'text/event-stream');
  const body = JSON.parse(seenInit.body);
  assert.deepEqual(Object.keys(body).sort(), ['messages', 'mode', 'threadId']);
  assert.equal(body.messages[0].parts[0].type, 'text');
});

test('streamChat reports limit events', async () => {
  const fetchImpl: FetchLike = async () =>
    sseResponse(eventChunks([{ type: 'text-delta', delta: 'cut' }, { type: 'limit' }]));
  let limits = 0;
  const result = await streamChat({
    request: buildZenRequest({ history: [], text: 'Hi', mode: 'instant', threadId: 't1' }),
    token: 'a-real-token-value-123',
    fetchImpl,
    onLimit: () => (limits += 1),
  });
  assert.equal(result.limited, true);
  assert.equal(limits, 1);
});

test('streamChat throws a clear error for a stream error event', async () => {
  const fetchImpl: FetchLike = async () => sseResponse(eventChunks([{ type: 'error', errorText: 'Zen could not answer. Please try again.' }]));
  await assert.rejects(
    () => streamChat({ request: buildZenRequest({ history: [], text: 'Hi', mode: 'instant', threadId: 't1' }), token: 'a-real-token-value-123', fetchImpl }),
    (err: unknown) => err instanceof TobyError && err.message.includes('Zen could not answer'),
  );
});

test('streamChat without a token fails fast with the config message and never calls fetch', async () => {
  let called = false;
  const fetchImpl: FetchLike = async () => {
    called = true;
    return sseResponse([]);
  };
  await assert.rejects(
    () => streamChat({ request: buildZenRequest({ history: [], text: 'Hi', mode: 'instant', threadId: 't1' }), token: '', fetchImpl }),
    (err: unknown) => err instanceof TobyError && err.code === 'config' && err.message === CHAT_TOKEN_MESSAGE && err.retryable === false,
  );
  assert.equal(called, false);
});

test('streamChat maps 401 to a clear auth message and 503 to busy', async () => {
  const unauthorized: FetchLike = async () => sseResponse(['{"error":"Sign in first."}'], { status: 401 });
  await assert.rejects(
    () => streamChat({ request: buildZenRequest({ history: [], text: 'Hi', mode: 'instant', threadId: 't1' }), token: 'a-real-token-value-123', fetchImpl: unauthorized }),
    (err: unknown) => err instanceof TobyError && err.code === 'auth' && /Sign in first/.test(err.message) && err.retryable === false,
  );
  const busy: FetchLike = async () => sseResponse([''], { status: 503 });
  await assert.rejects(
    () => streamChat({ request: buildZenRequest({ history: [], text: 'Hi', mode: 'instant', threadId: 't1' }), token: 'a-real-token-value-123', fetchImpl: busy }),
    (err: unknown) => err instanceof TobyError && err.code === 'server' && err.retryable === true,
  );
});

test('streamChat maps a network failure to an offline error with retry allowed', async () => {
  const offline: FetchLike = async () => {
    throw new TypeError('Network request failed');
  };
  await assert.rejects(
    () => streamChat({ request: buildZenRequest({ history: [], text: 'Hi', mode: 'instant', threadId: 't1' }), token: 'a-real-token-value-123', fetchImpl: offline }),
    (err: unknown) => err instanceof TobyError && err.code === 'offline' && err.retryable === true,
  );
});

test('streamChat stops when the call is aborted and passes the abort up', async () => {
  const controller = new AbortController();
  const fetchImpl: FetchLike = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
    });
  const pending = streamChat({
    request: buildZenRequest({ history: [], text: 'Hi', mode: 'instant', threadId: 't1' }),
    token: 'a-real-token-value-123',
    fetchImpl,
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(() => pending, (err: any) => err?.name === 'AbortError');
});
