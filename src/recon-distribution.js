// Completion-time distribution for Reports. The database returns the same
// completed vehicles that the overall recon time average uses.

export const COMPLETION_BUCKETS = [
  '5 days or less',
  '6-10 days',
  '11-15 days',
  '16-20 days',
  '21-25 days',
  '26+ days',
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const count = (n) => {
  const x = Number(n);
  return Number.isFinite(x) && x > 0 ? x : 0;
};

/** Columns for the stores both the page and the database say this user can see. */
export function completionColumns(data, stores = []) {
  const rows = Array.isArray(data?.stores) ? data.stores : [];
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const columns = [];
  const add = (store, row) => {
    const buckets = COMPLETION_BUCKETS.map((_, i) => count(row.buckets?.[i]));
    columns.push({
      id: store.id,
      label: store.short_name || store.name || store.code || '',
      buckets,
      units: buckets.reduce((a, b) => a + b, 0),
      group: false,
    });
  };
  for (const store of stores || []) {
    const row = byId.get(String(store.id));
    if (row) add(store, row);
  }
  // An inactive store still counts toward the existing All stores average.
  const listed = new Set((stores || []).map((s) => String(s.id)));
  for (const row of rows) {
    if (row.active === false && !listed.has(String(row.id)) && count(row.units) > 0) add(row, row);
  }
  if (columns.length > 1) {
    const buckets = COMPLETION_BUCKETS.map((_, i) => columns.reduce((sum, c) => sum + c.buckets[i], 0));
    columns.push({
      id: null,
      label: 'Group',
      buckets,
      units: buckets.reduce((a, b) => a + b, 0),
      group: true,
    });
  }
  return columns;
}

export function completionDistributionHtml(data, stores = [], { error = null, selectedId = null } = {}) {
  const head = '<section class="card" id="rc-completion-distribution"><h2>Completion-time distribution - recon time (New Arrival to Frontline Ready)</h2>';
  if (error || !data) {
    return head + '<p class="hint">Could not load the completion-time distribution. The other reports are still shown.</p></section>';
  }
  const columns = completionColumns(data, stores);
  const multiple = columns.length > 1;
  const cls = (c) => [
    c.group ? 'dist-group' : '',
    multiple && !c.group && selectedId != null && String(c.id) === String(selectedId) ? 'dist-selected' : '',
  ].filter(Boolean).join(' ');
  const days = Number(data.days) || 30;
  const total = multiple ? columns[columns.length - 1].units : (columns[0]?.units || 0);
  const intro = '<p class="hint">Vehicles that first reached Frontline Ready in the last ' + esc(days)
    + ' days (since the metrics start, if later). Wholesale vehicles are excluded.'
    + (multiple ? ' Shows every store you can access; Group combines all of their completed vehicles.' : '') + '</p>';
  if (!columns.length) return head + intro + '<p class="hint">No completed vehicles in this period.</p></section>';

  let html = head + intro;
  if (total === 0) html += '<p class="hint">No completed vehicles in this period.</p>';
  html += '<div class="dist-scroll" role="region" aria-label="Completion-time distribution" tabindex="0"><table class="dist-table">'
    + '<thead><tr><th scope="col">Days to complete</th>'
    + columns.map((c) => '<th scope="col" class="' + cls(c) + '">' + esc(c.label) + '</th>').join('')
    + '</tr></thead><tbody>';
  COMPLETION_BUCKETS.forEach((label, i) => {
    html += '<tr><th scope="row">' + label + '</th>' + columns.map((c) => {
      const n = c.buckets[i];
      const pct = c.units ? Math.round((n / c.units) * 100) + '%' : '—';
      const detail = n + ' of ' + c.units + (c.units === 1 ? ' vehicle' : ' vehicles');
      return '<td class="' + cls(c) + '" title="' + detail + '">' + pct + '</td>';
    }).join('') + '</tr>';
  });
  html += '</tbody><tfoot><tr><th scope="row">Completed vehicles</th>'
    + columns.map((c) => '<td class="' + cls(c) + '">' + c.units + '</td>').join('')
    + '</tr></tfoot></table></div>';
  html += "<p class=\"hint dist-note\">Any time beyond a range's last full day counts in the next range; for example, 5.5 days is in 6-10 days. Percentages are rounded to whole numbers."
    + (multiple && selectedId != null ? ' The highlighted store is the one selected above.' : '') + '</p></section>';
  return html;
}
