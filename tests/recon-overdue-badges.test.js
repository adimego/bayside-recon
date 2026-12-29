import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAGES, inStore, overdueStageBadge, timeInStage } from '../src/recon-core.js';
import { OPEN_TASKS_VIEW } from '../src/recon-tasks.js';

const MIN = 60000;
const DAY = 24 * 60 * MIN;
const now = Date.parse('2026-12-29T19:00:00Z');
const at = (ms) => new Date(now - ms).toISOString();
const v = (ms, extra = {}) => ({ stage: 'New Arrival', stage_entered_at: at(ms), store_id: 1, ...extra });
const count = (html) => (html ? Number(html.match(/>(\d+)<\/span>$/)[1]) : 0);

test('overdue badge counts only vehicles displayed as longer than five days', () => {
  const cases = [
    [-MIN, '0m', 0],
    [0, '0m', 0],
    [4 * DAY + 23 * 60 * MIN, '4d 23h', 0],
    [5 * DAY - 1, '4d 23h 59m', 0],
    [5 * DAY, '5d', 0],
    [5 * DAY + MIN - 1, '5d', 0],
    [5 * DAY + MIN, '5d 1m', 1],
    [5 * DAY + 60 * MIN, '5d 1h', 1],
    [12 * DAY, '12d', 1],
  ];
  for (const [ms, shown, expected] of cases) {
    assert.equal(timeInStage(v(ms), now), shown);
    assert.equal(count(overdueStageBadge([v(ms)], 'New Arrival', now)), expected, shown);
  }
  assert.equal(count(overdueStageBadge(cases.map(([ms]) => v(ms)), 'New Arrival', now)), 3);
});

test('overdue badge respects the metrics start used by the tiles', () => {
  const old = v(20 * DAY);
  assert.equal(count(overdueStageBadge([old], 'New Arrival', now)), 1);
  assert.equal(overdueStageBadge([old], 'New Arrival', now, at(3 * DAY)), '');
  assert.equal(count(overdueStageBadge([old], 'New Arrival', now, at(6 * DAY))), 1);
  assert.equal(count(overdueStageBadge([v(1 * DAY)], 'New Arrival', now, at(30 * DAY))), 0);
});

test('overdue badge is hidden for zero, missing dates, and excluded tabs', () => {
  assert.equal(overdueStageBadge([], 'New Arrival', now), '');
  assert.equal(overdueStageBadge(null, 'New Arrival', now), '');
  assert.equal(overdueStageBadge([
    { stage: 'New Arrival' },
    { stage: 'New Arrival', stage_entered_at: 'invalid' },
    { stage: 'New Arrival', stage_entered_at: null },
  ], 'New Arrival', now), '');
  for (const stage of ['New Arrival', 'CDJR Shop', 'Pending Approval', 'CDJR Shop Approved']) {
    assert.equal(count(overdueStageBadge([v(8 * DAY, { stage })], stage, now)), 1);
  }
  for (const stage of ['Frontline Ready', OPEN_TASKS_VIEW, 'Open Tasks', 'Wholesale']) {
    assert.equal(overdueStageBadge([v(8 * DAY, { stage })], stage, now), '');
  }
});

test('overdue badge counts only its own stage and the selected store vehicles', () => {
  const vehicles = [
    v(8 * DAY, { store_id: 1 }),
    v(9 * DAY, { store_id: 2 }),
    v(10 * DAY, { store_id: 2 }),
    v(2 * DAY, { store_id: 1 }),
    v(11 * DAY, { store_id: 1, stage: 'CDJR Shop' }),
  ];
  for (const [store, expected] of [[1, 1], [2, 2], [3, 0], [null, 3]]) {
    const selected = vehicles.filter((x) => inStore(x, store));
    assert.equal(count(overdueStageBadge(selected, 'New Arrival', now)), expected);
  }
  assert.equal(count(overdueStageBadge(vehicles, 'CDJR Shop', now)), 1);
});

test('overdue badge has a tooltip and an accessible label', () => {
  const many = overdueStageBadge([v(6 * DAY), v(7 * DAY), v(8 * DAY)], 'New Arrival', now);
  assert.match(many, /title="3 vehicles in this stage over 5 days"/);
  assert.match(many, /role="img" .* aria-label="3 vehicles in this stage over 5 days"/);
  const one = overdueStageBadge([v(6 * DAY)], 'New Arrival', now);
  assert.match(one, /title="1 vehicle in this stage over 5 days"/);
  assert.match(one, /aria-label="1 vehicle in this stage over 5 days"/);
});

test('board badges use the same vehicles and clock as the stage counts and tiles', () => {
  const ui = readFileSync(new URL('../src/recon-ui.js', import.meta.url), 'utf8');
  const board = ui.slice(ui.indexOf('async function renderBoard'), ui.indexOf('function itemFields'));
  assert.match(board, /const vehicles = \(data \|\| \[\]\)\.filter\(\(v\) => inStore\(v, storeId\)\)/);
  const stages = board.slice(board.indexOf('stagesEl.innerHTML = STAGES.map'), board.indexOf('const rows = taskView'));
  const [stageTabs, openTasks] = stages.split(".join('') +");
  assert.match(stageTabs, /overdueStageBadge\(vehicles, s, now, startAt\)/);
  assert.doesNotMatch(openTasks, /overdueStageBadge/);
  assert.ok(board.indexOf('const now = Date.now()') < board.indexOf('stagesEl.innerHTML'));
  assert.match(board, /timeInStage\(v, now, startAt\)/);
  assert.equal(STAGES.at(-1), 'Frontline Ready');
});
