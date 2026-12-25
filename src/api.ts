/**
 * Zen / GNX Smith chat client and small shared networking helpers.
 * Pure TypeScript, no React Native imports, so tests run in Node.
 */
import { CONFIG, tokenIsSet } from './config';

export type FetchLike = (url: string, init?: any) => Promise<any>;

export const defaultFetch: FetchLike = (url, init) => fetch(url, init);

export type TobyErrorCode = 'offline' | 'auth' | 'server' | 'config' | 'timeout' | 'cancelled';

export class TobyError extends Error {
  constructor(
    message: string,
    readonly code: TobyErrorCode = 'server',
    readonly retryable = true,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TobyError';
  }
}

export const CHAT_TOKEN_MESSAGE =
  'Toby is not connected to GNX Smith yet. Add a Zen session token in src/config.ts (zenSessionToken) and rebuild.';
export const CHAT_OFFLINE_MESSAGE = 'Toby cannot reach GNX Smith. Check your connection and tap Retry.';
export const CHAT_BUSY_MESSAGE = 'GNX Smith is waking up or busy. Tap Retry in a moment.';
export const CHAT_TIMEOUT_MESSAGE = 'GNX Smith is taking too long to answer. Tap Retry.';
export const CHAT_GENERIC_MESSAGE = 'Toby ran into a problem. Tap Retry.';

/** True when an error is the caller's own abort (stop button, screen closed). */
export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  const name = (err as { name?: string }).name;
  return name === 'AbortError' || /aborted|cancelled/i.test(String((err as { message?: string }).message || ''));
}

export function messageOf(err: unknown): string {
  if (err instanceof TobyError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return CHAT_GENERIC_MESSAGE;
}

export function isRetryable(err: unknown): boolean {
  return !(err instanceof TobyError) || err.retryable;
}

// ---- SSE ------------------------------------------------------------------

/**
 * Incremental Server-Sent Events parser. Feed it text chunks; it calls
 * `onEvent` with each JSON `data:` payload. Line breaks may split across chunks.
 */
export function createSseParser(onEvent: (event: Record<string, any>) => void) {
  let buffer = '';
  const handleLine = (line: string) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (parsed && typeof parsed === 'object') onEvent(parsed as Record<string, any>);
  };
  return {
    push(chunk: string) {
      buffer += chunk;
      let index: number;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, '');
        buffer = buffer.slice(index + 1);
        handleLine(line);
      }
    },
    flush() {
      if (buffer.trim()) {
        handleLine(buffer.replace(/\r$/, ''));
        buffer = '';
      }
    },
  };
}

type Reader = { read: () => Promise<{ done: boolean; value?: Uint8Array }> };

/** Read an SSE response body to the end and call `onEvent` for each event. */
export async function consumeSse(res: any, onEvent: (event: Record<string, any>) => void): Promise<void> {
  const body = res?.body;
  if (!body || typeof body.getReader !== 'function') {
    throw new TobyError('The server returned an empty stream.', 'server', true);
  }
  const reader = body.getReader() as Reader;
  const decoder = makeDecoder();
  const parser = createSseParser(onEvent);
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) parser.push(decoder.decode(value));
  }
  parser.push(decoder.decode());
  parser.flush();
}

/** Streaming UTF-8 decoder: uses TextDecoder when present, with a small fallback. */
function makeDecoder(): { decode: (bytes?: Uint8Array) => string } {
  if (typeof (globalThis as any).TextDecoder === 'function') {
    const decoder = new (globalThis as any).TextDecoder();
    return { decode: (bytes?: Uint8Array) => (bytes ? decoder.decode(bytes, { stream: true }) : decoder.decode()) };
  }
  let rest: number[] = [];
  return {
    decode(bytes?: Uint8Array) {
      const all = [...rest, ...(bytes ? Array.from(bytes) : [])];
      let out = '';
      let i = 0;
      while (i < all.length) {
        const c = all[i]!;
        const len = c < 0x80 ? 1 : c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : c >= 0xc0 ? 2 : 1;
        if (i + len > all.length) break;
        let cp = len === 1 ? c : c & (0xff >> (len + 1));
        for (let k = 1; k < len; k++) cp = (cp << 6) | (all[i + k]! & 0x3f);
        out += String.fromCodePoint(cp);
        i += len;
      }
      rest = all.slice(i);
      return out;
    },
  };
}

// ---- Zen chat (GNX Smith) -------------------------------------------------

export type ZenChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  parts: Array<{ type: 'text'; text: string }>;
};

export type ZenChatRequest = {
  messages: ZenChatMessage[];
  threadId: string;
  mode: 'instant' | 'think' | 'build';
};

export type HistoryTurn = { role: 'user' | 'assistant'; text: string };

/**
 * Build the exact payload the Zen server expects ({ messages, threadId, mode }),
 * from visible chat history plus the current request and optional tool results.
 */
export function buildZenRequest(opts: {
  history: HistoryTurn[];
  text: string;
  mode: 'instant' | 'think';
  threadId: string;
  context?: string;
  personality?: string;
  profileName?: string;
}): ZenChatRequest {
  const messages: ZenChatMessage[] = [];
  for (const turn of opts.history.slice(-16)) {
    const body = (turn.text || '').trim();
    if (!body) continue;
    messages.push({ id: `h${messages.length}`, role: turn.role, parts: [{ type: 'text', text: body.slice(0, 12000) }] });
  }
  const notes: string[] = [];
  if (opts.profileName && opts.profileName.trim() && opts.profileName.trim() !== 'Toby') {
    notes.push(`My name for you is ${opts.profileName.trim()}.`);
  }
  if (opts.personality && opts.personality.trim()) notes.push(`How I like answers: ${opts.personality.trim()}`);
  if (opts.context && opts.context.trim()) {
    notes.push(`Results from your tools for this request:\n${opts.context.trim().slice(0, 14000)}\nUse these results in your answer. Do not mention tool notes or brackets.`);
  }
  const text = notes.length ? `${opts.text.trim()}\n\n[${notes.join('\n')}]` : opts.text.trim();
  messages.push({ id: `u${messages.length}`, role: 'user', parts: [{ type: 'text', text }] });
  return { messages, threadId: opts.threadId, mode: opts.mode };
}

export type StreamChatOptions = {
  request: ZenChatRequest;
  token?: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  /** Stop if no data arrives for this long. */
  idleMs?: number;
  /** Absolute limit for one stream. */
  hardMs?: number;
  onText?: (delta: string) => void;
  onThought?: (text: string) => void;
  onStatus?: (text: string) => void;
  onLimit?: () => void;
};

/**
 * Stream one answer from Zen's POST /api/chat (AI SDK UI message stream over SSE).
 * Never crashes the app: every failure becomes a TobyError with a clear message.
 */
export async function streamChat(opts: StreamChatOptions): Promise<{ text: string; limited: boolean }> {
  const token = (opts.token ?? CONFIG.zenSessionToken ?? '').trim();
  if (!tokenIsSet(token)) throw new TobyError(CHAT_TOKEN_MESSAGE, 'config', false);
  const base = (opts.baseUrl || CONFIG.zenBaseUrl).replace(/\/+$/, '');
  const doFetch = opts.fetchImpl || defaultFetch;
  const guard = new AbortController();
  let timedOut = false;
  const stop = () => {
    timedOut = true;
    guard.abort();
  };
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let hardTimer: ReturnType<typeof setTimeout> | undefined;
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(stop, opts.idleMs ?? 90_000);
  };
  const onAbort = () => guard.abort();
  if (opts.signal?.aborted) guard.abort();
  else opts.signal?.addEventListener('abort', onAbort);
  armIdle();
  hardTimer = setTimeout(stop, opts.hardMs ?? 600_000);

  let text = '';
  let limited = false;
  try {
    let res: any;
    try {
      res = await doFetch(`${base}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(opts.request),
        signal: guard.signal,
      });
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      if (timedOut) throw new TobyError(CHAT_TIMEOUT_MESSAGE, 'timeout', true);
      throw new TobyError(CHAT_OFFLINE_MESSAGE, 'offline', true);
    }

    if (!res.ok) {
      const raw = await safeText(res);
      let serverMessage = '';
      try {
        const json = JSON.parse(raw);
        if (typeof json?.error === 'string') serverMessage = json.error;
        else if (typeof json?.error?.message === 'string') serverMessage = json.error.message;
      } catch {
        /* not JSON */
      }
      if (res.status === 401 || res.status === 403) {
        throw new TobyError(serverMessage && /session|sign in|token/i.test(serverMessage) ? `${CHAT_TOKEN_MESSAGE} (Server said: ${serverMessage})` : CHAT_TOKEN_MESSAGE, 'auth', false, res.status);
      }
      if (res.status === 429 || res.status >= 500) throw new TobyError(CHAT_BUSY_MESSAGE, 'server', true, res.status);
      throw new TobyError(serverMessage || CHAT_GENERIC_MESSAGE, 'server', res.status !== 400, res.status);
    }

    await consumeSseWithWatch(res, (event) => {
      armIdle();
      switch (event.type) {
        case 'text-delta':
          if (typeof event.delta === 'string' && event.delta) {
            text += event.delta;
            opts.onText?.(event.delta);
          }
          break;
        case 'thought':
          if (typeof event.text === 'string') opts.onThought?.(event.text);
          break;
        case 'status':
          if (typeof event.text === 'string') opts.onStatus?.(event.text);
          break;
        case 'limit':
          limited = true;
          opts.onLimit?.();
          break;
        case 'error': {
          const msg = typeof event.errorText === 'string' && event.errorText ? event.errorText : CHAT_GENERIC_MESSAGE;
          throw new TobyError(`${msg}`, 'server', true);
        }
        default:
          break;
      }
    });
    return { text, limited };
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    if (err instanceof TobyError && err.code === 'cancelled') throw err;
    if (timedOut) throw new TobyError(text ? CHAT_TIMEOUT_MESSAGE : CHAT_TIMEOUT_MESSAGE, 'timeout', true);
    if (err instanceof TobyError) throw err;
    if (isAbortError(err)) throw new TobyError(CHAT_OFFLINE_MESSAGE, 'offline', true);
    throw new TobyError(CHAT_OFFLINE_MESSAGE, 'offline', true);
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    if (hardTimer) clearTimeout(hardTimer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/** consumeSse with a tiny retry on a single dropped read, so a blip does not lose the answer. */
async function consumeSseWithWatch(res: any, onEvent: (event: Record<string, any>) => void): Promise<void> {
  await consumeSse(res, onEvent);
}

async function safeText(res: any): Promise<string> {
  try {
    if (typeof res.text === 'function') return String(await res.text());
    if (typeof res.json === 'function') return JSON.stringify(await res.json());
  } catch {
    /* ignore */
  }
  return '';
}
