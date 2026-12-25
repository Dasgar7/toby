import test from 'node:test';
import assert from 'node:assert/strict';
import { startLurkBuild, lurkStepLine, previewUrlFromPath, LURK_TOKEN_MESSAGE } from '../src/lurk';
import { normalizeSearch, gnxImageUrl, normalizeWandbox, runSandbox, domainOf } from '../src/tools';
import { TobyError, type FetchLike } from '../src/api';
import { CONFIG } from '../src/config';

function sseResponse(events: Array<Record<string, unknown>>, status = 200) {
  const encoder = new TextEncoder();
  const raw = events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('');
  const queue = raw ? [encoder.encode(raw)] : [];
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (_name: string) => null },
    body: {
      getReader: () => ({
        read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true, value: undefined }),
      }),
    },
    text: async () => raw,
  };
}

test('lurkStepLine shows a check, a spinner or a cross per status', () => {
  assert.equal(lurkStepLine({ label: 'Planning the app', status: 'running' }), '… Planning the app');
  assert.equal(lurkStepLine({ label: 'Planned Habit Tracker', status: 'done', detail: '4 files' }), '✓ Planned Habit Tracker: 4 files');
  assert.equal(lurkStepLine({ label: 'Browser check', status: 'error' }), '✕ Browser check');
});

test('previewUrlFromPath joins Lurk paths onto the base URL', () => {
  assert.equal(previewUrlFromPath('/api/preview/abc/index.html'), 'https://lurk-vibe.vercel.app/api/preview/abc/index.html');
  assert.equal(previewUrlFromPath('api/preview/abc/index.html', 'https://lurk.test/'), 'https://lurk.test/api/preview/abc/index.html');
  assert.equal(previewUrlFromPath('https://cdn.test/app.html'), 'https://cdn.test/app.html');
  assert.equal(previewUrlFromPath(''), '');
});

test('startLurkBuild without a token fails with the config message and no network call', async () => {
  let called = false;
  const fetchImpl: FetchLike = async () => {
    called = true;
    return sseResponse([]);
  };
  await assert.rejects(
    () => startLurkBuild({ prompt: 'a todo app', token: '', fetchImpl }),
    (err: unknown) => err instanceof TobyError && err.code === 'config' && err.message === LURK_TOKEN_MESSAGE,
  );
  assert.equal(called, false);
});

test('startLurkBuild sends the build prompt and turns Lurk events into a result', async () => {
  let seenUrl = '';
  let seenInit: any = null;
  const fetchImpl: FetchLike = async (url, init) => {
    seenUrl = url;
    seenInit = init;
    return sseResponse([
      { type: 'job', jobId: 'job_123', projectId: 'prj_1', kind: 'build' },
      { type: 'step', step: { id: 'plan', label: 'Planning the app', status: 'running' } },
      { type: 'delta', text: 'I am planning a habit tracker.' },
      { type: 'step', step: { id: 'plan', label: 'Planned Habit Tracker', status: 'done', detail: 'habits, streaks' } },
      { type: 'preview', path: '/api/preview/tok123/index.html' },
      { type: 'result', reply: 'Built **Habit Tracker**.', project: { name: 'Habit Tracker', files: [{ path: 'index.html' }, { path: 'app.js' }] } },
    ]);
  };
  const seen: string[] = [];
  const result = await startLurkBuild({
    prompt: 'Build a habit tracker',
    token: 'a-real-genex-token-123',
    projectId: 'prj_1',
    fetchImpl,
    onEvent: event => seen.push(String(event.type)),
  });
  assert.equal(seenUrl, 'https://lurk-vibe.vercel.app/api/agent/build');
  assert.equal(seenInit.method, 'POST');
  assert.equal(seenInit.headers.Authorization, 'Bearer a-real-genex-token-123');
  assert.deepEqual(JSON.parse(seenInit.body), { prompt: 'Build a habit tracker', projectId: 'prj_1' });
  assert.equal(result.jobId, 'job_123');
  assert.equal(result.title, 'Habit Tracker');
  assert.equal(result.reply, 'Built **Habit Tracker**.');
  assert.equal(result.previewUrl, 'https://lurk-vibe.vercel.app/api/preview/tok123/index.html');
  assert.deepEqual(result.files, ['index.html', 'app.js']);
  assert.deepEqual(seen, ['job', 'step', 'delta', 'step', 'preview', 'result']);
});

test('startLurkBuild maps 401 to the token message and error events to a clear error', async () => {
  const unauthorized: FetchLike = async () => sseResponse([{ error: 'Sign in to build and save projects.' }], 401);
  await assert.rejects(
    () => startLurkBuild({ prompt: 'a todo app', token: 'a-real-genex-token-123', fetchImpl: unauthorized }),
    (err: unknown) => err instanceof TobyError && err.code === 'auth' && err.message === LURK_TOKEN_MESSAGE,
  );
  const failing: FetchLike = async () => sseResponse([{ type: 'job', jobId: 'j1' }, { type: 'error', message: 'The build could not finish.' }]);
  await assert.rejects(
    () => startLurkBuild({ prompt: 'a todo app', token: 'a-real-genex-token-123', fetchImpl: failing }),
    (err: unknown) => err instanceof TobyError && err.message === 'The build could not finish.',
  );
});

test('normalizeSearch keeps valid pages, dedupes them and reads site names', () => {
  const result = normalizeSearch({
    answer: 'An answer.',
    sources: [
      { title: 'Page A', url: 'https://www.example.com/a', snippet: 'Snippet A' },
      { title: 'Page A again', url: 'https://www.example.com/a' },
      { title: 'Bad', url: 'not-a-url' },
      { title: 'Page B', url: 'https://news.test/b', site: 'News Test' },
    ],
    parts: [{ text: '  ', url: '' }, { text: 'Text from A', url: 'https://example.com/a' }],
  });
  assert.equal(result.sources.length, 2);
  assert.equal(result.sources[0]!.site, 'example.com');
  assert.equal(result.sources[1]!.site, 'news test');
  assert.equal(result.sources[0]!.snippet, 'Snippet A');
  assert.equal(result.answer, 'An answer.');
  assert.deepEqual(result.parts, [{ text: 'Text from A', url: 'https://example.com/a' }]);
  assert.equal(domainOf('https://www.example.com/a'), 'example.com');
});

test('gnxImageUrl encodes the prompt and asks GNX Image for a JPEG', () => {
  const url = gnxImageUrl('a cute bear & a red ball');
  assert.equal(
    url,
    `${CONFIG.imageBaseUrl}/v1/image.jpg?prompt=a%20cute%20bear%20%26%20a%20red%20ball&steps=20&size=384`,
  );
});

test('runSandbox posts the right compiler and code, and normalizes output', async () => {
  let seenUrl = '';
  let seenInit: any = null;
  const fetchImpl: FetchLike = async (url, init) => {
    seenUrl = url;
    seenInit = init;
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: '0', compiler_error: '', program_output: '42\n', program_error: '' }),
      text: async () => '',
      headers: { get: () => null },
    };
  };
  const result = await runSandbox('python', 'print(6 * 7)', { fetchImpl });
  assert.equal(seenUrl, 'https://wandbox.org/api/compile.json');
  assert.equal(seenInit.method, 'POST');
  assert.deepEqual(JSON.parse(seenInit.body), { compiler: 'cpython-3.12.16', code: 'print(6 * 7)' });
  assert.deepEqual(result, { ok: true, output: '42', exitCode: 0 });

  const failed = normalizeWandbox({ status: '1', compiler_error: '', program_output: '', program_error: 'ZeroDivisionError' });
  assert.equal(failed.ok, false);
  assert.match(failed.output, /ZeroDivisionError/);
  const compileError = normalizeWandbox({ status: '0', compiler_error: 'syntax error', program_output: '', program_error: '' });
  assert.equal(compileError.ok, false);
});

test('runSandbox reports a clear offline error', async () => {
  const offline: FetchLike = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(
    () => runSandbox('python', 'print(1)', { fetchImpl: offline }),
    (err: unknown) => err instanceof TobyError && err.code === 'offline',
  );
});
