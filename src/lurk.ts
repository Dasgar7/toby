/**
 * Lurk client. Lurk is Dasgar's vibe coding tool (https://lurk-vibe.vercel.app).
 * Toby hands app and website jobs to Lurk and follows the build live:
 *
 *   POST /api/agent/build                 -> SSE job stream (build prompt)
 *   GET  /api/agent/jobs/:id/stream?after -> reconnect when the stream drops
 *   events: job, step, delta, preview, file, result, error
 *
 * Every Lurk agent route needs a Genex session: Authorization: Bearer <token>.
 * The token is a placeholder in src/config.ts (lurkSessionToken).
 */
import { CONFIG, tokenIsSet } from './config';
import { TobyError, consumeSse, isAbortError, type FetchLike, defaultFetch } from './api';

export const LURK_TOKEN_MESSAGE =
  'Lurk needs a Genex session token. Add it in src/config.ts (lurkSessionToken) and rebuild.';

export const LURK_OFFLINE_MESSAGE = 'Toby cannot reach Lurk. Check your connection and tap Retry.';
export const LURK_BUSY_MESSAGE = 'Lurk is waking up or busy. Tap Retry in a moment.';
export const LURK_TIMEOUT_MESSAGE = 'Lurk is taking too long to finish the build. Tap Retry to check again.';

/** Turn a Lurk preview path (/api/preview/<token>/index.html) into a full link. */
export function previewUrlFromPath(path: string, base: string = CONFIG.lurkBaseUrl): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${base.replace(/\/+$/, '')}${path.startsWith('/') ? '' : '/'}${path}`;
}

export type LurkStep = { id?: string; label?: string; status?: string; detail?: string; type?: string };

/** One readable trail line for a Lurk build step. */
export function lurkStepLine(step: LurkStep): string {
  const mark = step.status === 'done' ? '✓' : step.status === 'error' ? '✕' : '…';
  const label = (step.label || 'Step').trim();
  const detail = (step.detail || '').trim();
  return `${mark} ${label}${detail ? `: ${detail.slice(0, 140)}` : ''}`;
}

export type LurkResult = {
  jobId?: string;
  previewUrl?: string;
  reply?: string;
  title?: string;
  files: string[];
};

export type LurkBuildOptions = {
  prompt: string;
  token?: string;
  projectId?: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Raw Lurk events, for the live trail. */
  onEvent?: (event: Record<string, any>) => void;
};

const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Send a build prompt to Lurk and follow the job until it finishes. */
export async function startLurkBuild(opts: LurkBuildOptions): Promise<LurkResult> {
  const token = (opts.token ?? CONFIG.lurkSessionToken ?? '').trim();
  if (!tokenIsSet(token)) throw new TobyError(LURK_TOKEN_MESSAGE, 'config', false);
  const base = (opts.baseUrl || CONFIG.lurkBaseUrl).replace(/\/+$/, '');
  const doFetch = opts.fetchImpl || defaultFetch;
  const projectId = opts.projectId || `prj_toby_${Date.now().toString(36)}`;
  const result: LurkResult = { files: [] };
  let cursor = -1;
  let jobId = '';
  let terminal = false;

  const handle = (event: Record<string, any>) => {
    cursor += 1;
    switch (event.type) {
      case 'job':
        if (typeof event.jobId === 'string' && event.jobId) {
          jobId = event.jobId;
          result.jobId = jobId;
        }
        break;
      case 'preview':
        if (typeof event.path === 'string' && event.path) {
          result.previewUrl = previewUrlFromPath(event.path, base);
        }
        break;
      case 'result': {
        const project = event.project && typeof event.project === 'object' ? event.project : {};
        if (typeof event.reply === 'string' && event.reply.trim()) result.reply = event.reply.trim();
        if (typeof project.name === 'string' && project.name.trim()) result.title = project.name.trim();
        if (Array.isArray(project.files)) {
          result.files = project.files
            .map((file: any) => (file && typeof file.path === 'string' ? file.path : ''))
            .filter(Boolean)
            .slice(0, 16);
        }
        terminal = true;
        break;
      }
      case 'job-complete':
        terminal = true;
        if (typeof event.message === 'string' && event.message && event.status === 'failed') {
          opts.onEvent?.(event);
          throw new TobyError(event.message, 'server', true);
        }
        break;
      case 'error': {
        opts.onEvent?.(event);
        const msg = typeof event.message === 'string' && event.message.trim() ? event.message.trim() : 'Lurk could not finish the build. Tap Retry.';
        throw new TobyError(msg, 'server', true);
      }
      case 'cancelled':
        terminal = true;
        break;
      default:
        break;
    }
    opts.onEvent?.(event);
  };

  const guard = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    guard.abort();
  }, opts.timeoutMs ?? 8 * 60 * 1000);
  const onAbort = () => guard.abort();
  if (opts.signal?.aborted) guard.abort();
  else opts.signal?.addEventListener('abort', onAbort);

  try {
    for (let attempt = 0; attempt < 4 && !terminal; attempt++) {
      if (opts.signal?.aborted) throw new TobyError('Stopped by you.', 'cancelled', false);
      if (timedOut) throw new TobyError(LURK_TIMEOUT_MESSAGE, 'timeout', true);
      const isStart = attempt === 0;
      if (!isStart && !jobId) throw new TobyError('Lurk closed the connection before the build started. Tap Retry.', 'server', true);
      const url = isStart
        ? `${base}/api/agent/build`
        : `${base}/api/agent/jobs/${encodeURIComponent(jobId)}/stream?after=${cursor}`;
      let res: any;
      try {
        res = await doFetch(url, {
          method: isStart ? 'POST' : 'GET',
          headers: {
            Accept: 'text/event-stream',
            Authorization: `Bearer ${token}`,
            ...(isStart ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(isStart ? { body: JSON.stringify({ prompt: opts.prompt.trim().slice(0, 16000), projectId }) } : {}),
          signal: guard.signal,
        });
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        if (timedOut) throw new TobyError(LURK_TIMEOUT_MESSAGE, 'timeout', true);
        if (attempt >= 2) throw new TobyError(LURK_OFFLINE_MESSAGE, 'offline', true);
        await pause(700);
        continue;
      }
      if (res.status === 401 || res.status === 403) throw new TobyError(LURK_TOKEN_MESSAGE, 'auth', false, res.status);
      if (!res.ok) {
        if ((res.status === 404 || res.status >= 500 || res.status === 429) && attempt < 2) {
          await pause(900);
          continue;
        }
        throw new TobyError(res.status === 429 || res.status >= 500 ? LURK_BUSY_MESSAGE : `Lurk answered with an error (${res.status}). Tap Retry.`, 'server', true, res.status);
      }
      const before = cursor;
      try {
        await consumeSse(res, handle);
      } catch (err) {
        if (err instanceof TobyError) throw err;
        if (opts.signal?.aborted) throw err;
        if (timedOut) throw new TobyError(LURK_TIMEOUT_MESSAGE, 'timeout', true);
        if (isAbortError(err)) throw new TobyError(LURK_OFFLINE_MESSAGE, 'offline', true);
        throw new TobyError(LURK_OFFLINE_MESSAGE, 'offline', true);
      }
      if (!terminal && cursor === before) await pause(600);
    }
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
  if (!terminal) throw new TobyError('Lurk stopped sending updates before the build finished. Tap Retry.', 'server', true);
  return result;
}
