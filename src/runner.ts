/**
 * Agent runner. Runs the plan from makePlan step by step, keeps the UI trail
 * up to date through the step reducer, then streams the answer from GNX Smith
 * through the Zen chat endpoint.
 */
import { CONFIG, MAX_AUTO_CONTINUES } from './config';
import { buildZenRequest, streamChat, TobyError, isAbortError, messageOf, type FetchLike, type HistoryTurn } from './api';
import { makePlan, extractCode, type AgentAction } from './agent';
import { gnxSearch, checkGnxImage, gnxImageUrl, runSandbox, extensionFor, domainOf } from './tools';
import { startLurkBuild, lurkStepLine, previewUrlFromPath } from './lurk';
import { newId } from './types';
import type { BotProfile, ChatApp, ChatMessage, LibraryItem, TrailStep, WorkspaceFile, WorkspaceRun } from './types';

export const CONTINUE_TEXT =
  'Your answer was cut off. Continue from the exact word where it stopped. Do not repeat anything you already wrote and do not greet again. If you are inside a code block, write the rest of the code only: no code fence and no language tag.';

type RunLanguage = 'python' | 'javascript' | 'bash';

export type RunAgentOptions = {
  text: string;
  /** Earlier turns only: the user message and past assistant answers. */
  history: ChatMessage[];
  chatId: string;
  messageId: string;
  profile: BotProfile;
  signal: AbortSignal;
  dispatch: (action: AgentAction) => void;
  fetchImpl?: FetchLike;
  now?: () => number;
  onWorkspaceFile?: (file: WorkspaceFile) => void;
  onWorkspaceRun?: (run: WorkspaceRun) => void;
  onLibrary?: (item: LibraryItem) => void;
  onFinish?: (result: { ok: boolean }) => void;
  /** Tests can inject script writing. Production uses GNX Smith. */
  generateCode?: (request: string) => Promise<{ language: RunLanguage; source: string }>;
};

export type ContinueAnswerOptions = {
  history: ChatMessage[];
  partial: string;
  chatId: string;
  profile: BotProfile;
  signal: AbortSignal;
  dispatch: (action: AgentAction) => void;
  fetchImpl?: FetchLike;
  now?: () => number;
  onFinish?: (result: { ok: boolean }) => void;
};

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new TobyError('Stopped by you.', 'cancelled', false));
    const onAbort = () => {
      clearTimeout(timer);
      reject(new TobyError('Stopped by you.', 'cancelled', false));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function turnsOf(history: ChatMessage[]): HistoryTurn[] {
  const turns: HistoryTurn[] = [];
  for (const m of history) {
    if (m.role === 'assistant' && !m.text.trim()) continue;
    if (m.role === 'user' && !m.text.trim()) continue;
    turns.push({ role: m.role, text: m.text });
  }
  return turns;
}

function isCancel(err: unknown, signal: AbortSignal): boolean {
  return signal.aborted || isAbortError(err) || (err instanceof TobyError && err.code === 'cancelled');
}

/** Write a small script for the request with GNX Smith and return the first code block. */
async function writeCodeWithSmith(opts: {
  text: string;
  history: ChatMessage[];
  chatId: string;
  profile: BotProfile;
  fetchImpl?: FetchLike;
  signal: AbortSignal;
}): Promise<{ language: RunLanguage; source: string }> {
  const request = buildZenRequest({
    history: turnsOf(opts.history).slice(-6),
    text: `Write one short, complete script that does this and prints its result:\n${opts.text}\n\nReply with one fenced code block only (python, javascript or bash). No explanation.`,
    mode: 'instant',
    threadId: opts.chatId,
    personality: 'Be exact. Reply with one fenced code block only, no other text.',
    profileName: 'Toby',
  });
  const result = await streamChat({ request, token: CONFIG.zenSessionToken, fetchImpl: opts.fetchImpl, signal: opts.signal });
  const code = extractCode(result.text);
  if (!code) throw new TobyError('Toby could not write a runnable script for this request. Add the code in a code block and tap Retry.', 'server', true);
  return code;
}

/** Run one full agent turn. Never throws: every failure ends in an error action. */
export async function runAgent(opts: RunAgentOptions): Promise<void> {
  const now = opts.now || (() => Date.now());
  const plan = makePlan(opts.text);
  const startedAt = now();
  const dispatch = opts.dispatch;
  let thinkClosed = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  dispatch({
    type: 'start',
    message: {
      id: opts.messageId,
      role: 'assistant',
      text: '',
      createdAt: new Date(startedAt).toISOString(),
      steps: [],
      thoughts: [],
      status: 'thinking',
    },
  });
  dispatch({ type: 'stepAdd', step: { id: 'think', kind: 'think', title: 'Thinking', status: 'running', startedAt } });

  const closeThink = (status: 'done' | 'error' = 'done', detail?: string) => {
    if (thinkClosed) return;
    thinkClosed = true;
    if (timer) clearInterval(timer);
    const seconds = Math.max(1, Math.round((now() - startedAt) / 1000));
    dispatch({ type: 'planDone', seconds });
    dispatch({ type: 'stepFinish', id: 'think', status, detail: detail ?? `Thought for ${seconds}s`, now: now() });
  };
  timer = setInterval(() => {
    if (thinkClosed) return;
    const seconds = Math.max(1, Math.round((now() - startedAt) / 1000));
    dispatch({ type: 'stepPatch', id: 'think', patch: { detail: `${seconds}s` } });
  }, 1000);

  const contextParts: string[] = [];
  let docStepId = '';
  let fullText = '';
  const docId = newId();
  const createdAtIso = () => new Date(now()).toISOString();

  try {
    // Plan paragraphs, one by one, so the trail feels live.
    for (let i = 0; i < plan.thoughts.length; i++) {
      if (opts.signal.aborted) throw new TobyError('Stopped by you.', 'cancelled', false);
      dispatch({ type: 'thought', text: plan.thoughts[i]! });
      await sleep(i === plan.thoughts.length - 1 ? 220 : 320, opts.signal);
    }

    let index = 0;
    for (const planned of plan.steps) {
      if (opts.signal.aborted) throw new TobyError('Stopped by you.', 'cancelled', false);
      const id = `${planned.kind}-${index++}`;
      const stepStart = now();
      dispatch({
        type: 'stepAdd',
        step: { id, kind: planned.kind, title: planned.title, detail: planned.detail, status: 'running', startedAt: stepStart },
      });
      closeThink();
      if (opts.signal.aborted) throw new TobyError('Stopped by you.', 'cancelled', false);

      if (planned.kind === 'doc') {
        // The document is the final answer. The step finishes after the text is written.
        docStepId = id;
        continue;
      }

      if (planned.kind === 'search') {
        const detail = planned.detail || plan.intent.query;
        try {
          dispatch({ type: 'stepPatch', id, patch: { lines: [`Searching for "${detail}"...`] } });
          const result = await gnxSearch(detail, { fetchImpl: opts.fetchImpl, signal: opts.signal });
          const lines = result.sources.map(s => `${s.site || domainOf(s.url)} · ${s.title}`);
          if (result.sources.length) lines.push(`Read ${result.sources.length} site${result.sources.length === 1 ? '' : 's'}`);
          if (!lines.length) lines.push('Search found no matching pages.');
          dispatch({ type: 'stepPatch', id, patch: { lines, sources: result.sources } });
          // Keep the query as the step detail, so the trail shows the query and the sites read.
          dispatch({ type: 'stepFinish', id, status: 'done', now: now() });
          const body = result.parts.map(p => p.text).slice(0, 6).join('\n\n') || result.answer || '';
          if (body || result.sources.length) {
            contextParts.push(
              `Web research for "${detail}":\n${body}\nSources: ${result.sources.map(s => `${s.title} (${s.url})`).slice(0, 6).join('; ')}`,
            );
          }
        } catch (err) {
          if (isCancel(err, opts.signal)) throw err;
          const message = messageOf(err);
          dispatch({ type: 'stepFinish', id, status: 'error', detail: message, now: now() });
          contextParts.push(`Web research failed: ${message}`);
        }
        continue;
      }

      if (planned.kind === 'image') {
        const prompt = plan.intent.imagePrompt;
        try {
          const url = gnxImageUrl(prompt);
          dispatch({ type: 'stepPatch', id, patch: { detail: prompt, lines: [`Prompt: ${prompt}`, 'Painting with GNX Image...'] } });
          await checkGnxImage(url, { fetchImpl: opts.fetchImpl, signal: opts.signal });
          dispatch({ type: 'stepPatch', id, patch: { image: { prompt, url }, lines: [`Prompt: ${prompt}`] } });
          dispatch({ type: 'stepFinish', id, status: 'done', detail: 'Image ready', now: now() });
          opts.onLibrary?.({ id: newId(), kind: 'image', title: prompt, subtitle: 'GNX Image 1.0', url, createdAt: createdAtIso(), chatId: opts.chatId });
          contextParts.push(`An image of "${prompt}" was generated and is shown to the user in the chat. Say one short line about it. Do not describe details you cannot see.`);
        } catch (err) {
          if (isCancel(err, opts.signal)) throw err;
          const message = messageOf(err);
          dispatch({ type: 'stepFinish', id, status: 'error', detail: message, now: now() });
          contextParts.push(`Image generation failed: ${message}`);
        }
        continue;
      }

      if (planned.kind === 'lurk') {
        const prompt = plan.intent.lurkPrompt || opts.text;
        const lurkSteps = new Map<string, string>();
        let lurkThoughts: string[] = [];
        const pushLines = (extra?: string) => {
          const lines = [...Array.from(lurkSteps.values()), ...lurkThoughts, ...(extra ? [extra] : [])];
          dispatch({ type: 'stepPatch', id, patch: { lines } });
        };
        try {
          dispatch({ type: 'stepPatch', id, patch: { detail: prompt, lines: ['Sending the build to Lurk...', `Prompt: ${prompt}`] } });
          const res = await startLurkBuild({
            prompt,
            token: CONFIG.lurkSessionToken,
            fetchImpl: opts.fetchImpl,
            signal: opts.signal,
            projectId: `prj_toby_${opts.chatId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}_${Date.now().toString(36)}`,
            onEvent: event => {
              if (event.type === 'job' && typeof event.jobId === 'string') {
                lurkSteps.set('job', `… Build job ${event.jobId.slice(0, 12)} is running`);
              } else if (event.type === 'step' && event.step && typeof event.step === 'object') {
                const step = event.step as Record<string, any>;
                const key = String(step.id || step.label || `s${lurkSteps.size}`);
                lurkSteps.set(key, lurkStepLine({ id: key, label: step.label, status: step.status, detail: step.detail }));
              } else if (event.type === 'delta' && typeof event.text === 'string' && event.text.trim()) {
                lurkThoughts = [...lurkThoughts, `Lurk: ${event.text.trim().replace(/\s+/g, ' ').slice(0, 150)}`].slice(-3);
              } else if (event.type === 'preview' && typeof event.path === 'string') {
                dispatch({ type: 'stepPatch', id, patch: { app: { title: 'Lurk preview', url: previewUrlFromPath(event.path) } } });
                lurkSteps.set('preview', '… Preview is live');
              }
              pushLines();
            },
          });
          const title = res.title || 'Lurk app';
          const url = res.previewUrl || '';
          if (!url) throw new TobyError('Lurk finished but did not send the app link. Tap Retry.', 'server', true);
          const app: ChatApp = { title, url };
          dispatch({ type: 'stepPatch', id, patch: { app, lines: [...Array.from(lurkSteps.values()), ...lurkThoughts, `✓ App ready: ${title}`, url] } });
          dispatch({ type: 'stepFinish', id, status: 'done', detail: `Built ${title}`, now: now() });
          opts.onLibrary?.({ id: newId(), kind: 'app', title, subtitle: 'Built with Lurk', url, createdAt: createdAtIso(), chatId: opts.chatId });
          contextParts.push(`Lurk built the app "${title}". App link: ${url}${res.files.length ? `. Files: ${res.files.join(', ')}` : ''}. Lurk's summary: ${res.reply || 'n/a'}\nThe user can open the app with the Preview button in the chat. Give the link in your answer.`);
        } catch (err) {
          if (isCancel(err, opts.signal)) throw err;
          const message = messageOf(err);
          dispatch({ type: 'stepFinish', id, status: 'error', detail: message, now: now() });
          contextParts.push(`The Lurk app build could not finish: ${message}`);
        }
        continue;
      }

      if (planned.kind === 'computer') {
        const runId = newId();
        let language: RunLanguage = 'python';
        let source = '';
        let commandLabel = '';
        let run: WorkspaceRun | undefined;
        try {
          if (plan.intent.code) {
            language = plan.intent.code.language;
            source = plan.intent.code.source;
            commandLabel = `Run ${language} script`;
          } else if (plan.intent.expression) {
            language = 'python';
            source = `print(${plan.intent.expression})`;
            commandLabel = `Compute ${plan.intent.expression}`;
          } else {
            dispatch({ type: 'stepPatch', id, patch: { lines: ['Writing the script...'] } });
            const generated = opts.generateCode
              ? await opts.generateCode(opts.text)
              : await writeCodeWithSmith({ text: opts.text, history: opts.history, chatId: opts.chatId, profile: opts.profile, fetchImpl: opts.fetchImpl, signal: opts.signal });
            language = generated.language;
            source = generated.source;
            commandLabel = `Run ${language} script`;
          }
          const fileName = `script-${Date.now().toString(36)}.${extensionFor(language)}`;
          const startedIso = createdAtIso();
          opts.onWorkspaceFile?.({ name: fileName, language, content: source, createdAt: startedIso });
          run = { id: runId, command: commandLabel, language, status: 'running', startedAt: startedIso };
          opts.onWorkspaceRun?.(run);
          dispatch({
            type: 'stepPatch',
            id,
            patch: { detail: commandLabel, lines: [`$ ${commandLabel}`, `File: ${fileName}`, 'Running in the cloud workspace...'] },
          });
          const result = await runSandbox(language, source, { fetchImpl: opts.fetchImpl, signal: opts.signal });
          const outLines = result.output.split('\n').slice(0, 14);
          dispatch({ type: 'stepPatch', id, patch: { output: result.output, lines: [`$ ${commandLabel}`, ...outLines] } });
          opts.onWorkspaceRun?.({ ...run, status: result.ok ? 'done' : 'error', output: result.output, endedAt: createdAtIso() });
          dispatch({
            type: 'stepFinish',
            id,
            status: result.ok ? 'done' : 'error',
            detail: result.ok ? 'Finished with no errors' : `Exited with code ${result.exitCode}`,
            now: now(),
          });
          contextParts.push(`The workspace computer ran a ${language} script and returned this output:\n${result.output.slice(0, 4000)}`);
        } catch (err) {
          if (isCancel(err, opts.signal)) throw err;
          const message = messageOf(err);
          if (run) opts.onWorkspaceRun?.({ ...run, status: 'error', output: message, endedAt: createdAtIso() });
          dispatch({ type: 'stepFinish', id, status: 'error', detail: message, now: now() });
          contextParts.push(`The workspace computer could not run the request: ${message}`);
        }
        continue;
      }
    }

    if (opts.signal.aborted) throw new TobyError('Stopped by you.', 'cancelled', false);
    closeThink();

    const history = turnsOf(opts.history);
    const context = contextParts.join('\n\n');
    const runStream = (text: string, withContext: boolean, priorText: string, mode: 'instant' | 'think') => {
      const turns: HistoryTurn[] = !withContext && priorText ? [...history, { role: 'assistant', text: priorText }] : history;
      const request = buildZenRequest({
        history: turns,
        text,
        mode,
        threadId: opts.chatId,
        ...(withContext ? { context } : {}),
        personality: opts.profile.personality,
        profileName: opts.profile.name,
      });
      return streamChat({
        request,
        token: CONFIG.zenSessionToken,
        fetchImpl: opts.fetchImpl,
        signal: opts.signal,
        onText: delta => {
          fullText += delta;
          dispatch({ type: 'text', delta });
        },
        onLimit: () => dispatch({ type: 'limit' }),
      });
    };

    let stream = await runStream(opts.text, true, '', plan.mode);
    let continues = 0;
    while (stream.limited && continues < MAX_AUTO_CONTINUES && !opts.signal.aborted) {
      continues += 1;
      const before = fullText.length;
      const next = await runStream(CONTINUE_TEXT, false, fullText, 'instant');
      if (fullText.length === before) break;
      stream = next;
      if (!next.limited) dispatch({ type: 'limitSet', limited: false });
    }

    if (docStepId) {
      const title = plan.intent.docTitle || 'Untitled document';
      const words = fullText.trim().split(/\s+/).filter(Boolean).length;
      if (fullText.trim()) {
        dispatch({
          type: 'stepPatch',
          id: docStepId,
          patch: {
            doc: { id: docId, title },
            output: fullText.slice(0, 4000),
            lines: [`Saved "${title}" to the Library`, `${words} words`],
          },
        });
        dispatch({ type: 'stepFinish', id: docStepId, status: 'done', detail: 'Saved to the Library', now: now() });
        opts.onLibrary?.({ id: docId, kind: 'doc', title, subtitle: `${words} words`, content: fullText, createdAt: createdAtIso(), chatId: opts.chatId });
      } else {
        dispatch({ type: 'stepFinish', id: docStepId, status: 'error', detail: 'The answer was empty, so no document was saved.', now: now() });
      }
    }

    dispatch({ type: 'done', now: now() });
    opts.onFinish?.({ ok: true });
  } catch (err) {
    if (timer) clearInterval(timer);
    if (isCancel(err, opts.signal)) {
      dispatch({ type: 'stopped', now: now() });
      opts.onFinish?.({ ok: false });
      return;
    }
    if (!thinkClosed) closeThink('error', messageOf(err));
    dispatch({ type: 'error', error: messageOf(err) });
    opts.onFinish?.({ ok: false });
  } finally {
    if (timer) clearInterval(timer);
  }
}

/** Continue a cut off answer. The new text is added to the same message. */
export async function continueAnswer(opts: ContinueAnswerOptions): Promise<void> {
  const now = opts.now || (() => Date.now());
  const dispatch = opts.dispatch;
  let appended = '';
  try {
    const history: HistoryTurn[] = [...turnsOf(opts.history), { role: 'assistant', text: opts.partial }];
    const request = buildZenRequest({
      history,
      text: CONTINUE_TEXT,
      mode: 'instant',
      threadId: opts.chatId,
      personality: opts.profile.personality,
      profileName: opts.profile.name,
    });
    const result = await streamChat({
      request,
      token: CONFIG.zenSessionToken,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
      onText: delta => {
        appended += delta;
        dispatch({ type: 'text', delta });
      },
      onLimit: () => dispatch({ type: 'limit' }),
    });
    dispatch({ type: 'limitSet', limited: result.limited || !appended.trim() });
    dispatch({ type: 'done', now: now() });
    opts.onFinish?.({ ok: true });
  } catch (err) {
    if (isCancel(err, opts.signal)) {
      dispatch({ type: 'stopped', now: now() });
    } else {
      dispatch({ type: 'error', error: messageOf(err) });
    }
    opts.onFinish?.({ ok: false });
  }
}

/** The trail step a tool uses, exported for tests. */
export function trailStepForTest(kind: TrailStep['kind'], id: string, title: string, detail?: string): TrailStep {
  return { id, kind, title, ...(detail ? { detail } : {}), status: 'running', startedAt: 0 };
}
