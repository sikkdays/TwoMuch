import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

// Local-time constructor, so the tests do not depend on the machine's time zone.
const at = (y, mo, d, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const task = (id, over = {}) => ({ ...L.newTask(id, `task ${id}`, Number(id.replace(/\D/g, '')) || 1), ...over });

test('a Day runs 4 a.m. to 4 a.m.', () => {
  assert.equal(L.dayDate(at(2026, 3, 10, 3, 59)), '2026-03-09');
  assert.equal(L.dayDate(at(2026, 3, 10, 4, 0)), '2026-03-10');
  assert.equal(L.dayDate(at(2026, 3, 10, 0, 0)), '2026-03-09');
  assert.equal(L.dayDate(at(2026, 3, 10, 23, 59)), '2026-03-10');
});

test('the Day rolls back across month and year boundaries', () => {
  assert.equal(L.dayDate(at(2026, 1, 1, 2)), '2025-12-31');
  assert.equal(L.dayDate(at(2026, 3, 1, 1)), '2026-02-28');
});

test('heavy needs a sad, mad or scared root; unmapped words do not count', () => {
  const roots = new Map([['guilty', 'sad'], ['calm', 'peaceful'], ['meh', 'unmapped']]);
  assert.equal(L.isHeavy(task('1', { emotionWords: ['guilty'] }), roots), true);
  assert.equal(L.isHeavy(task('1', { emotionWords: ['calm', 'meh'] }), roots), false);
  assert.equal(L.isHeavy(task('1', { emotionWords: ['unknown'] }), roots), false);
  assert.equal(L.isHeavy(task('1'), roots), false);
});

test('angry is heavy; surprised and the retired roots are not', () => {
  const roots = new Map([['furious', 'angry'], ['wow', 'surprised'], ['old', 'mad']]);
  assert.equal(L.isHeavy(task('1', { emotionWords: ['furious'] }), roots), true);
  assert.equal(L.isHeavy(task('1', { emotionWords: ['wow'] }), roots), false);
  assert.equal(L.isHeavy(task('1', { emotionWords: ['old'] }), roots), false);
});

test('an emotion map saved under the old roots is migrated once', () => {
  const old = [
    { word: 'mad', root: 'mad' },
    { word: 'powerful', root: 'powerful' },
    { word: 'sad', root: 'sad' },
    { word: 'annoyed', root: 'mad' },
  ];
  const { entries, changed } = L.migrateEmotionMap(old);
  assert.equal(changed, true);
  const get = (w) => entries.find((e) => e.word === w)?.root;
  assert.equal(get('mad'), 'angry');
  assert.equal(get('annoyed'), 'angry');
  assert.equal(get('powerful'), 'unmapped');
  assert.equal(get('surprised'), 'surprised'); // new seed added
  assert.equal(get('anger'), 'angry');
  assert.deepEqual(L.migrateEmotionMap(entries), { entries, changed: false });
  assert.ok(entries.every((e) => [...L.ROOTS, 'unmapped'].includes(e.root)));
});

test('unclassified: a deadline of "none" does not classify (P3)', () => {
  assert.equal(L.isUnclassified(task('1')), true);
  assert.equal(L.isUnclassified(task('1', { deadline: 'none' })), true);
  assert.equal(L.isUnclassified(task('1', { deadline: '2026-05-01' })), false);
  assert.equal(L.isUnclassified(task('1', { energy: 'any' })), false);
  assert.equal(L.isUnclassified(task('1', { activityType: 'creative' })), false);
  assert.equal(L.isUnclassified(task('1', { emotionWords: ['joyful'] })), false);
});

test('due means open with a deadline of today or earlier', () => {
  assert.equal(L.isDue(task('1', { deadline: '2026-05-01' }), '2026-05-01'), true);
  assert.equal(L.isDue(task('1', { deadline: '2026-04-01' }), '2026-05-01'), true);
  assert.equal(L.isDue(task('1', { deadline: '2026-05-02' }), '2026-05-01'), false);
  assert.equal(L.isDue(task('1', { deadline: 'none' }), '2026-05-01'), false);
  assert.equal(L.isDue(task('1', { deadline: '2026-04-01', status: 'done' }), '2026-05-01'), false);
});

test('due tasks claim open slots, oldest deadline then oldest capture', () => {
  const tasks = [
    task('3', { deadline: '2026-05-01' }),
    task('2', { deadline: '2026-04-20' }),
    task('1', { deadline: '2026-04-20' }),
    task('4'),
  ];
  const picks = L.claimDue([], tasks, '2026-05-01');
  assert.deepEqual(picks.map((p) => p.taskId), ['1', '2']);
});

test('due tasks fill only the slots left open and never bump a Pick', () => {
  const tasks = [task('1', { deadline: '2026-05-01' }), task('2', { deadline: '2026-05-01' })];
  const one = L.claimDue([{ taskId: '9', completed: false }], tasks, '2026-05-01');
  assert.deepEqual(one.map((p) => p.taskId), ['9', '1']);
  const full = [{ taskId: '8', completed: false }, { taskId: '9', completed: true }];
  assert.deepEqual(L.claimDue(full, tasks, '2026-05-01'), full);
});

test('claiming for a single newly due task ignores other due tasks', () => {
  const tasks = [task('1', { deadline: '2026-04-01' }), task('2', { deadline: '2026-05-01' })];
  assert.deepEqual(L.claimDue([], tasks, '2026-05-01', ['2']).map((p) => p.taskId), ['2']);
});

test('picks: two slots, no duplicates, completed picks keep their slot', () => {
  let picks = L.addPick([], 'a');
  picks = L.addPick(picks, 'b');
  assert.equal(L.addPick(picks, 'c'), null);
  assert.equal(L.addPick([], 'a') && L.addPick(L.addPick([], 'a'), 'a'), null);
  picks = L.setPickCompleted(picks, 'a', true);
  assert.deepEqual(L.removePick(picks, 'a'), picks); // completed: stays
  assert.deepEqual(L.removePick(picks, 'b').map((p) => p.taskId), ['a']);
  assert.equal(L.addPick(L.removePick(picks, 'b'), 'c').length, 2);
});

test('closing a Day keeps only completed Picks and clears check-in answers', () => {
  const day = { date: '2026-05-01', picks: [{ taskId: 'a', completed: true }, { taskId: 'b', completed: false }], workDayOverride: true, checkin: { energy: 'low' } };
  const closed = L.closeDay(day);
  assert.deepEqual(closed.picks, [{ taskId: 'a', completed: true }]);
  assert.deepEqual(closed.checkin, {});
  assert.equal(closed.workDayOverride, null);
});

test('passed deadline is asked once per date', () => {
  const t = task('1', { deadline: '2026-04-30' });
  assert.equal(L.needsDeadlineQuestion(t, '2026-05-01'), true);
  assert.equal(L.needsDeadlineQuestion(t, '2026-04-30'), false); // still today
  assert.equal(L.needsDeadlineQuestion({ ...t, passedDeadlineAskedFor: '2026-04-30' }, '2026-05-01'), false);
  // A changed date is asked about again once it passes.
  assert.equal(L.needsDeadlineQuestion({ ...t, deadline: '2026-05-10', passedDeadlineAskedFor: '2026-04-30' }, '2026-05-11'), true);
});

test('undo is allowed only within the Day of completion', () => {
  const entry = { completedAt: at(2026, 5, 1, 22) };
  assert.equal(L.canUndo(entry, at(2026, 5, 2, 3, 59)), true);
  assert.equal(L.canUndo(entry, at(2026, 5, 2, 4, 0)), false);
});

test('backup reminder counts from first use until the first export', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = at(2026, 5, 20);
  assert.equal(L.shouldRemindBackup({ lastExport: null }, now - 13 * day, now), false);
  assert.equal(L.shouldRemindBackup({ lastExport: null }, now - 14 * day, now), true);
  assert.equal(L.shouldRemindBackup({ lastExport: now - 2 * day }, now - 40 * day, now), false);
  assert.equal(L.shouldRemindBackup({ lastExport: now - 15 * day }, now - 40 * day, now), true);
});

function sampleBackup() {
  const t = task('1', { deadline: 'none', emotionWords: ['guilty'] });
  return L.buildBackup(
    {
      tasks: [t, task('2', { status: 'done' })],
      days: [L.newDay('2026-05-01', [{ taskId: '2', completed: true }])],
      history: [L.historyEntry('h1', t, true, at(2026, 5, 1))],
      emotionMap: L.SEED_EMOTIONS,
      recharge: [],
      settings: { ...L.DEFAULT_SETTINGS, firstUse: 1 },
    },
    at(2026, 5, 1),
  );
}

test('an export survives a JSON round trip and validates', () => {
  const parsed = JSON.parse(JSON.stringify(sampleBackup()));
  assert.deepEqual(L.validateBackup(parsed), { ok: true });
  assert.deepEqual(parsed, sampleBackup());
});

test('invalid backups are rejected', () => {
  const bad = [
    null,
    [],
    { app: 'other', version: 1, data: {} },
    { ...sampleBackup(), version: 2 },
    { ...sampleBackup(), data: { ...sampleBackup().data, tasks: 'nope' } },
    { ...sampleBackup(), data: { ...sampleBackup().data, settings: null } },
  ];
  for (const b of bad) assert.equal(L.validateBackup(b).ok, false);

  const brokenTask = sampleBackup();
  brokenTask.data.tasks[0].status = 'weird';
  assert.equal(L.validateBackup(brokenTask).ok, false);

  const brokenDeadline = sampleBackup();
  brokenDeadline.data.tasks[0].deadline = 'tomorrow';
  assert.equal(L.validateBackup(brokenDeadline).ok, false);

  const dupe = sampleBackup();
  dupe.data.tasks[1].id = dupe.data.tasks[0].id;
  assert.equal(L.validateBackup(dupe).ok, false);

  const tooManyPicks = sampleBackup();
  tooManyPicks.data.days[0].picks = [1, 2, 3].map((n) => ({ taskId: `t${n}`, completed: false }));
  assert.equal(L.validateBackup(tooManyPicks).ok, false);
});
