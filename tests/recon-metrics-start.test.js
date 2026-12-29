import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { bindMetricsStartForm, easternInputValue, parseEasternStart } from '../src/recon-metrics-start.js';

test('metrics start is interpreted as Eastern time in any browser time zone', () => {
  const moduleUrl = new URL('../src/recon-metrics-start.js', import.meta.url).href;
  for (const TZ of ['America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'UTC']) {
    const script = 'import { parseEasternStart, easternInputValue } from ' + JSON.stringify(moduleUrl) + ';'
      + 'console.log(JSON.stringify([parseEasternStart("2026-12-08T00:00"), parseEasternStart("2026-07-01T09:30:15"), easternInputValue("2026-12-08T05:00:00Z")]));';
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ }, encoding: 'utf8' });
    assert.deepEqual(JSON.parse(out), ['2026-12-08T05:00:00.000Z', '2026-07-01T13:30:15.000Z', '2026-12-08T00:00'], TZ);
  }
});

test('metrics start rejects missing, invalid, skipped, and repeated times', () => {
  for (const value of ['', 'bad', '2026-02-30T10:00', '2026-13-01T10:00', '2026-12-08T24:00',
    '2026-12-08T10:60', '2026-03-08T02:30', '2026-11-01T01:30']) {
    assert.throws(() => parseEasternStart(value), Error, value);
  }
  assert.equal(parseEasternStart('2024-02-29T12:00'), '2024-02-29T17:00:00.000Z');
  assert.equal(easternInputValue(null), '');
  assert.equal(easternInputValue('2026-12-08T05:00:10Z'), '2026-12-08T00:00:10');
});

// Run the actual Reports renderer against a small fake DOM. All saves are mocked.
async function setup({ admin = true, save } = {}) {
  const ui = readFileSync(new URL('../src/recon-ui.js', import.meta.url), 'utf8');
  const calls = [];
  let current = '2026-12-08T05:00:00Z';
  let form = null;
  let failRefresh = false;
  const notes = [];

  const app = {
    isConnected: true,
    querySelector(selector) {
      if (!form) return null;
      if (selector === '#rc-metrics-start') return form;
      if (selector === '#rc-metrics-start [role="status"]') return form.msg;
      return null;
    },
    prepend(note) { notes.push(note); },
    set innerHTML(html) {
      this.html = html;
      form = null;
      if (html.includes('id="rc-metrics-start"')) {
        const input = { value: (html.match(/name="start"[^>]*value="([^"]*)"/) || [])[1] || '', validity: { valid: true }, disabled: false };
        const button = { textContent: 'Reset metrics start', disabled: false };
        const msg = { textContent: '', className: '' };
        let listener = null;
        form = {
          input, button, msg,
          querySelector(selector) {
            if (selector === 'input[name="start"]') return input;
            if (selector === 'button[type="submit"]') return button;
            if (selector === '[role="status"]') return msg;
            return null;
          },
          addEventListener(name, fn) { if (name === 'submit') listener = fn; },
          async submit() {
            const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
            if (listener) await listener(event);
            return event;
          },
        };
      }
    },
    get innerHTML() { return this.html; },
  };

  const context = {
    canApprove: () => true,
    isStoreAdmin: () => false,
    isAdmin: () => admin,
    selectedStoreId: () => 2,
    ctx: { stores: [] },
    getReconMetrics: async (...args) => {
      calls.push(['metrics', ...args]);
      if (failRefresh) throw new Error('Network down');
      return { data: { metrics_start: current, overall: { units: 0 }, stages: [], wholesale: { units: 0 } } };
    },
    getReconCompletionDistribution: async () => { calls.push(['distribution']); return { data: {} }; },
    getReconSpendReport: async () => { calls.push(['spend']); return { data: {} }; },
    getMetricsStart: async () => { calls.push(['getStart']); return { data: current }; },
    setMetricsStart: async (start) => {
      calls.push(['save', start]);
      const result = save ? await save(start) : { data: start, error: null };
      if (!result?.error) current = start;
      return result;
    },
    storePhotoMaps: {},
    stageBarWidths: () => [],
    formatDays: () => '—',
    metricsAveragesLabel: (start) => 'Averages since ' + start,
    currentProfile: () => ({ full_name: 'Tester' }),
    roleLine: () => '',
    esc: (s) => String(s ?? ''),
    completionDistributionHtml: () => '<div>distribution</div>',
    spendReportHtml: () => '<div>spend</div>',
    bindSpendReport() {},
    bindMetricsStartForm,
    easternInputValue,
    stl: (s) => s,
    document: { createElement: () => ({ setAttribute() {} }) },
  };
  vm.createContext(context);
  const a = ui.indexOf('let metricsStartCache = null;');
  const b = ui.indexOf('function notesFor(', a);
  vm.runInContext(ui.slice(a, b), context);
  vm.runInContext(ui.slice(ui.indexOf('async function renderMetrics('), ui.indexOf('async function renderWorksheet(')), context);
  await context.renderMetrics(app);
  await context.metricsStart();
  return {
    app, calls, notes,
    form: () => form,
    setAdmin: (value) => { admin = value; },
    setFailRefresh: () => { failRefresh = true; },
    readCache: () => context.metricsStart(),
  };
}

test('admin saves metrics start, clears the cache, and refreshes every report', async () => {
  const t = await setup();
  assert.equal(t.form().input.value, '2026-12-08T00:00');
  t.form().input.value = '2026-12-10T08:15';
  t.calls.length = 0;
  const event = await t.form().submit();
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(t.calls.map((c) => c[0]).sort(), ['distribution', 'metrics', 'save', 'spend']);
  assert.deepEqual(t.calls.find((c) => c[0] === 'save'), ['save', '2026-12-10T13:15:00.000Z']);
  assert.deepEqual(t.calls.find((c) => c[0] === 'metrics'), ['metrics', 30, 2]);
  assert.equal(t.form().input.value, '2026-12-10T08:15');
  assert.match(t.form().msg.textContent, /Metrics start saved: Dec 10, 2026.*EST/);
  assert.equal(await t.readCache(), '2026-12-10T13:15:00.000Z');
  assert.equal(t.calls.filter((c) => c[0] === 'getStart').length, 1);
});

test('invalid input and save errors are shown and can be retried', async () => {
  let mode = 'error';
  const t = await setup({ save: async () => {
    if (mode === 'error') return { error: { message: 'Only an admin can change the metrics start.' } };
    if (mode === 'throw') throw new Error('Network error');
    return { error: null };
  } });
  const f = t.form();
  f.input.value = '';
  await f.submit();
  assert.match(f.msg.textContent, /Choose a start/);
  assert.equal(t.calls.filter((c) => c[0] === 'save').length, 0);

  f.input.value = '2026-12-11T10:00';
  f.msg.textContent = '';
  await f.submit();
  assert.match(f.msg.textContent, /Only an admin/);
  assert.match(f.msg.className, /err/);
  assert.equal(f.button.disabled, false);
  mode = 'throw';
  await f.submit();
  assert.equal(f.msg.textContent, 'Network error');
  assert.equal(await t.readCache(), '2026-12-08T05:00:00Z');
  mode = 'ok';
  await f.submit();
  assert.match(t.form().msg.textContent, /Metrics start saved/);
});

test('metrics start prevents double submits and remains admin-only', async () => {
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  const t = await setup({ save: () => pending });
  const f = t.form();
  const first = f.submit();
  assert.equal(f.button.disabled, true);
  assert.equal(f.input.disabled, true);
  await f.submit();
  assert.equal(t.calls.filter((c) => c[0] === 'save').length, 1);
  finish({ error: null });
  await first;

  const other = await setup({ admin: false });
  assert.equal(other.form(), null);
  const revoked = await setup();
  revoked.setAdmin(false);
  await revoked.form().submit();
  assert.equal(revoked.calls.filter((c) => c[0] === 'save').length, 0);
  assert.match(revoked.form().msg.textContent, /Only an admin/);
});

test('a refresh failure reports that the metrics start was saved', async () => {
  const t = await setup();
  t.setFailRefresh();
  await t.form().submit();
  assert.match(t.notes[0].textContent, /Metrics start saved.*could not be refreshed/);
});
