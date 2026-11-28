import * as store from './storage.js';
import * as L from './logic.js';

// ---- State -----------------------------------------------------------------

const S = {
  tasks: [],
  history: [],
  map: new Map(), // emotion word -> root
  settings: null,
  day: null,
  today: '',
  view: 'today',
  captured: null, // id of the task just captured, for the "Classify this?" prompt
};

const $ = (id) => document.getElementById(id);
const uuid = () => crypto.randomUUID();
const put = (name, rec) => ({ store: name, put: rec });
const del = (name, key) => ({ store: name, del: key });
const taskById = (id) => S.tasks.find((t) => t.id === id);

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(kid));
  }
  return el;
}

function fmtDate(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

// ---- Loading and the Day ---------------------------------------------------

async function loadAll() {
  const [tasks, days, history, mapRows, settingsRows] = await Promise.all(
    ['tasks', 'days', 'history', 'emotionMap', 'settings'].map(store.getAll),
  );
  const ops = [];

  const migrated = L.migrateEmotionMap(mapRows);
  if (migrated.changed) {
    mapRows.splice(0, mapRows.length, ...migrated.entries);
    for (const e of mapRows) ops.push(put('emotionMap', e));
  }

  let settings = settingsRows.find((r) => r.key === 'main');
  if (!settings) {
    // First use: create settings and seed the emotion map.
    settings = { key: 'main', ...L.DEFAULT_SETTINGS, firstUse: Date.now() };
    ops.push(put('settings', settings));
    for (const e of L.SEED_EMOTIONS) {
      mapRows.push(e);
      ops.push(put('emotionMap', e));
    }
  }

  const today = L.dayDate(new Date());
  let day = null;
  for (const d of days) {
    if (d.date === today) {
      day = d;
    } else if (d.date < today) {
      const closed = L.closeDay(d);
      if (closed.picks.length !== d.picks.length || Object.keys(d.checkin ?? {}).length > 0) ops.push(put('days', closed));
    }
  }
  if (!day) {
    // A new Day starts: due tasks claim open slots, oldest deadline first.
    day = L.newDay(today, L.claimDue([], tasks, today));
    ops.push(put('days', day));
  }

  await store.commit(ops);
  S.tasks = tasks;
  S.history = history;
  S.map = new Map(mapRows.map((r) => [r.word, r.root]));
  S.settings = settings;
  S.day = day;
  S.today = today;
}

async function checkRollover() {
  if (L.dayDate(new Date()) !== S.today) {
    await loadAll();
    render();
  }
}

// ---- Modals ----------------------------------------------------------------

function modal(build) {
  return new Promise((resolve) => {
    let result;
    const dlg = h('dialog');
    dlg.append(...[build((v) => { result = v; dlg.close(); })].flat());
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

function select(options, value) {
  return h('select', {}, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
}

const ENERGY_OPTIONS = [['unset', '—'], ...L.ENERGIES.map((e) => [e, e])];
const ACTIVITY_OPTIONS = [['unset', '—'], ...L.ACTIVITIES.map((a) => [a, a])];

function editDialog(task) {
  return modal((close) => {
    const words = [...task.emotionWords];
    const text = h('input', { type: 'text', value: task.text, required: true });
    const chips = h('div', { class: 'chips' });
    const drawChips = () =>
      chips.replaceChildren(
        ...words.map((w) =>
          h('button', { type: 'button', class: 'chip', 'aria-label': `Remove ${w}`, onclick: () => { words.splice(words.indexOf(w), 1); drawChips(); } }, `${w} ×`),
        ),
      );
    const wordIn = h('input', { type: 'text', list: 'emotion-list', placeholder: 'e.g. anxious', enterkeyhint: 'done' });
    const addWord = () => {
      const w = L.normaliseWord(wordIn.value);
      if (w && !words.includes(w)) words.push(w);
      wordIn.value = '';
      drawChips();
    };
    wordIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addWord(); }
    });
    drawChips();

    const energy = select(ENERGY_OPTIONS, task.energy);
    const activity = select(ACTIVITY_OPTIONS, task.activityType);
    const hadDate = L.hasDeadlineDate(task);
    const date = h('input', { type: 'date', value: hadDate ? task.deadline : '' });
    const dateLabel = h('label', {}, 'Deadline date', date);
    const hasDeadline = h('input', { type: 'checkbox', checked: hadDate });
    const syncDate = () => { dateLabel.hidden = !hasDeadline.checked; date.required = hasDeadline.checked; };
    hasDeadline.addEventListener('change', syncDate);
    syncDate();

    return h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        addWord();
        let deadline = task.deadline;
        if (hasDeadline.checked && date.value) deadline = date.value;
        else if (!hasDeadline.checked && hadDate) deadline = 'none'; // removing a date records "none" (P3)
        close({
          text: text.value.trim(),
          emotionWords: words,
          energy: energy.value,
          activityType: activity.value,
          deadline,
        });
      },
    },
    h('h3', {}, 'Classify'),
    h('label', {}, 'Task', text),
    h('label', {}, 'Emotion words', h('div', { class: 'word-add' }, wordIn, h('button', { type: 'button', onclick: addWord }, 'Add')), chips),
    h('label', {}, 'Energy', energy),
    h('label', {}, 'Activity type', activity),
    h('label', { class: 'check' }, hasDeadline, 'Has a deadline'),
    dateLabel,
    h('div', { class: 'buttons' },
      h('button', { type: 'submit', class: 'primary' }, 'Save'),
      h('button', { type: 'button', onclick: () => close(undefined) }, 'Cancel')));
  });
}

function askRoot(word) {
  return modal((close) => [
    h('h3', {}, `“${word}”`),
    h('p', {}, 'Which feeling is it closest to?'),
    h('div', { class: 'choices' }, L.ROOTS.map((r) => h('button', { type: 'button', onclick: () => close(r) }, r))),
    h('div', { class: 'buttons' }, h('button', { type: 'button', onclick: () => close(undefined) }, 'Skip')),
  ]);
}

function askDate(title, intro, { allowNone = false } = {}) {
  return modal((close) => {
    const date = h('input', { type: 'date', required: true });
    return h('form', { onsubmit: (e) => { e.preventDefault(); close(date.value); } },
      h('h3', {}, title),
      intro && h('p', {}, intro),
      h('label', {}, 'Date', date),
      h('div', { class: 'buttons' },
        h('button', { type: 'submit', class: 'primary' }, 'Set date'),
        allowNone && h('button', { type: 'button', onclick: () => close('none') }, 'No deadline'),
        h('button', { type: 'button', onclick: () => close(undefined) }, 'Not now')));
  });
}

function info(title, message, extra = []) {
  return modal((close) => [h('h3', {}, title), h('p', {}, message), h('div', { class: 'buttons' }, ...extra.map((b) => b(close)), h('button', { type: 'button', onclick: () => close(undefined) }, 'OK'))]);
}

function confirmDialog(title, message, yes) {
  return modal((close) => [
    h('h3', {}, title),
    h('p', {}, message),
    h('div', { class: 'buttons' },
      h('button', { type: 'button', class: 'primary', onclick: () => close(true) }, yes),
      h('button', { type: 'button', onclick: () => close(false) }, 'Cancel')),
  ]);
}

// ---- Actions ---------------------------------------------------------------

async function setPicks(picks, extraOps = []) {
  S.day = { ...S.day, picks };
  await store.commit([put('days', S.day), ...extraOps]);
}

async function updateTask(task, patch, extraOps = []) {
  const next = { ...task, ...patch };
  S.tasks = S.tasks.map((t) => (t.id === task.id ? next : t));
  await store.commit([put('tasks', next), ...extraOps]);
  return next;
}

async function captureTask(text) {
  const task = L.newTask(uuid(), text, Date.now());
  S.tasks.push(task);
  S.captured = task.id;
  await store.commit([put('tasks', task)]);
  render();
}

async function saveEdits(task, patch) {
  const next = await updateTask(task, patch);
  // A task that becomes due claims an open slot; it never bumps a Pick.
  if (!L.isDue(task, S.today) && L.isDue(next, S.today)) {
    const picks = L.claimDue(S.day.picks, S.tasks, S.today, [next.id]);
    if (picks.length !== S.day.picks.length) await setPicks(picks);
  }
  render();
  for (const word of next.emotionWords.filter((w) => !S.map.has(w))) await mapWord(word);
}

async function mapWord(word) {
  const root = (await askRoot(word)) ?? 'unmapped';
  S.map.set(word, root);
  await store.commit([put('emotionMap', { word, root })]);
  render();
}

async function editTask(task) {
  const patch = await editDialog(task);
  if (patch) await saveEdits(task, patch);
}

async function pickTask(task) {
  const picks = L.addPick(S.day.picks, task.id);
  if (!picks) return;
  await setPicks(picks);
  render();
  // A Heavy task with no deadline answer yet: ask once whether there is a real one.
  if (task.deadline === 'unset' && L.isHeavy(task, S.map)) {
    const answer = await askDate('Is there a real deadline?', 'A date it must be done by. Skip if you are not sure.', { allowNone: true });
    if (answer) await saveEdits(taskById(task.id), { deadline: answer });
  }
}

async function putBack(task) {
  // No automatic refill: claiming happens only when a Day starts or a task becomes due.
  await setPicks(L.removePick(S.day.picks, task.id));
  render();
}

async function markDone(task) {
  const entry = L.historyEntry(uuid(), task, L.isHeavy(task, S.map), Date.now());
  S.history.push(entry);
  const inPicks = S.day.picks.some((p) => p.taskId === task.id);
  const picks = inPicks ? L.setPickCompleted(S.day.picks, task.id, true) : S.day.picks;
  S.day = { ...S.day, picks };
  await updateTask(task, { status: 'done' }, [put('history', entry), put('days', S.day)]);
  render();
}

async function undoCompletion(entry) {
  if (!L.canUndo(entry, new Date())) return;
  S.history = S.history.filter((e) => e.id !== entry.id);
  const task = taskById(entry.itemId);
  S.day = { ...S.day, picks: L.setPickCompleted(S.day.picks, entry.itemId, false) };
  const ops = [del('history', entry.id), put('days', S.day)];
  if (task) await updateTask(task, { status: 'open' }, ops);
  else await store.commit(ops);
  render();
}

async function letGo(task) {
  await updateTask(task, { status: 'archived' }, [put('days', { ...S.day, picks: L.removePick(S.day.picks, task.id) })]);
  S.day = { ...S.day, picks: L.removePick(S.day.picks, task.id) };
  if (S.captured === task.id) S.captured = null;
  render();
}

async function restoreTask(task) {
  await updateTask(task, { status: 'open' });
  render();
}

async function answerPassedDeadline(task, choice) {
  if (choice === 'keep') await updateTask(task, { passedDeadlineAskedFor: task.deadline });
  else if (choice === 'remove') await updateTask(task, { deadline: 'none', passedDeadlineAskedFor: task.deadline });
  else if (choice === 'let-go') return letGo(task);
  else if (choice === 'change') {
    const date = await askDate('New date', `It was due ${fmtDate(task.deadline)}.`);
    if (!date || date === 'none') return;
    await saveEdits(task, { deadline: date, passedDeadlineAskedFor: task.deadline });
    return;
  }
  render();
}

// ---- Backup ----------------------------------------------------------------

async function exportBackup() {
  const now = Date.now();
  S.settings = { ...S.settings, lastExport: now };
  await store.commit([put('settings', S.settings)]);
  const all = await store.exportAll();
  const { key, ...settings } = S.settings;
  const backup = L.buildBackup({ ...all, settings }, now);
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `twomuch-backup-${L.dayDate(now)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  render();
}

async function importBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    await info('Import failed', 'That file is not valid JSON. Nothing was changed.');
    return;
  }
  if (parsed?.data && Array.isArray(parsed.data.emotionMap)) {
    parsed.data.emotionMap = L.migrateEmotionMap(parsed.data.emotionMap).entries;
  }
  const check = L.validateBackup(parsed);
  if (!check.ok) {
    await info('Import failed', `${check.error} Nothing was changed.`);
    return;
  }
  const d = parsed.data;
  const ok = await confirmDialog(
    'Replace everything?',
    `This replaces all tasks and settings on this phone with the backup (${d.tasks.length} tasks). This cannot be undone.`,
    'Replace',
  );
  if (!ok) return;
  const settings = { ...L.DEFAULT_SETTINGS, firstUse: Date.now(), ...d.settings, key: 'main' };
  await store.replaceAll({ ...d, settings: [settings] });
  await loadAll();
  render();
  await info('Imported', 'Your backup has been restored.');
}

// ---- Rendering -------------------------------------------------------------

function render() {
  document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.view === S.view ? 'page' : 'false'));
  for (const v of ['today', 'history', 'archive', 'settings']) $(`view-${v}`).hidden = v !== S.view;
  $('emotion-list').replaceChildren(...[...S.map.keys()].sort().map((w) => h('option', { value: w })));
  renderBanner();
  ({ today: renderToday, history: renderHistory, archive: renderArchive, settings: renderSettings })[S.view]();
}

function renderBanner() {
  const due = L.shouldRemindBackup(S.settings, S.settings.firstUse, Date.now());
  $('banner').replaceChildren(
    ...(due ? [h('span', {}, 'It has been a while since your last backup.'), h('button', { type: 'button', class: 'small', onclick: exportBackup }, 'Export now')] : []),
  );
}

function taskRow(task, ctx, canPick) {
  const meta = [
    ...task.emotionWords,
    task.energy !== 'unset' && `${task.energy} energy`,
    task.activityType !== 'unset' && task.activityType,
    L.hasDeadlineDate(task) && `due ${fmtDate(task.deadline)}`,
  ].filter(Boolean).join(' · ');
  const btn = (label, fn, attrs = {}) => h('button', { type: 'button', class: 'small', onclick: fn, ...attrs }, label);

  let actions;
  if (ctx === 'done') {
    const entry = [...S.history].reverse().find((e) => e.itemId === task.id && e.kind === 'task');
    actions = entry && L.canUndo(entry, new Date()) ? [btn('Undo', () => undoCompletion(entry))] : [];
  } else {
    actions = [
      ctx === 'pick' ? btn('Put back', () => putBack(task)) : btn('Pick', () => pickTask(task), { disabled: !canPick }),
      btn('Done', () => markDone(task)),
      btn('Edit', () => editTask(task)),
      btn('Let go', () => letGo(task)),
    ];
  }

  const ask = L.needsDeadlineQuestion(task, S.today)
    ? h('div', { class: 'ask' },
        h('div', {}, `This was due ${fmtDate(task.deadline)}. What would you like to do with that date?`),
        h('div', { class: 'actions' },
          btn('Keep', () => answerPassedDeadline(task, 'keep')),
          btn('Change', () => answerPassedDeadline(task, 'change')),
          btn('Remove', () => answerPassedDeadline(task, 'remove')),
          btn('Let go', () => answerPassedDeadline(task, 'let-go'))))
    : null;

  return h('div', { class: `row ${ctx === 'done' ? 'done' : ''}` },
    h('div', { class: 'text' }, task.text),
    meta && h('div', { class: 'meta' }, meta),
    actions.length > 0 && h('div', { class: 'actions' }, actions),
    ask);
}

function renderToday() {
  const prompt = $('classify-prompt');
  const captured = S.captured && taskById(S.captured);
  if (captured && captured.status === 'open') {
    prompt.replaceChildren(
      h('span', {}, 'Classify this?'),
      h('button', { type: 'button', class: 'small', onclick: () => { S.captured = null; editTask(captured); render(); } }, 'Classify'),
      h('button', { type: 'button', class: 'small', onclick: () => { S.captured = null; render(); } }, 'Not now'),
    );
  } else {
    prompt.replaceChildren();
  }

  const open = S.tasks.filter((t) => t.status === 'open');
  const inPicks = new Set(S.day.picks.map((p) => p.taskId));
  const canPick = S.day.picks.length < L.SLOTS;
  const due = open.filter((t) => !inPicks.has(t.id) && L.isDue(t, S.today)).sort(L.dueOrder);
  const dump = open.filter((t) => !inPicks.has(t.id) && !L.isDue(t, S.today)).sort((a, b) => b.createdAt - a.createdAt);

  const slots = [];
  for (let i = 0; i < L.SLOTS; i++) {
    const pick = S.day.picks[i];
    const task = pick && taskById(pick.taskId);
    slots.push(task ? taskRow(task, pick.completed ? 'done' : 'pick', false) : h('div', { class: 'slot-empty' }, 'Open'));
  }

  $('today-body').replaceChildren(
    h('h2', {}, 'Picks'),
    ...slots,
    ...(due.length > 0 ? [h('h2', {}, 'Also due today'), ...due.map((t) => taskRow(t, 'due', canPick))] : []),
    h('h2', {}, 'Brain dump'),
    ...(dump.length > 0 ? dump.map((t) => taskRow(t, 'dump', canPick)) : [h('p', { class: 'muted' }, 'Nothing here yet.')]),
  );
}

function renderHistory() {
  const entries = [...S.history].filter((e) => e.kind === 'task').sort((a, b) => b.completedAt - a.completedAt);
  const out = [h('h2', {}, 'History')];
  if (entries.length === 0) out.push(h('p', { class: 'muted' }, 'Completed tasks will appear here.'));
  let lastDay = null;
  for (const e of entries) {
    const day = L.dayDate(e.completedAt);
    if (day !== lastDay) {
      out.push(h('h3', {}, fmtDate(day)));
      lastDay = day;
    }
    const time = new Date(e.completedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    out.push(h('div', { class: 'row' },
      h('div', { class: 'text' }, e.text),
      h('div', { class: 'meta' }, time),
      L.canUndo(e, new Date()) && h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small', onclick: () => undoCompletion(e) }, 'Undo'))));
  }
  $('view-history').replaceChildren(...out);
}

function renderArchive() {
  const archived = S.tasks.filter((t) => t.status === 'archived').sort((a, b) => b.createdAt - a.createdAt);
  const out = [h('h2', {}, 'Archive'), h('p', { class: 'muted small' }, 'Tasks you let go rest here. Restore any of them whenever you like.')];
  if (archived.length === 0) out.push(h('p', { class: 'muted' }, 'Nothing here.'));
  for (const t of archived) {
    out.push(h('div', { class: 'row' },
      h('div', { class: 'text' }, t.text),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small', onclick: () => restoreTask(t) }, 'Restore'))));
  }
  $('view-archive').replaceChildren(...out);
}

function renderSettings() {
  const rootOptions = [...L.ROOTS, 'unmapped'].map((r) => [r, r]);
  const words = new Set([...S.map.keys(), ...S.tasks.flatMap((t) => t.emotionWords)]);
  const wordRows = [...words].sort().map((word) => {
    const sel = select(rootOptions, S.map.get(word) ?? 'unmapped');
    sel.setAttribute('aria-label', `Root emotion for ${word}`);
    sel.addEventListener('change', async () => {
      S.map.set(word, sel.value);
      await store.commit([put('emotionMap', { word, root: sel.value })]);
    });
    return h('div', { class: 'settings-row' },
      h('span', { class: 'word' }, word),
      sel,
      S.map.has(word) && h('button', { type: 'button', class: 'small', 'aria-label': `Remove ${word}`, onclick: async () => {
        S.map.delete(word);
        await store.commit([del('emotionMap', word)]);
        render();
      } }, '×'));
  });

  const newWord = h('input', { type: 'text', placeholder: 'New emotion word', 'aria-label': 'New emotion word' });
  const newRoot = select(rootOptions, 'unmapped');
  const addForm = h('form', {
    class: 'inline-form',
    onsubmit: async (e) => {
      e.preventDefault();
      const word = L.normaliseWord(newWord.value);
      if (!word) return;
      S.map.set(word, newRoot.value);
      await store.commit([put('emotionMap', { word, root: newRoot.value })]);
      render();
    },
  }, newWord, newRoot, h('button', { type: 'submit' }, 'Add'));

  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (f) await importBackup(f);
  });
  const last = S.settings.lastExport ? new Date(S.settings.lastExport).toLocaleString() : 'never';

  $('view-settings').replaceChildren(
    h('h2', {}, 'Emotion words'),
    h('p', { class: 'muted small' }, 'Each word maps to a root feeling. Sad, angry and scared make a task Heavy; unmapped words do not.'),
    ...wordRows,
    addForm,
    h('h2', {}, 'Backup'),
    h('p', { class: 'muted small' }, `Your tasks live only in this browser. Last export: ${last}.`),
    h('div', { class: 'inline-form' },
      h('button', { type: 'button', class: 'primary', onclick: exportBackup }, 'Export'),
      h('button', { type: 'button', onclick: () => file.click() }, 'Import…'),
      file),
    h('p', { class: 'muted small' }, 'If your browser is set to clear site data on exit, it will erase your tasks. Export regularly.'),
  );
}

// ---- Start-up --------------------------------------------------------------

async function init() {
  await store.open();
  navigator.storage?.persist?.();
  await loadAll();

  document.querySelectorAll('nav button').forEach((b) =>
    b.addEventListener('click', () => { S.view = b.dataset.view; render(); window.scrollTo(0, 0); }),
  );
  const input = $('capture-text');
  $('capture').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    input.focus();
    await captureTask(text);
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkRollover(); });
  setInterval(checkRollover, 60000);
  render();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

init();
