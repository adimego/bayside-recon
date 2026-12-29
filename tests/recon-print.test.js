import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as core from '../src/recon-core.js';

const ui = readFileSync(new URL('../src/recon-ui.js', import.meta.url), 'utf8');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const secret = {
  parts_cost: 9876, labor_cost: 5432, notes: 'INTERNAL NOTE',
  completed_by_name: 'INTERNAL TECHNICIAN', additional_tasks: ['INTERNAL TASK'],
};
const rows = [
  { id: '1', description: 'Replace front brake pads $750', kind: 'required', status: 'approved', completed_at: null, ...secret },
  { id: '2', description: 'Full detail', kind: 'recommended', status: 'completed', completed_at: '2026-12-28T15:00:00Z', ...secret },
  { id: '3', description: 'Oil change', kind: 'required', status: 'completed', completed_at: '2026-12-27T15:00:00Z', ...secret },
  { id: '4', description: 'Pending windshield', kind: 'required', status: 'pending', ...secret },
  { id: '5', description: 'Declined wheels', kind: 'recommended', status: 'declined', ...secret },
  { id: '6', description: 'Wipers <script>alert(1)</script>', kind: 'recommended', status: 'approved', completed_at: '2026-12-01T00:00:00Z', ...secret },
  { id: '7', description: 'Unknown status line', kind: 'recommended', status: 'other' },
];

async function render(role = 'sales', data = rows, workError = null) {
  const elements = Object.fromEntries(['rc-sheet-page', 'rc-sheet-choice', 'rc-print'].map((id) => [id, {
    innerHTML: '', value: id === 'rc-sheet-choice' ? 'completed' : '',
    listeners: {},
    addEventListener(name, fn) { this.listeners[name] = fn; },
  }]));
  const calls = [];
  const app = { innerHTML: '' };
  const context = {
    ...core, esc,
    document: { body: { classList: { add() {}, remove() {} } }, getElementById: (id) => elements[id] },
    window: { print() { calls.push(['print']); } },
    selectedStoreId: () => 1,
    async getReconVehicle(stock) {
      return { data: { id: 'veh', stock, store_id: 1, year: 2022, make: 'Jeep', model: 'Wrangler' }, error: null };
    },
    async listSalesWork(id) { calls.push(['read', id]); return { data, error: workError }; },
    vlink: () => '#/recon/vehicle/U1',
    storeOf: () => null,
    currentRoles: () => [role],
  };
  vm.createContext(context);
  vm.runInContext(ui.slice(ui.indexOf('async function renderWorksheet(')), context);
  await context.renderWorksheet(app, 'U1', null);
  return {
    app, calls,
    page: () => elements['rc-sheet-page'].innerHTML,
    table: () => (elements['rc-sheet-page'].innerHTML.match(/<tbody>([\s\S]*?)<\/tbody>/) || [, ''])[1],
    choose(value) {
      elements['rc-sheet-choice'].value = value;
      elements['rc-sheet-choice'].listeners.change();
    },
    print() { elements['rc-print'].listeners.click(); },
  };
}

test('all approved work adds approved lines after completed lines and excludes everything else', () => {
  const before = structuredClone(rows);
  assert.deepEqual(core.sheetItems(rows, true).map((r) => r.id), ['3', '2', '1', '6']);
  assert.deepEqual(core.sheetItems(rows).map((r) => r.id), ['3', '2']);
  assert.deepEqual(rows, before);
  assert.deepEqual(core.sheetItems(null, true), []);
});

test('customer sheet defaults to completed work and switches to approved work for every role', async () => {
  for (const role of ['sales', 'shop', 'approver', 'store_admin', 'admin']) {
    const r = await render(role);
    assert.match(r.app.innerHTML, /<option value="completed">Completed work<\/option>/);
    assert.match(r.app.innerHTML, /<option value="approved">All approved work<\/option>/);
    const initial = r.page();
    assert.match(initial, /<h1>Work completed on this vehicle<\/h1>/);
    assert.match(r.table(), /Oil change/);
    assert.match(r.table(), /Dec 27, 2026/);
    assert.doesNotMatch(r.table(), /brake pads|Wipers/);

    r.choose('approved');
    assert.match(r.page(), /<h1>Approved work for this vehicle<\/h1>/);
    assert.match(r.table(), /Completed · Dec 27, 2026/);
    const lines = r.table().split('<tr>').slice(1);
    assert.equal(lines.length, 4);
    for (const name of ['brake pads', 'Wipers']) {
      const line = lines.find((l) => l.includes(name));
      assert.match(line, /Approved — not yet completed/);
      assert.doesNotMatch(line, /Completed ·/);
    }
    r.print();
    assert.deepEqual(r.calls, [['read', 'veh'], ['print']]);

    r.choose('completed');
    assert.equal(r.page(), initial);
  }
});

test('both customer printouts hide costs, internal notes, tasks, and unapproved lines', async () => {
  const r = await render();
  for (const mode of ['completed', 'approved']) {
    r.choose(mode);
    assert.doesNotMatch(r.page(), /9876|9,876|5432|5,432|\$750|INTERNAL|Pending windshield|Declined wheels|Unknown status line/);
    assert.doesNotMatch(r.page(), /<script>/);
  }
  assert.match(r.page(), /Replace front brake pads \[cost hidden\]/);
  assert.match(r.page(), /&lt;script&gt;/);
});

test('customer sheet shows an appropriate empty message for each choice', async () => {
  const r = await render('sales', []);
  assert.match(r.page(), /No work has been completed on this vehicle yet/);
  r.choose('approved');
  assert.match(r.page(), /No work has been approved or completed on this vehicle yet/);

  const onlyApproved = await render('sales', [{ description: 'Alignment', status: 'approved', kind: 'recommended' }]);
  assert.match(onlyApproved.page(), /No work has been completed/);
  onlyApproved.choose('approved');
  assert.match(onlyApproved.page(), /Alignment/);
  assert.match(onlyApproved.page(), /Approved — not yet completed/);

  const noDate = await render('sales', [{ description: 'Alignment', status: 'completed', completed_at: null }]);
  noDate.choose('approved');
  assert.match(noDate.table(), /<td>Completed<\/td>/);
});

test('customer sheet does not offer printing when the work cannot be loaded', async () => {
  const r = await render('sales', null, { message: 'Not allowed.' });
  assert.match(r.app.innerHTML, /Not allowed/);
  assert.doesNotMatch(r.app.innerHTML, /rc-print|rc-sheet-choice/);
});

test('both customer printouts use the existing cost-free read path', () => {
  const sheet = ui.slice(ui.indexOf('async function renderWorksheet('));
  assert.match(sheet, /listSalesWork\(v\.id\)/);
  assert.doesNotMatch(sheet, /listVehicleItems|listVehicleApprovals|listItemNotes|additionalTasks/);
  const data = readFileSync(new URL('../src/recon.js', import.meta.url), 'utf8');
  assert.match(data, /export async function listSalesWork\(vehicleId\) \{\s*return supabase\.rpc\('recon_vehicle_work'/);
});
