// Pure rules for TWOmuch. No browser APIs here, so everything can be tested
// with `node --test`. Anything that depends on the time takes it as an argument.

export const APP_ID = 'twomuch';
export const BACKUP_VERSION = 1;
export const SLOTS = 2;
export const ROOTS = ['sad', 'angry', 'scared', 'joyful', 'surprised', 'peaceful'];
export const HEAVY_ROOTS = ['sad', 'angry', 'scared'];
export const ENERGIES = ['low', 'medium', 'high', 'any'];
export const ACTIVITIES = ['physical', 'creative', 'focused', 'any'];
export const STATUSES = ['open', 'done', 'archived'];
export const BACKUP_REMINDER_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export const SEED_EMOTIONS = [
  ...ROOTS.map((word) => ({ word, root: word })),
  { word: 'anger', root: 'angry' },
  { word: 'fear', root: 'scared' },
  { word: 'joy', root: 'joyful' },
  { word: 'surprise', root: 'surprised' },
  { word: 'anxious', root: 'scared' },
  { word: 'guilty', root: 'sad' },
];

/**
 * Bring an emotion map saved under the earlier roots (mad, powerful) up to date:
 * mad becomes angry, powerful becomes unmapped (it has no direct successor), and any
 * missing seed words are added. Returns { entries, changed }.
 */
export function migrateEmotionMap(entries) {
  if (!entries.some((e) => e.root === 'mad' || e.root === 'powerful')) return { entries, changed: false };
  const out = entries.map((e) => (e.root === 'mad' ? { ...e, root: 'angry' } : e.root === 'powerful' ? { ...e, root: 'unmapped' } : e));
  const have = new Set(out.map((e) => e.word));
  for (const seed of SEED_EMOTIONS) if (!have.has(seed.word)) out.push(seed);
  return { entries: out, changed: true };
}

export const DEFAULT_SETTINGS = {
  rechargeDays: 3,
  heavyRun: 2,
  reviewSize: 10,
  lastExport: null,
  lastReview: null,
};

const pad = (n) => String(n).padStart(2, '0');

/** The Day (YYYY-MM-DD) a moment belongs to. A Day runs 4 a.m. to 4 a.m. local time. */
export function dayDate(now) {
  const d = new Date(now);
  // Built from local calendar fields at noon, so daylight saving cannot shift the date.
  const shifted = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getHours() < 4 ? 1 : 0), 12);
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
}

export function normaliseWord(word) {
  return String(word).trim().toLowerCase().replace(/\s+/g, ' ');
}

export function newTask(id, text, createdAt) {
  return {
    id,
    text,
    createdAt,
    status: 'open',
    deadline: 'unset', // 'unset' | 'none' | 'YYYY-MM-DD'
    energy: 'unset',
    activityType: 'unset',
    emotionWords: [],
    lastSuggested: null,
    passedDeadlineAskedFor: null,
  };
}

export function hasDeadlineDate(task) {
  return /^\d{4}-\d{2}-\d{2}$/.test(task.deadline);
}

/** A due task is open with a deadline of today or earlier. */
export function isDue(task, today) {
  return task.status === 'open' && hasDeadlineDate(task) && task.deadline <= today;
}

/** `roots` is a Map of word -> root. Unmapped or unknown words do not count. */
export function isHeavy(task, roots) {
  return task.emotionWords.some((w) => HEAVY_ROOTS.includes(roots.get(w)));
}

/** A deadline of "none" does not count as classifying (P3). */
export function isUnclassified(task) {
  return !hasDeadlineDate(task) && task.energy === 'unset' && task.activityType === 'unset' && task.emotionWords.length === 0;
}

/** Oldest deadline first, then oldest capture. */
export function dueOrder(a, b) {
  if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
  return a.createdAt - b.createdAt;
}

// ---- Picks -----------------------------------------------------------------
// A pick list is an array of { taskId, completed }; a completed Pick keeps its slot.

/**
 * Let due tasks claim open slots. Call this only when a Day starts or a task becomes
 * due (pass `only` with that task's id), never in response to the user's own swap or
 * removal (P1).
 */
export function claimDue(picks, tasks, today, only = null) {
  const out = picks.slice();
  const taken = new Set(out.map((p) => p.taskId));
  const candidates = tasks
    .filter((t) => isDue(t, today) && !taken.has(t.id) && (!only || only.includes(t.id)))
    .sort(dueOrder);
  for (const t of candidates) {
    if (out.length >= SLOTS) break;
    out.push({ taskId: t.id, completed: false });
  }
  return out;
}

/** Returns the new list, or null when there is no open slot or the task is already picked. */
export function addPick(picks, taskId) {
  if (picks.length >= SLOTS || picks.some((p) => p.taskId === taskId)) return null;
  return [...picks, { taskId, completed: false }];
}

/** Puts a Pick back. A completed Pick keeps its slot, so it is left alone. */
export function removePick(picks, taskId) {
  return picks.filter((p) => p.taskId !== taskId || p.completed);
}

export function setPickCompleted(picks, taskId, completed) {
  return picks.map((p) => (p.taskId === taskId ? { ...p, completed } : p));
}

// ---- Days ------------------------------------------------------------------

export function newDay(date, picks = []) {
  return { date, picks, workDayOverride: null, checkin: {} };
}

/** When a Day ends: drop check-in answers and unfinished Picks, recording nothing. */
export function closeDay(day) {
  return { ...day, picks: day.picks.filter((p) => p.completed), workDayOverride: null, checkin: {} };
}

/** True when a passed deadline has not been asked about yet. */
export function needsDeadlineQuestion(task, today) {
  return task.status === 'open' && hasDeadlineDate(task) && task.deadline < today && task.passedDeadlineAskedFor !== task.deadline;
}

// ---- History ---------------------------------------------------------------

export function historyEntry(id, task, wasHeavy, completedAt) {
  return { id, kind: 'task', itemId: task.id, text: task.text, completedAt, wasHeavy };
}

/** Completion can be undone until the Day it happened in ends. */
export function canUndo(entry, now) {
  return dayDate(entry.completedAt) === dayDate(now);
}

// ---- Backup ----------------------------------------------------------------

export function shouldRemindBackup(settings, firstUse, nowMs) {
  const base = settings.lastExport ?? firstUse ?? nowMs;
  return nowMs - base >= BACKUP_REMINDER_DAYS * DAY_MS;
}

export function buildBackup(data, nowMs) {
  return { app: APP_ID, version: BACKUP_VERSION, exportedAt: nowMs, data };
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;
const isDateStr = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function taskProblem(t) {
  if (!isObj(t)) return 'not an object';
  if (!isStr(t.id)) return 'missing id';
  if (typeof t.text !== 'string') return 'missing text';
  if (!isNum(t.createdAt)) return 'bad createdAt';
  if (!STATUSES.includes(t.status)) return 'bad status';
  if (!(t.deadline === 'unset' || t.deadline === 'none' || isDateStr(t.deadline))) return 'bad deadline';
  if (!(t.energy === 'unset' || ENERGIES.includes(t.energy))) return 'bad energy';
  if (!(t.activityType === 'unset' || ACTIVITIES.includes(t.activityType))) return 'bad activity type';
  if (!Array.isArray(t.emotionWords) || !t.emotionWords.every((w) => typeof w === 'string')) return 'bad emotion words';
  if (!(t.lastSuggested === null || isNum(t.lastSuggested))) return 'bad lastSuggested';
  if (!(t.passedDeadlineAskedFor === null || isDateStr(t.passedDeadlineAskedFor))) return 'bad passedDeadlineAskedFor';
  return null;
}

function dayProblem(d) {
  if (!isObj(d) || !isDateStr(d.date)) return 'bad date';
  if (!Array.isArray(d.picks) || d.picks.length > SLOTS) return 'bad picks';
  if (!d.picks.every((p) => isObj(p) && isStr(p.taskId) && typeof p.completed === 'boolean')) return 'bad pick';
  return null;
}

function historyProblem(e) {
  if (!isObj(e) || !isStr(e.id)) return 'missing id';
  if (e.kind !== 'task' && e.kind !== 'recharge') return 'bad kind';
  if (!isStr(e.itemId) || typeof e.text !== 'string') return 'bad item';
  if (!isNum(e.completedAt) || typeof e.wasHeavy !== 'boolean') return 'bad completion';
  return null;
}

function mapProblem(m) {
  if (!isObj(m) || !isStr(m.word)) return 'missing word';
  if (!(ROOTS.includes(m.root) || m.root === 'unmapped')) return 'bad root';
  return null;
}

/** Checks a parsed backup without touching any data. Returns { ok } or { ok: false, error }. */
export function validateBackup(b) {
  const fail = (error) => ({ ok: false, error });
  if (!isObj(b) || b.app !== APP_ID) return fail('This is not a TWOmuch backup.');
  if (b.version !== BACKUP_VERSION) return fail(`This backup has version ${b.version}, which this app cannot read.`);
  const d = b.data;
  if (!isObj(d)) return fail('The backup has no data.');
  for (const key of ['tasks', 'days', 'history', 'emotionMap', 'recharge']) {
    if (!Array.isArray(d[key])) return fail(`The backup is missing its ${key} list.`);
  }
  if (!isObj(d.settings)) return fail('The backup is missing its settings.');
  const checks = [
    ['task', d.tasks, taskProblem],
    ['day', d.days, dayProblem],
    ['history entry', d.history, historyProblem],
    ['emotion word', d.emotionMap, mapProblem],
  ];
  for (const [label, rows, check] of checks) {
    for (const row of rows) {
      const problem = check(row);
      if (problem) return fail(`A ${label} in the backup is invalid (${problem}).`);
    }
  }
  if (!d.recharge.every((r) => isObj(r) && isStr(r.id))) return fail('A recharge item in the backup is invalid.');
  for (const [label, rows] of [['task', d.tasks], ['history entry', d.history]]) {
    if (new Set(rows.map((r) => r.id)).size !== rows.length) return fail(`The backup repeats a ${label} id.`);
  }
  return { ok: true };
}
