import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAGES, boardVehicles, stageCounts, overrideTargets } from '../src/recon-core.js';
import {
  OPEN_TASKS_VIEW, openTaskVehicles, openTaskListHtml, createOpenTaskDetails, loadOpenTaskCounts,
} from '../src/recon-tasks.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const v = (id, extra = {}) => ({
  id, stock: 'S' + id, year: 2022, make: 'Ford', model: 'Edge',
  stage: 'New Arrival', stage_entered_at: '2026-12-0' + id, store_id: 1, ...extra,
});

test('Open Tasks lists active vehicles with open tasks across stages without changing them', () => {
  const vehicles = [
    v(1),
    v(2, { stage: 'Frontline Ready' }),
    v(3, { stage: 'CDJR Shop' }),
    v(4, { archived_at: '2026-12-20' }),
    v(5, { exit_outcome: 'wholesale' }),
  ];
  const counts = new Map([[1, 2], [2, 1], [4, 1], [5, 1]]);
  const before = structuredClone(vehicles);
  assert.deepEqual(openTaskVehicles(vehicles, counts).map((x) => x.id), [1, 2]);
  assert.deepEqual(vehicles, before);
  assert.deepEqual(boardVehicles(vehicles, { stage: 'Frontline Ready' }).map((x) => x.id), [2]);
  assert.equal(Object.values(stageCounts(vehicles)).reduce((a, b) => a + b, 0), vehicles.length);
});

test('Open Tasks search uses the existing vehicle search', () => {
  const vehicles = [v(1, { ro_number: '00123' }), v(2, { make: 'Kia', model: 'Soul' }), v(3, { ro_number: '00999' })];
  const counts = new Map([[1, 1], [2, 1]]);
  assert.deepEqual(openTaskVehicles(vehicles, counts, '00123').map((x) => x.id), [1]);
  assert.deepEqual(openTaskVehicles(vehicles, counts, 'kia').map((x) => x.id), [2]);
  assert.deepEqual(openTaskVehicles(vehicles, counts, '00999'), []);
  assert.equal(openTaskVehicles(vehicles, counts, '   ').length, 2);
});

test('Open Tasks is not a stage, admin move target, or metrics category', () => {
  assert.deepEqual(STAGES, ['New Arrival', 'CDJR Shop', 'Pending Approval', 'CDJR Shop Approved', 'Frontline Ready']);
  assert.equal(STAGES.includes(OPEN_TASKS_VIEW), false);
  assert.equal(overrideTargets({ stage: 'New Arrival', isWholesale: false }).some((x) => x.value === OPEN_TASKS_VIEW || x.value === 'Open Tasks'), false);
  for (const f of ['recon-core.js', 'recon.js', 'recon-distribution.js', 'recon-spend.js', 'recon-metrics-start.js']) {
    assert.doesNotMatch(read('../src/' + f), /OPEN_TASKS_VIEW|__open_tasks__/);
  }
  const ui = read('../src/recon-ui.js');
  const board = ui.slice(ui.indexOf('async function renderBoard'), ui.indexOf('function itemFields'));
  assert.match(board, /STAGES\.map[\s\S]*?\.join\(''\) \+ [\s\S]*?<span class="sn">Open Tasks<\/span>/);
  assert.match(board, /<span class="sc">.*taskVehicles\.length/);
  assert.match(board, /!STAGES\.includes\(stage\) && stage !== OPEN_TASKS_VIEW/);
  assert.match(board, /const vehicles = \(data \|\| \[\]\)\.filter\(\(v\) => inStore\(v, storeId\)\)/);
  assert.match(board, /openTaskVehicles\(vehicles, openTasks, text\)/);
  assert.match(board, /searching && !taskView/);
  assert.match(board, /No open tasks\. All vehicles here are caught up\./);
});

test('tile task text is escaped and limited to three tasks', () => {
  const html = openTaskListHtml(['<b>one</b>', 'two', 'three', 'four', 'five']);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /&lt;b&gt;one&lt;\/b&gt;/);
  assert.doesNotMatch(html, /four/);
  assert.match(html, /\+2 more tasks/);
});

test('tile details load once per vehicle and leave out completed tasks', async () => {
  let calls = 0;
  const result = new Promise((resolve) => {
    const d = createOpenTaskDetails({
      async rpc(name, args) {
        calls += 1;
        assert.equal(name, 'recon_list_vehicle_tasks');
        assert.equal(args.p_vehicle, 1);
        return { data: { tasks: [
          { description: 'Open one', completed_at: null },
          { description: 'Finished', completed_at: '2026-12-29' },
        ] } };
      },
    }, (id, list) => resolve({ id, list }));
    assert.match(d.html(1), /Loading open tasks/);
    d.html(1);
  });
  assert.deepEqual(await result, { id: 1, list: ['Open one'] });
  assert.equal(calls, 1);
});

test('a failed count request is distinguishable from an empty list', async (t) => {
  t.mock.method(console, 'error', () => {});
  const client = {
    rpc() {
      return { order() { return this; }, async range() { return { data: null, error: { message: 'Unavailable' } }; } };
    },
  };
  const counts = await loadOpenTaskCounts(client);
  assert.equal(counts.size, 0);
  assert.equal(counts.error.message, 'Unavailable');
});
