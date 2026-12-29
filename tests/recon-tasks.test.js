import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAGES } from '../src/recon-core.js';
import {
  TASK_MAX_LENGTH, taskPermissions, validateTask, openTaskBadge,
  loadOpenTaskCounts, createVehicleTasks,
} from '../src/recon-tasks.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const user = (...roles) => ({ approved: true, roles });
const vehicle = { id: 'v1', stage: 'New Arrival' };
const task = {
  id: 't1', description: 'Check spare key', created_by_name: 'Approver A',
  created_at: '2026-12-29T12:00:00Z',
};

function controller(who, tasks = [task], error = null) {
  return createVehicleTasks({
    client: { rpc: async () => ({ data: { tasks, events: [{
      action: 'removed', description: '<script>x<\/script>', actor_name: '<b>B</b>',
      created_at: '2026-12-29T12:00:00Z',
    }] }, error }) },
    getUser: () => who,
  });
}

test('task text is required, trimmed, single-line and limited', () => {
  assert.deepEqual(validateTask('  Check key  '), { ok: true, value: 'Check key' });
  for (const bad of ['', '   ', null, 'a\nb', 'a\tb', 'x'.repeat(TASK_MAX_LENGTH + 1)]) {
    assert.equal(validateTask(bad).ok, false);
  }
  assert.equal(validateTask('x'.repeat(TASK_MAX_LENGTH)).ok, true);
});

test('task permissions by role in every active stage', () => {
  for (const stage of STAGES) {
    const v = { ...vehicle, stage };
    for (const u of [user('approver'), user('manager'), { approved: true, admin: true }]) {
      assert.deepEqual(taskPermissions(v, u), { manage: true, complete: true });
    }
    assert.deepEqual(taskPermissions(v, user('shop')), { manage: false, complete: true });
    assert.deepEqual(taskPermissions(v, user('sales')), { manage: false, complete: false });
    assert.deepEqual(taskPermissions(v, { approved: false, admin: true }), { manage: false, complete: false });
  }
});

test('archived and Wholesale vehicles keep tasks visible but read-only', async () => {
  for (const v of [{ ...vehicle, archived_at: '2026-12-29' }, { ...vehicle, exit_outcome: 'wholesale' }]) {
    const c = controller({ approved: true, admin: true });
    await c.load(v);
    const html = c.html(v);
    assert.match(html, /Check spare key/);
    assert.doesNotMatch(html, /<button|<form/);
  }
});

test('each role sees only its task controls', async () => {
  const render = async (u, tasks) => {
    const c = controller(u, tasks);
    await c.load(vehicle);
    return c.html();
  };
  const appr = await render(user('approver'));
  for (const action of ['complete', 'edit', 'remove']) assert.match(appr, new RegExp('data-task-act="' + action + '"'));
  assert.match(appr, /data-task-form="add"/);

  const shop = await render(user('shop'));
  assert.match(shop, /data-task-act="complete"/);
  assert.doesNotMatch(shop, /data-task-act="(edit|remove)"|<form/);

  const sales = await render(user('sales'));
  assert.match(sales, /Check spare key/);
  assert.doesNotMatch(sales, /<button|<form/);

  const done = await render(user('shop'), [{
    ...task, completed_by_name: 'Shop B', completed_at: '2026-12-29T13:00:00Z',
  }]);
  assert.match(done, /Added by Approver A/);
  assert.match(done, /Completed by Shop B/);
  assert.match(done, /data-task-act="reopen"/);
  assert.match(done, /EST/);
});

test('task text and history are escaped', async () => {
  const c = controller(user('approver'), [{ ...task, description: '<img src=x onerror=alert(1)>' }]);
  await c.load(vehicle);
  const html = c.html();
  assert.doesNotMatch(html, /<img|<script>|<b>/);
  assert.match(html, /&lt;img/);
  assert.match(html, /&lt;script&gt;/);
});

test('a load failure is contained in the tasks section', async () => {
  const c = controller(user('approver'), [], { message: 'Unavailable' });
  await c.load(vehicle);
  assert.match(c.html(), /Unavailable/);
  assert.match(c.html(), /Try again/);
});

function countClient(rows, error = null) {
  return {
    rpc(name) {
      assert.equal(name, 'recon_open_task_counts');
      return {
        order() { return this; },
        async range(from, to) { return { data: error ? null : rows.slice(from, to + 1), error }; },
      };
    },
  };
}

test('board counts load all pages and show only open tasks', async (t) => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({ vehicle_id: 'v' + i, open_count: i + 1 }));
  const counts = await loadOpenTaskCounts(countClient(rows));
  assert.equal(counts.size, 1001);
  assert.equal(counts.get('v1000'), 1001);
  assert.equal(openTaskBadge(0), '');
  assert.equal(openTaskBadge(undefined), '');
  assert.match(openTaskBadge(1), />1 open task</);
  assert.match(openTaskBadge(3), />3 open tasks</);
  t.mock.method(console, 'error', () => {});
  assert.equal((await loadOpenTaskCounts(countClient([], { message: 'Unavailable' }))).size, 0);
});

test('tasks are separate on the vehicle page and tile and absent from the print sheet', () => {
  const ui = read('../src/recon-ui.js');
  const page = ui.slice(ui.indexOf('async function renderVehicle'), ui.indexOf('async function renderSavedItems'));
  const lines = page.split('\n');
  const at = lines.findIndex((line) => line.includes('additionalTasks.html(v)'));
  assert.equal(lines[at - 1].trim(), '$' + '{itemsCard}');
  assert.equal(lines[at + 1].trim(), '$' + '{quotesCard}');

  const tile = ui.split('\n').find((line) => line.includes('openTaskBadge('));
  assert.match(tile, /<div class="nums">.*openTaskBadge.*<\/div>/);
  assert.doesNotMatch(tile, /roLine|v\.stock/);
  assert.doesNotMatch(ui.slice(ui.indexOf('async function renderWorksheet')), /additionalTasks|recon-tasks|recon_vehicle_tasks/);
  assert.doesNotMatch(read('../src/recon.js'), /recon_vehicle_tasks|recon_change_vehicle_task/);
});

test('task migration is additive and leaves shared database functions unchanged', () => {
  const sql = read('../supabase/migrations/20261229174919_recon_vehicle_tasks.sql');
  assert.doesNotMatch(sql, /create\s+or\s+replace\s+function|drop\s+(table|function|policy)|alter\s+table\s+public\.recon_(vehicles|work_items|stage_events)/i);
  assert.match(sql, /alter table public\.recon_vehicle_tasks enable row level security/);
  assert.match(sql, /alter table public\.recon_vehicle_task_events enable row level security/);
});
