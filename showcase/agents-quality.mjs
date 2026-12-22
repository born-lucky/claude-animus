// Animus Agents: the report card. A pure function over the steps agents-stream.mjs reads from a transcript.
//
//   import { reportCard } from './agents-quality.mjs';
//   reportCard(steps, { state }) -> {
//     checked,     true: a test / verify / build / lint command ran after the last edit
//                  false: files were edited and nothing checked them afterwards
//                  null: nothing was edited, so there was nothing to check
//     checkedOk,   the last such check's result: true passed, false failed, null unknown or no check
//     errors,      tool results that came back as errors (permission denials not counted here)
//     denials,     tool uses the owner (or a permission rule) refused
//     neededYou,   times it had to wait for the owner: questions it asked (AskUserQuestion, ExitPlanMode),
//                  denials, and messages the owner sent after the first prompt (interruptions excluded)
//     filesEdited, how many different files Edit / Write / MultiEdit / NotebookEdit touched
//     files,       those paths (first 50)
//     durationMs,  last step time minus first step time (0 when fewer than two timed steps)
//     ended        'replied'      its last word was a reply to the owner
//                  'interrupted'  the owner stopped it
//                  'failed'       its last action failed and nothing came after it
//                  'working'      it is mid-action (last step is a tool call or a result)
//                  'stopped' / 'failed' when opts.state says so (the roster knows best)
//                  'empty'        no steps
//   }
// Cost is not here: agents.mjs adds it from usage.mjs by session.
//
// A step is { at, kind:'say'|'tool'|'result'|'user'|'helper', text, tool, ok, id?, file?, cmd?, denied? } as
// agents-stream.mjs builds it. No I/O, no clock: the same steps always give the same card.

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const ASK_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
// a shell command that checks the work. Words, so "latest" or "contest" do not count.
const CHECK_RE = /(^|[\s;&|(/"'`])(test|tests|jest|vitest|mocha|ava|tap|pytest|unittest|tox|nox|go\s+(test|vet|build)|cargo\s+(test|check|build|clippy)|dotnet\s+(test|build)|mvn\s+(test|verify)|gradle\w*\s+(test|check|build)|ctest|make\s+(test|check)|tsc|eslint|ruff|mypy|pyright|flake8|lint|check|verify|build|playwright|cypress|node\s+--test|node\s+\S*(test|check|verify|lint)\S*\.m?[jt]s)\b/i;
const CHECK_DESC_RE = /\b(run(s|ning)?\s+(the\s+)?(unit\s+|e2e\s+|all\s+)?(tests?|checks?|linter|lint|build|type[- ]?check)|verify|type[- ]?check)\b/i;
const INTERRUPT_RE = /^\s*\[Request interrupted by user/i;

export const isCheck = s => !!s && s.kind === 'tool' && s.tool === 'Bash' && (CHECK_RE.test(String(s.cmd || '')) || CHECK_DESC_RE.test(String(s.text || '')));
export const isEdit = s => !!s && s.kind === 'tool' && EDIT_TOOLS.has(s.tool);
export const isInterrupt = s => !!s && s.kind === 'user' && INTERRUPT_RE.test(String(s.text || ''));

export function reportCard(steps, opts = {}) {
  const list = Array.isArray(steps) ? steps.filter(s => s && typeof s === 'object') : [];
  const card = { checked: null, checkedOk: null, errors: 0, denials: 0, neededYou: 0, filesEdited: 0, files: [], durationMs: 0, ended: 'empty' };
  if (!list.length) return withState(card, opts.state);

  const files = new Set(), resultById = new Map();
  for (const s of list) if (s.kind === 'result' && s.id) resultById.set(s.id, s);
  let lastEdit = -1, lastCheck = -1, seenUser = false, first = null, last = null;
  list.forEach((s, i) => {
    if (typeof s.at === 'number' && isFinite(s.at)) { if (first === null || s.at < first) first = s.at; if (last === null || s.at > last) last = s.at; }
    if (isEdit(s)) { lastEdit = i; if (s.file) files.add(String(s.file)); }
    if (isCheck(s)) lastCheck = i;
    if (s.kind === 'tool' && ASK_TOOLS.has(s.tool)) card.neededYou++;
    if (s.kind === 'result') {
      if (s.denied) { card.denials++; card.neededYou++; }
      else if (s.ok === false) card.errors++;
    }
    if (s.kind === 'user') {
      if (isInterrupt(s)) return;
      if (seenUser) card.neededYou++;
      seenUser = true;
    }
  });
  if (lastEdit >= 0) card.checked = lastCheck > lastEdit;
  if (lastCheck >= 0) {
    const c = list[lastCheck], r = c.id ? resultById.get(c.id) : null;
    card.checkedOk = r ? r.ok !== false : (typeof c.ok === 'boolean' ? c.ok : null);
  }
  card.filesEdited = files.size;
  card.files = [...files].slice(0, 50);
  card.durationMs = first !== null && last !== null ? last - first : 0;

  // how it ended: by the last step (an owner's message last means it is answering it: 'working')
  const tail = list[list.length - 1];
  if (isInterrupt(tail)) card.ended = 'interrupted';
  else if (tail.kind === 'say') card.ended = 'replied';
  else if (tail.kind === 'result' && tail.ok === false && !tail.denied) card.ended = 'failed';
  else card.ended = 'working';
  return withState(card, opts.state);
}

function withState(card, state) {
  if (state === 'failed') card.ended = 'failed';
  else if (state === 'stopped' && card.ended !== 'replied') card.ended = 'stopped';
  return card;
}

export default reportCard;
