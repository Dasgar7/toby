/**
 * Toby's tools: GNX Search, GNX Image and the cloud code runner.
 * All of them use public endpoints that need no login.
 */
import { CONFIG, IMAGE_SIZE, IMAGE_STEPS, SEARCH_LIMIT } from './config';
import { TobyError, defaultFetch, type FetchLike } from './api';
import type { Source } from './types';

export const SEARCH_OFFLINE_MESSAGE = 'Web research is not answering right now. Tap Retry in a moment.';
export const IMAGE_OFFLINE_MESSAGE = 'GNX Image did not answer. Tap Retry in a moment.';
export const SANDBOX_OFFLINE_MESSAGE = 'The workspace computer did not answer. Tap Retry in a moment.';

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

type FetchOptions = { fetchImpl?: FetchLike; signal?: AbortSignal; timeoutMs?: number };

/** Fetch with its own timeout, linked to the caller's abort signal. */
async function timedFetch(url: string, init: Record<string, any>, opts: FetchOptions, timeoutMessage: string): Promise<any> {
  const doFetch = opts.fetchImpl || defaultFetch;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, opts.timeoutMs ?? 30_000);
  const onAbort = () => controller.abort();
  if (opts.signal?.aborted) controller.abort();
  else opts.signal?.addEventListener('abort', onAbort);
  try {
    return await doFetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    if (timedOut) throw new TobyError(timeoutMessage, 'timeout', true);
    throw new TobyError(timeoutMessage, 'offline', true);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

// ---- Web research: GNX Search 1.0 -----------------------------------------

export type SearchResult = {
  sources: Source[];
  parts: Array<{ text: string; url: string }>;
  answer?: string;
};

/** Normalize the search server answer into the shape the trail and brain use. */
export function normalizeSearch(json: any, fallbackQuery = ''): SearchResult {
  const seen = new Set<string>();
  const sources: Source[] = [];
  for (const raw of Array.isArray(json?.sources) ? json.sources : []) {
    const url = typeof raw?.url === 'string' ? raw.url.trim() : '';
    const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const site = typeof raw?.site === 'string' && raw.site.trim() ? raw.site.trim().toLowerCase().replace(/^www\./, '') : domainOf(url);
    const snippet = typeof raw?.snippet === 'string' ? raw.snippet.trim().slice(0, 320) : undefined;
    sources.push({ url, title: title || site, site, ...(snippet ? { snippet } : {}) });
    if (sources.length >= SEARCH_LIMIT + 2) break;
  }
  const parts = (Array.isArray(json?.parts) ? json.parts : [])
    .filter((part: any) => part && typeof part.text === 'string' && part.text.trim())
    .slice(0, 8)
    .map((part: any) => ({ text: String(part.text).trim().slice(0, 4000), url: typeof part.url === 'string' ? part.url : '' }));
  const answer = typeof json?.answer === 'string' && json.answer.trim() ? json.answer.trim() : undefined;
  void fallbackQuery;
  return { sources, parts, ...(answer ? { answer } : {}) };
}

/** Ask GNX Search 1.0 for pages about the query. */
export async function gnxSearch(query: string, opts: FetchOptions & { key?: string; limit?: number } = {}): Promise<SearchResult> {
  const base = CONFIG.searchBaseUrl.replace(/\/+$/, '');
  const key = (opts.key ?? CONFIG.searchApiKey ?? '').trim();
  const res = await timedFetch(
    `${base}/v1/search`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(key ? { 'x-api-key': key } : {}),
      },
      body: JSON.stringify({ query: query.trim(), limit: opts.limit ?? SEARCH_LIMIT }),
    },
    { ...opts, timeoutMs: opts.timeoutMs ?? 35_000 },
    SEARCH_OFFLINE_MESSAGE,
  );
  if (!res.ok) throw new TobyError(SEARCH_OFFLINE_MESSAGE, res.status >= 500 || res.status === 429 ? 'server' : 'server', true, res.status);
  let json: any;
  try {
    json = await res.json();
  } catch {
    throw new TobyError(SEARCH_OFFLINE_MESSAGE, 'server', true);
  }
  return normalizeSearch(json, query);
}

// ---- Image generation: GNX Image 1.0 --------------------------------------

export function gnxImageUrl(prompt: string, size: number = IMAGE_SIZE): string {
  const base = CONFIG.imageBaseUrl.replace(/\/+$/, '');
  return `${base}/v1/image.jpg?prompt=${encodeURIComponent(prompt.trim())}&steps=${IMAGE_STEPS}&size=${size}`;
}

/** Check that GNX Image is awake and returning a picture. Throws a clear TobyError. */
export async function checkGnxImage(url: string, opts: FetchOptions = {}): Promise<void> {
  const res = await timedFetch(
    url,
    { method: 'GET', headers: { Accept: 'image/jpeg,image/png' } },
    { ...opts, timeoutMs: opts.timeoutMs ?? 160_000 },
    IMAGE_OFFLINE_MESSAGE,
  );
  if (res.status === 429 || res.status === 503) throw new TobyError('GNX Image is busy right now. Tap Retry in a moment.', 'server', true, res.status);
  if (!res.ok) throw new TobyError(`${IMAGE_OFFLINE_MESSAGE} (error ${res.status})`, 'server', true, res.status);
  const type = String(res.headers?.get?.('content-type') || '').toLowerCase();
  if (type && !type.startsWith('image/')) throw new TobyError(`${IMAGE_OFFLINE_MESSAGE} (no picture came back)`, 'server', true, res.status);
}

// ---- Cloud computer: Wandbox code runner ----------------------------------

export type RunLanguage = 'python' | 'javascript' | 'bash';
export type RunResult = { ok: boolean; output: string; exitCode: number };

const COMPILERS: Record<RunLanguage, string> = {
  python: 'cpython-3.12.16',
  javascript: 'nodejs-20.17.0',
  bash: 'bash',
};

export function normalizeWandbox(json: any): RunResult {
  const exitCode = Number(json?.status ?? '1');
  const pieces = [json?.compiler_error, json?.program_output, json?.program_error]
    .map((part: unknown) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean);
  let output = pieces.join('\n').trim();
  if (!output) output = exitCode === 0 ? 'Done. The script finished with no output.' : 'The script exited with an error and no output.';
  if (output.length > 6000) output = `${output.slice(0, 5900)}\n... (output shortened)`;
  const ok = exitCode === 0 && !(typeof json?.compiler_error === 'string' && json.compiler_error.trim());
  return { ok, output, exitCode: Number.isFinite(exitCode) ? exitCode : 1 };
}

/** Run a small script on a remote sandbox and return its output. */
export async function runSandbox(language: RunLanguage, code: string, opts: FetchOptions = {}): Promise<RunResult> {
  const res = await timedFetch(
    CONFIG.sandboxUrl,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ compiler: COMPILERS[language], code }),
    },
    { ...opts, timeoutMs: opts.timeoutMs ?? 45_000 },
    SANDBOX_OFFLINE_MESSAGE,
  );
  if (!res.ok) throw new TobyError(SANDBOX_OFFLINE_MESSAGE, 'server', true, res.status);
  let json: any;
  try {
    json = await res.json();
  } catch {
    throw new TobyError(SANDBOX_OFFLINE_MESSAGE, 'server', true);
  }
  return normalizeWandbox(json);
}

export function extensionFor(language: RunLanguage): string {
  return language === 'python' ? 'py' : language === 'javascript' ? 'js' : 'sh';
}
