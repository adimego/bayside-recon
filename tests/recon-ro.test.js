import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAGES, RO_MAX_LENGTH, validateRoNumber, canEditRoNumber, boardVehicles, archiveVehicles } from '../src/recon-core.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const ui = read('../src/recon-ui.js');
const data = read('../src/recon.js');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const roLine = new Function('esc', `${ui.slice(ui.indexOf('function roLine(v)'), ui.indexOf('function photoFor(v, invMap)'))}; return roLine;`)(esc);

test('RO # is optional text and keeps letters and leading zeros', () => {
  assert.deepEqual(validateRoNumber(''), { ok: true, value: null });
  assert.deepEqual(validateRoNumber('   '), { ok: true, value: null });
  assert.deepEqual(validateRoNumber(null), { ok: true, value: null });
  assert.deepEqual(validateRoNumber('  00AB-12 '), { ok: true, value: '00AB-12' });
  assert.equal(validateRoNumber('A'.repeat(RO_MAX_LENGTH)).ok, true);
  assert.equal(validateRoNumber('A'.repeat(RO_MAX_LENGTH + 1)).ok, false);
  assert.equal(validateRoNumber('12\n34').ok, false);
});

test('Shop and Admin can edit the RO # only while the vehicle is active', () => {
  for (const stage of STAGES) {
    assert.equal(canEditRoNumber({ stage }, true), true, stage);
    assert.equal(canEditRoNumber({ stage }, false), false, stage);
  }
  assert.equal(canEditRoNumber({ stage: 'CDJR Shop', archived_at: '2026-12-29T00:00:00Z' }, true), false);
  assert.equal(canEditRoNumber({ stage: 'CDJR Shop', exit_outcome: 'wholesale' }, true), false);
  assert.match(ui, /canEditRoNumber\(v, canShop\(\)\)/);
});

test('the tile shows the RO # directly under the stock number and nothing when blank', () => {
  assert.equal(roLine({ ro_number: '001234' }), '<div class="meta rc-ro">RO # 001234</div>');
  assert.equal(roLine({ ro_number: null }), '');
  assert.equal(roLine({}), '');
  assert.equal(roLine({ ro_number: '<b>' }), '<div class="meta rc-ro">RO # &lt;b&gt;</div>');
  const board = ui.slice(ui.indexOf('async function renderBoard'));
  assert.match(board, /Stock \$\{esc\(v\.stock\)\}\$\{searching \|\| taskView \? ` · \$\{esc\(stl\(v\.stage, v\)\)\}` : ''\}<\/div>\$\{roLine\(v\)\}\n\s*<div class="nums">/);
});

test('recon search matches the RO # as well as the stock number', () => {
  const vehicles = [
    { id: 1, stock: 'AB100', year: 2020, make: 'Ford', model: 'Edge', stage: 'CDJR Shop', stage_entered_at: '2026-12-28', ro_number: '00XY77' },
    { id: 2, stock: 'AB200', year: 2021, make: 'Kia', model: 'Soul', stage: 'CDJR Shop', stage_entered_at: '2026-12-28', ro_number: null },
    { id: 3, stock: 'AB300', stage: 'CDJR Shop', archived_at: '2026-12-29', ro_number: '00XY88' },
  ];
  assert.deepEqual(boardVehicles(vehicles, { stage: 'New Arrival', text: '00xy77' }).map((v) => v.id), [1]);
  assert.deepEqual(boardVehicles(vehicles, { stage: 'New Arrival', text: 'AB200' }).map((v) => v.id), [2]);
  assert.deepEqual(archiveVehicles(vehicles, { text: '00XY88' }).map((v) => v.id), [3]);
});

test('RO # is read with the vehicle and saved through the database function', () => {
  assert.match(data, /const VEHICLE_COLS = '[^']*\bro_number'/);
  assert.match(data, /supabase\.rpc\('recon_set_ro_number'/);
  const migration = read('../supabase/migrations/20261229174500_recon_ro_number.sql');
  assert.match(migration, /add column ro_number text/);
});
