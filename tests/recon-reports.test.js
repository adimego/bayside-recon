import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { COMPLETION_BUCKETS, completionColumns, completionDistributionHtml } from '../src/recon-distribution.js';
import { spendVehicles, spendTotal, spendGroups, spendReportHtml, bindSpendReport } from '../src/recon-spend.js';

import { bindMetricsStartForm, easternInputValue } from '../src/recon-metrics-start.js';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const VA = { id: 1, code: 'cdjr-va', short_name: 'CDJR VA', name: 'Bayside CDJR VA' };
const FORD = { id: 2, code: 'ford', short_name: 'Ford', name: 'Bayside Ford' };
const KIA = { id: 3, code: 'kia', short_name: 'KIA', name: 'Bayside KIA' };
const dist = { days: 30, stores: [
  { ...VA, active: true, units: 3, buckets: [3, 0, 0, 0, 0, 0] },
  { ...FORD, active: true, units: 1, buckets: [0, 0, 0, 0, 0, 1] },
  { ...KIA, active: true, units: 0, buckets: [0, 0, 0, 0, 0, 0] },
] };

test('distribution shows six ranges, each accessible store, and a vehicle-weighted group', () => {
  const cols = completionColumns(dist, [VA, FORD, KIA]);
  assert.deepEqual(cols.map((c) => c.label), ['CDJR VA', 'Ford', 'KIA', 'Group']);
  assert.deepEqual(cols[3].buckets, [3, 0, 0, 0, 0, 1]);
  assert.equal(cols[3].units, 4);
  const html = completionDistributionHtml(dist, [VA, FORD, KIA], { selectedId: 1 });
  for (const label of COMPLETION_BUCKETS) assert.ok(html.includes(label));
  assert.match(html, /Completion-time distribution - recon time \(New Arrival to Frontline Ready\)/);
  assert.match(html, /<td class="dist-group" title="3 of 4 vehicles">75%<\/td>/);
  assert.match(html, /<td class="" title="0 of 0 vehicles">—<\/td>/);
  assert.match(html, /Completed vehicles/);
});

test('distribution never shows or counts stores outside the user access', () => {
  const single = completionDistributionHtml(dist, [FORD]);
  assert.ok(single.includes('>Ford<'));
  assert.ok(!single.includes('CDJR VA'));
  assert.ok(!single.includes('KIA'));
  assert.ok(!single.includes('>Group<'));
  const revoked = completionColumns({ stores: [dist.stores[1]] }, [VA, FORD]);
  assert.deepEqual(revoked.map((c) => c.label), ['Ford']);
  const escaped = completionDistributionHtml({ stores: [{ ...VA, units: 0, buckets: [] }] }, [{ ...VA, short_name: '<script>' }]);
  assert.ok(!escaped.includes('<script>'));
});

test('distribution handles no completions and load errors', () => {
  const html = completionDistributionHtml({ stores: [dist.stores[2]] }, [KIA]);
  assert.match(html, /No completed vehicles in this period/);
  assert.ok(!/NaN|Infinity/.test(html));
  assert.match(html, /Completed vehicles<\/th><td class="">0<\/td>/);
  assert.match(completionDistributionHtml({ stores: [] }, []), /No completed vehicles/);
  assert.match(completionDistributionHtml(null, [VA]), /Could not load/);
});

const spend = { days: 30, vehicles: [
  { id: 'a', store_id: 1, store_code: 'cdjr-va', stock: 'A', vin: 'VINA', year: 2020, odometer: 10, approved_cost: 100.10 },
  { id: 'b', store_id: 1, store_code: 'cdjr-va', stock: 'B', vin: 'VINB', year: 2020, odometer: 14999, approved_cost: 200.20 },
  { id: 'c', store_id: 1, store_code: 'cdjr-va', stock: 'C', vin: 'VINC', year: 2022, odometer: 15000, approved_cost: 0 },
  { id: 'd', store_id: 1, store_code: 'cdjr-va', stock: 'D', vin: null, year: null, odometer: null, approved_cost: 400 },
  { id: 'e', store_id: 2, store_code: 'ford', stock: 'E', vin: 'VINE', year: 2020, odometer: 30000, approved_cost: 9999 },
] };

test('spend averages each vehicle once and groups by model year and 15,000-mile ranges', () => {
  const vehicles = spendVehicles(spend, [VA]);
  assert.equal(vehicles.length, 4);
  assert.deepEqual(spendTotal(vehicles), { units: 4, total: 700.3, average: 175.075 });
  assert.deepEqual(spendGroups(vehicles, 'year').map((g) => [g.label, g.units, g.average]), [
    ['2022', 1, 0], ['2020', 2, 150.15], ['Unknown', 1, 400],
  ]);
  assert.deepEqual(spendGroups(vehicles, 'odometer').map((g) => [g.label, g.units]), [
    ['0–14,999 mi', 2], ['15,000–29,999 mi', 1], ['Unknown', 1],
  ]);
  const more = spendGroups([
    { odometer: 0 }, { odometer: 30000 }, { odometer: 165860 }, { odometer: -1 }, { odometer: '' },
  ].map((v) => ({ ...v, approved_cost: 1 })), 'odometer');
  assert.deepEqual(more.map((g) => [g.label, g.units]), [
    ['0–14,999 mi', 1], ['30,000–44,999 mi', 1], ['165,000–179,999 mi', 1], ['Unknown', 2],
  ]);
});

test('spend uses current feed mileage from the same store and retains saved mileage', () => {
  const feeds = {
    'cdjr-va': [
      { condition: 'Used', stock: 'CHANGED', vin: 'VINA', odometer: 30000 },
      { condition: 'Used', stock: 'B', vin: 'OTHER', odometer: 90000 },
      { condition: 'Used', stock: 'C', vin: 'VINC', odometer: null },
    ],
  };
  const vehicles = spendVehicles(spend, [VA], feeds);
  assert.deepEqual(vehicles.map((v) => v.odometer), [30000, 14999, 15000, null]);
});

test('spend report renders selector, responds to changes, and handles empty data', () => {
  const html = spendReportHtml(spend, [VA], { selectedId: 1 });
  assert.match(html, /\$175\.08/);
  assert.match(html, /4 vehicles/);
  assert.match(html, /Model year/);
  assert.match(html, /Odometer \(15,000-mile ranges\)/);
  assert.ok(!html.includes('9,999'));
  let listener;
  const select = { value: 'year', addEventListener: (_, fn) => { listener = fn; } };
  const target = { innerHTML: '' };
  const root = { querySelector: (q) => q === '#rc-spend-by' ? select : target };
  bindSpendReport(root, spend, [VA], {});
  select.value = 'odometer';
  listener();
  assert.match(target.innerHTML, /15,000–29,999 mi/);
  const empty = spendReportHtml({ days: 30, vehicles: [] }, [VA], { selectedId: 1 });
  assert.match(empty, /0 vehicles/);
  assert.match(empty, /No completed vehicles with a decided shop bill/);
  assert.ok(!/NaN|Infinity/.test(empty));
  assert.match(spendReportHtml(null, [VA]), /Could not load/);
});

function extract(source, startText, endText) {
  const a = source.indexOf(startText);
  const b = source.indexOf(endText, a + startText.length);
  assert.ok(a >= 0 && b > a, startText + ' missing');
  return source.slice(a, b);
}

async function renderReports({ allowed = true, failSpend = false } = {}) {
  const ui = read('src/recon-ui.js');
  const calls = [];
  const app = { innerHTML: '', querySelector: () => null };
  const context = {
    canApprove: () => allowed,
    isStoreAdmin: () => false,
    canOpenAdmin: () => false,
    selectedStoreId: () => 2,
    ctx: { stores: [FORD] },
    getReconMetrics: async (...args) => {
      calls.push(['metrics', ...args]);
      return { data: { overall: { avg_seconds: 86400, units: 1 }, stages: [], wholesale: { avg_seconds: 0, units: 0 } } };
    },
    getReconCompletionDistribution: async (...args) => { calls.push(['distribution', ...args]); return { data: dist }; },
    getReconSpendReport: async (...args) => {
      calls.push(['spend', ...args]);
      if (failSpend) throw new Error('failed');
      return { data: { days: 30, vehicles: [spend.vehicles[4]] } };
    },
    storePhotoMaps: {},
    stageBarWidths: () => [],
    formatDays: () => '1 day',
    metricsAveragesLabel: () => 'Last 30 days',
    currentProfile: () => ({ full_name: 'Tester' }),
    roleLine: () => '',
    isAdmin: () => true,
    esc: (s) => String(s ?? ''),
    completionDistributionHtml,
    spendReportHtml,
    bindSpendReport,
    bindMetricsStartForm,
    easternInputValue,
    stl: (s) => s,
  };
  vm.createContext(context);
  vm.runInContext(extract(ui, 'async function renderMetrics(', 'async function renderWorksheet('), context);
  await context.renderMetrics(app);
  return { html: app.innerHTML, calls };
}

test('Reports preserves all previous metrics and loads spend for the selected store', async () => {
  const { html, calls } = await renderReports();
  for (const text of ['<h1>Reports</h1>', 'Overall recon time', 'Time in each stage', 'Wholesale exits',
    'rc-metrics-start', 'rc-completion-distribution', 'rc-spend-report']) assert.ok(html.includes(text), text);
  assert.ok(!html.includes('Shop time'));
  assert.deepEqual(calls.find((c) => c[0] === 'metrics'), ['metrics', 30, 2]);
  assert.deepEqual(calls.find((c) => c[0] === 'spend'), ['spend', 30, 2]);
  const failed = await renderReports({ failSpend: true });
  assert.match(failed.html, /Could not load the average spend report/);
  assert.match(failed.html, /Overall recon time/);
});

test('Users without approval access cannot load or see reports', async () => {
  const { html, calls } = await renderReports({ allowed: false });
  assert.deepEqual(calls, []);
  assert.match(html, /Reports are for Approvers and Admins/);
  assert.ok(!html.includes('rc-spend-report'));
});

function navigation(initial, { signedIn = true, approver = true } = {}) {
  const tabs = Object.fromEntries(['home', 'recon', 'reports', 'staff', 'admin'].map((name) => {
    const attrs = {};
    return [name, { hidden: name === 'reports' || name === 'admin', attrs,
      setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } }];
  }));
  const seen = [];
  const location = { hash: initial };
  const context = {
    location,
    history: { replaceState: (_, __, hash) => { location.hash = hash; } },
    document: { querySelector: (q) => {
      const m = q.match(/data-tab="([^"]+)"/);
      if (!m) return null;
      const tab = tabs[m[1]];
      tab.name = m[1];
      return tab;
    }, querySelectorAll: () => Object.entries(tabs).map(([name, tab]) => {
      Object.defineProperty(tab, 'dataset', { value: { tab: name }, configurable: true });
      return tab;
    }) },
    isSignedIn: () => signedIn,
    canApprove: () => signedIn && approver,
    isStoreAdmin: () => false,
    canOpenAdmin: () => false,
    canViewRecon: () => signedIn,
    isAdmin: () => false,
    app: {},
    inventory: [],
    loadInventory: async () => [],
    renderRecon: (_, parts) => { seen.push(parts.join('/')); },
    renderStaff: () => {},
    renderAdmin: () => {},
    renderHome: () => { seen.push('home'); },
  };
  vm.createContext(context);
  vm.runInContext(extract(read('src/staff-ui.js'), 'export function updateStaffNav()', 'export async function renderStaff')
    .replace('export function', 'function'), context);
  const app = read('src/app.js');
  vm.runInContext(extract(app, 'function setTab(', 'function renderHome()')
    + '\n' + extract(app, 'function route() {', "let lastPath = null;")
    + "\nlet lastPath = null;\nconst routeKey = (h) => h;\n", context);
  context.route();
  return { location, tabs, seen };
}

test('Top Reports tab is visible only to signed-in approvers and admins', () => {
  assert.match(read('index.html'), /<a href="#\/reports" data-tab="reports" hidden>Reports<\/a>/);
  assert.equal(navigation('#/reports').tabs.reports.hidden, false);
  assert.equal(navigation('#/reports', { approver: false }).tabs.reports.hidden, true);
  assert.equal(navigation('#/reports', { signedIn: false }).tabs.reports.hidden, true);
  assert.equal(navigation('#/reports').tabs.reports.attrs['aria-current'], 'page');
  const board = extract(read('src/recon-ui.js'), 'async function renderBoard(', 'async function renderArchive(');
  assert.ok(!board.includes('Shop time'));
  assert.ok(!board.includes('#/recon/metrics'));
});

test('Old shop time routes redirect to Reports and preserve query parameters', async () => {
  for (const old of ['#/recon/metrics', '#/recon/shop-time', '#/metrics', '#/shop-time', '#/recon/reports']) {
    const n = navigation(old + '?store=ford');
    await Promise.resolve();
    assert.equal(n.location.hash, '#/reports?store=ford');
    assert.deepEqual(n.seen, ['recon/reports']);
    assert.equal(n.tabs.reports.attrs['aria-current'], 'page');
  }
  const board = navigation('#/recon');
  await Promise.resolve();
  assert.deepEqual(board.seen, ['recon']);
});
