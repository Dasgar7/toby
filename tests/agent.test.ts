import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agentReducer,
  initialAgentState,
  makePlan,
  looksCutOff,
  shouldShowContinue,
  extractCode,
  detectExpression,
  cleanImagePrompt,
  cleanQuery,
  docTitleFor,
  describeTrail,
  type AgentAction,
} from '../src/agent';
import type { ChatMessage, TrailStep } from '../src/types';

const baseMessage = (): ChatMessage => ({
  id: 'a1',
  role: 'assistant',
  text: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  steps: [],
  thoughts: [],
  status: 'thinking',
});

function run(actions: AgentAction[], state = initialAgentState(baseMessage())) {
  return actions.reduce((acc, action) => agentReducer(acc, action), state);
}

test('start resets the message into a clean thinking state', () => {
  const dirty: ChatMessage = { ...baseMessage(), text: 'old', steps: [{ id: 'x', kind: 'search', title: 'x', status: 'done' }], error: 'old error' };
  const state = agentReducer(initialAgentState(dirty), {
    type: 'start',
    message: { ...baseMessage(), text: 'junk', thoughts: ['junk'] },
  });
  assert.equal(state.message.status, 'thinking');
  assert.equal(state.message.text, '');
  assert.deepEqual(state.message.steps, []);
  assert.deepEqual(state.message.thoughts, []);
  assert.equal(state.message.error, undefined);
});

test('thinking line, plan paragraphs, tool steps, text and done flow in order', () => {
  const searchStep: TrailStep = { id: 'search-0', kind: 'search', title: 'Search the web', detail: 'latest AI news', status: 'running', startedAt: 100 };
  const state = run([
    { type: 'start', message: baseMessage() },
    { type: 'stepAdd', step: { id: 'think', kind: 'think', title: 'Thinking', status: 'running', startedAt: 100 } },
    { type: 'thought', text: 'I will search the web.' },
    { type: 'thought', text: 'Then I will answer.' },
    { type: 'stepPatch', id: 'think', patch: { detail: '3s' } },
    { type: 'stepFinish', id: 'think', status: 'done', detail: 'Thought for 3s', now: 4100 },
    { type: 'planDone', seconds: 4 },
    { type: 'stepAdd', step: searchStep },
    { type: 'stepPatch', id: 'search-0', patch: { lines: ['example.com · A page'], sources: [{ url: 'https://example.com/a', title: 'A page', site: 'example.com' }] } },
    { type: 'stepFinish', id: 'search-0', status: 'done', detail: 'Read 1 site', now: 7000 },
    { type: 'text', delta: 'Hello ' },
    { type: 'text', delta: 'world.' },
    { type: 'done', now: 8000 },
  ]);
  const m = state.message;
  assert.equal(m.status, 'done');
  assert.equal(m.thinkingSeconds, 4);
  assert.equal(m.thinkingDone, true);
  assert.deepEqual(m.thoughts, ['I will search the web.', 'Then I will answer.']);
  assert.equal(m.steps.length, 2);
  assert.equal(m.steps[0]!.detail, 'Thought for 3s');
  assert.equal(m.steps[0]!.endedAt, 4100);
  assert.equal(m.steps[1]!.status, 'done');
  assert.equal(m.steps[1]!.endedAt, 7000);
  assert.deepEqual(m.steps[1]!.lines, ['example.com · A page']);
  assert.equal(m.sources?.length, 1, 'search sources show on the message');
  assert.equal(m.text, 'Hello world.');
  assert.equal(m.limited, undefined);
});

test('step results (image, app, sources) are copied onto the message inline', () => {
  const state = run([
    { type: 'start', message: baseMessage() },
    { type: 'stepAdd', step: { id: 'image-0', kind: 'image', title: 'Generate an image', status: 'running' } },
    { type: 'stepPatch', id: 'image-0', patch: { image: { prompt: 'a bear', url: 'https://img/1.jpg' } } },
    { type: 'stepAdd', step: { id: 'lurk-1', kind: 'lurk', title: 'Ask Lurk', status: 'running' } },
    { type: 'stepPatch', id: 'lurk-1', patch: { app: { title: 'Habit Tracker', url: 'https://lurk/preview/1/index.html' } } },
  ]);
  assert.equal(state.message.image?.url, 'https://img/1.jpg');
  assert.equal(state.message.image?.prompt, 'a bear');
  assert.equal(state.message.app?.title, 'Habit Tracker');
});

test('step errors are marked red and do not remove earlier steps', () => {
  const state = run([
    { type: 'start', message: baseMessage() },
    { type: 'stepAdd', step: { id: 'lurk-0', kind: 'lurk', title: 'Ask Lurk', status: 'running' } },
    { type: 'stepFinish', id: 'lurk-0', status: 'error', detail: 'Lurk needs a token.', now: 500 },
  ]);
  assert.equal(state.message.steps[0]!.status, 'error');
  assert.equal(state.message.steps[0]!.detail, 'Lurk needs a token.');
  assert.equal(state.message.status, 'thinking');
});

test('limit marks the message limited and Continue is offered until cleared', () => {
  let state = run([
    { type: 'start', message: baseMessage() },
    { type: 'text', delta: 'A long answer that was cut off in the middle of a sentence and' },
    { type: 'limit' },
    { type: 'done', now: 1000 },
  ]);
  assert.equal(state.message.limited, true);
  assert.equal(shouldShowContinue(state.message), true);
  state = agentReducer(state, { type: 'limitSet', limited: false });
  assert.equal(state.message.limited, undefined);
});

test('error and stopped mark running steps as failed and clear the busy state', () => {
  const errorState = run([
    { type: 'start', message: baseMessage() },
    { type: 'stepAdd', step: { id: 'think', kind: 'think', title: 'Thinking', status: 'running' } },
    { type: 'text', delta: 'partial' },
    { type: 'error', error: 'GNX Smith is busy.' },
  ]);
  assert.equal(errorState.message.status, 'error');
  assert.equal(errorState.message.error, 'GNX Smith is busy.');
  assert.equal(errorState.message.steps[0]!.status, 'error');
  assert.equal(errorState.message.text, 'partial', 'partial text is kept');

  const stoppedState = run([
    { type: 'start', message: baseMessage() },
    { type: 'stepAdd', step: { id: 'search-0', kind: 'search', title: 'Search the web', status: 'running' } },
    { type: 'stopped', now: 900 },
  ]);
  assert.equal(stoppedState.message.status, 'stopped');
  assert.equal(stoppedState.message.steps[0]!.detail, 'Stopped by you.');
  assert.equal(stoppedState.message.steps[0]!.endedAt, 900);
});

test('feedback is stored on the message and can be changed', () => {
  let state = agentReducer(initialAgentState(baseMessage()), { type: 'feedback', verdict: 'like' });
  assert.equal(state.message.feedback, 'like');
  state = agentReducer(state, { type: 'feedback', verdict: 'dislike', note: 'Too long' });
  assert.equal(state.message.feedback, 'dislike');
  assert.equal(state.message.feedbackNote, 'Too long');
  state = agentReducer(state, { type: 'feedback', verdict: null });
  assert.equal(state.message.feedback, undefined);
});

test('unknown step ids and empty deltas are harmless', () => {
  const start = initialAgentState(baseMessage());
  assert.equal(agentReducer(start, { type: 'stepFinish', id: 'nope', status: 'done', now: 1 }), start);
  assert.equal(agentReducer(start, { type: 'stepPatch', id: 'nope', patch: { detail: 'x' } }), start);
  assert.equal(agentReducer(start, { type: 'text', delta: '' }), start);
});

test('looksCutOff detects open code fences and mid sentence stops', () => {
  assert.equal(looksCutOff('This is a complete answer.'), false);
  const long = 'This is a long answer. '.repeat(20) + 'and then it stops with a comma,';
  assert.equal(looksCutOff(long), true);
  const code = 'Here is the code:\n```python\n' + 'print("hi")\n'.repeat(30);
  assert.equal(looksCutOff(code), true);
  const closed = 'Here is the code:\n```python\n' + 'print("hi")\n'.repeat(30) + '```';
  assert.equal(looksCutOff(closed), false);
  assert.equal(looksCutOff('short, '), false, 'short text is never treated as cut off');
});

test('planner sends research questions to web search', () => {
  const plan = makePlan('Search the latest AI news and sum it up for me');
  assert.equal(plan.intent.research, true);
  assert.equal(plan.intent.image, false);
  assert.equal(plan.intent.build, false);
  assert.equal(plan.intent.writing, false);
  assert.equal(plan.steps[0]!.kind, 'search');
  assert.equal(plan.steps[0]!.detail, 'latest AI news and sum it up for me');
  assert.equal(plan.mode, 'think');
  const fact = makePlan('Who won the 2022 World Cup?');
  assert.equal(fact.intent.research, true);
});

test('planner sends image requests to GNX Image only', () => {
  const plan = makePlan('Draw a cozy cabin in the snow at sunset');
  assert.equal(plan.intent.image, true);
  assert.equal(plan.intent.research, false);
  assert.equal(plan.intent.build, false);
  assert.deepEqual(plan.steps.map(s => s.kind), ['image']);
  assert.equal(plan.intent.imagePrompt, 'Cozy cabin in the snow at sunset');
  assert.equal(cleanImagePrompt('Generate an image of a red fox'), 'A red fox');
});

test('planner hands app and website builds to Lurk', () => {
  const app = makePlan('Build me a habit tracker web app');
  assert.equal(app.intent.build, true);
  assert.equal(app.intent.research, false);
  assert.deepEqual(app.steps.map(s => s.kind), ['lurk']);
  assert.equal(app.steps[0]!.detail, 'Build me a habit tracker web app');
  const site = makePlan('Make a landing page for my coffee shop');
  assert.equal(site.intent.build, true);
  const lurk = makePlan('Use Lurk to make something fun');
  assert.equal(lurk.intent.build, true);
});

test('planner runs code blocks, arithmetic and script requests on the computer', () => {
  const codePlan = makePlan('Run this:\n```python\nprint(2 + 2)\n```');
  assert.equal(codePlan.intent.runCode, true);
  assert.equal(codePlan.intent.code?.language, 'python');
  assert.equal(codePlan.intent.code?.source, 'print(2 + 2)');
  assert.deepEqual(codePlan.steps.map(s => s.kind), ['computer']);
  assert.equal(detectExpression('what is 17 * 23?'), '17 * 23');
  assert.equal(detectExpression('what is the capital of France?'), undefined);
  const expr = makePlan('Calculate 12 * (3 + 4)');
  assert.equal(expr.intent.runCode, true);
  assert.equal(expr.intent.expression, '12 * (3 + 4)');
  const script = makePlan('Run a Python script that lists prime numbers under 50');
  assert.equal(script.intent.runCode, true);
  assert.equal(script.intent.code, undefined);
  assert.equal(extractCode('```js\nconsole.log(1)\n```')?.language, 'javascript');
  assert.equal(extractCode('```bash\necho hi\n```')?.language, 'bash');
});

test('planner writes documents and does not search for them', () => {
  const plan = makePlan('Write a short email asking for a meeting');
  assert.equal(plan.intent.writing, true);
  assert.equal(plan.intent.research, false);
  assert.equal(plan.intent.runCode, false);
  assert.deepEqual(plan.steps.map(s => s.kind), ['doc']);
  assert.equal(plan.intent.docTitle.length > 0, true);
  assert.equal(docTitleFor('Write a short email asking for a meeting'), 'Email asking for a meeting');
  const report = makePlan('Research and write a report on the latest AI agent news');
  assert.equal(report.intent.research, true);
  assert.equal(report.intent.writing, true);
  assert.deepEqual(report.steps.map(s => s.kind), ['search', 'doc']);
});

test('planner keeps small talk and plain questions to the model itself', () => {
  assert.deepEqual(makePlan('hey').steps, []);
  assert.equal(makePlan('hey').mode, 'instant');
  assert.deepEqual(makePlan('What can you do?').steps, []);
  assert.deepEqual(makePlan('Explain how a car engine works').steps, []);
  const mixed = makePlan('Search the latest AI news, draw a sunset beach, and build me a todo app');
  assert.equal(mixed.intent.research, true);
  assert.equal(mixed.intent.image, true);
  assert.equal(mixed.intent.build, true);
  assert.deepEqual(mixed.steps.map(s => s.kind), ['search', 'image', 'lurk']);
  assert.equal(cleanQuery('Search the latest AI news'), 'latest AI news');
});

test('describeTrail summarizes tool status', () => {
  const m = run([
    { type: 'start', message: baseMessage() },
    { type: 'stepAdd', step: { id: 'think', kind: 'think', title: 'Thinking', status: 'running' } },
    { type: 'stepAdd', step: { id: 'search-0', kind: 'search', title: 'Search the web', status: 'done' } },
  ]).message;
  assert.equal(describeTrail(m), 'search:done');
});
