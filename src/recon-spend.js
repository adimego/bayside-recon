// Average approved ticket cost per vehicle. The database returns only vehicles
// the signed-in Approver or Admin may see, and enforces cost permissions.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (n) => USD.format(n);
const num = (n) => Number(n).toLocaleString('en-US');

function nonnegative(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normalize(value) {
  return String(value ?? '').trim().toUpperCase();
}

/** Prefer today's inventory reading; otherwise keep the last recorded reading. */
export function spendVehicles(data, stores = [], feeds = {}) {
  const visible = new Set((stores || []).map((s) => String(s.id)));
  return (data?.vehicles || []).filter((v) => visible.has(String(v.store_id))).map((v) => {
    const feed = feeds?.[v.store_code] || [];
    const vin = normalize(v.vin);
    let item = vin ? feed.find((f) => f.condition === 'Used' && normalize(f.vin) === vin) : null;
    if (!item) {
      item = feed.find((f) => f.condition === 'Used' && normalize(f.stock) === normalize(v.stock)
        && (!vin || !normalize(f.vin)));
    }
    const current = item ? nonnegative(item.odometer) : null;
    const year = nonnegative(v.year);
    return {
      ...v,
      year: year && Number.isInteger(year) ? year : null,
      odometer: current ?? nonnegative(v.odometer),
      approved_cost: Number(v.approved_cost) || 0,
    };
  });
}

export function spendTotal(vehicles) {
  const units = vehicles.length;
  const total = vehicles.reduce((sum, v) => sum + Math.round((Number(v.approved_cost) || 0) * 100), 0) / 100;
  return { units, total, average: units ? total / units : null };
}

export function spendGroups(vehicles, by = 'year') {
  const groups = new Map();
  for (const v of vehicles) {
    let key = null;
    if (by === 'odometer') {
      const odo = nonnegative(v.odometer);
      if (odo !== null) key = Math.floor(odo / 15000) * 15000;
    } else {
      const year = nonnegative(v.year);
      if (year && Number.isInteger(year)) key = year;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === null) return 1;
      if (b === null) return -1;
      return by === 'odometer' ? a - b : b - a;
    })
    .map(([key, list]) => ({
      key,
      label: key === null ? 'Unknown'
        : by === 'odometer' ? num(key) + '–' + num(key + 14999) + ' mi'
        : String(key),
      ...spendTotal(list),
    }));
}

export function spendTableHtml(vehicles, by = 'year') {
  if (!vehicles.length) return '<p class="hint">No completed vehicles with a decided shop bill in this period.</p>';
  const groups = spendGroups(vehicles, by);
  return '<div class="dist-scroll"><table class="dist-table"><thead><tr>'
    + '<th scope="col">' + (by === 'odometer' ? 'Odometer' : 'Model year') + '</th>'
    + '<th scope="col">Average approved cost</th><th scope="col">Vehicles</th></tr></thead><tbody>'
    + groups.map((g) => '<tr><th scope="row">' + esc(g.label) + '</th><td>' + money(g.average)
      + '</td><td>' + g.units + '</td></tr>').join('')
    + '</tbody></table></div>';
}

export function spendReportHtml(data, stores = [], { error = null, feeds = {}, selectedId = null, by = 'year' } = {}) {
  const head = '<section class="card" id="rc-spend-report"><h2>Average approved ticket cost per vehicle</h2>';
  if (error || !data) return head + '<p class="hint">Could not load the average spend report.</p></section>';
  const vehicles = spendVehicles(data, stores, feeds);
  const total = spendTotal(vehicles);
  const store = (stores || []).find((s) => selectedId != null && String(s.id) === String(selectedId));
  const scope = store ? (store.short_name || store.name) : 'All stores';
  const days = Number(data.days) || 30;
  return head
    + '<p class="hint"><strong>' + esc(scope) + '</strong> · Vehicles that first reached Frontline Ready in the last '
    + esc(days) + ' days (since the metrics start, if later), with at least one approved or declined shop line. Wholesale vehicles are excluded.</p>'
    + '<div class="metric-hero"><div class="amt">' + (total.units ? money(total.average) : '—') + '</div>'
    + '<div class="sub">' + total.units + (total.units === 1 ? ' vehicle' : ' vehicles')
    + (total.units ? ' · ' + money(total.total) + ' approved in total' : '') + '</div></div>'
    + '<p class="hint">Each ticket adds up the parts and labor of approved lines, including completed work. Declined and pending lines are not added. A vehicle whose lines were all declined counts as $0. Vehicles with no decided lines are left out.</p>'
    + '<label class="spend-select" for="rc-spend-by">Break down by '
    + '<select id="rc-spend-by"><option value="year"' + (by !== 'odometer' ? ' selected' : '') + '>Model year</option>'
    + '<option value="odometer"' + (by === 'odometer' ? ' selected' : '') + '>Odometer (15,000-mile ranges)</option></select></label>'
    + '<div id="rc-spend-groups" aria-live="polite">' + spendTableHtml(vehicles, by) + '</div>'
    + '<p class="hint dist-note">Odometer readings come from vAuto inventory. Vehicles that have left inventory keep their last recorded reading.</p></section>';
}

export function bindSpendReport(root, data, stores, feeds) {
  const select = root?.querySelector('#rc-spend-by');
  const target = root?.querySelector('#rc-spend-groups');
  if (!select || !target || !data) return;
  const vehicles = spendVehicles(data, stores, feeds);
  select.addEventListener('change', () => {
    target.innerHTML = spendTableHtml(vehicles, select.value);
  });
}
