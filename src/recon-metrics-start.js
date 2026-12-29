// Admin control for the shared start of recon metrics and reports.
import { formatEastern } from './recon-core.js?v=9f93dd2';

const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

function wallClock(ms) {
  const p = Object.fromEntries(eastern.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return [p.year.padStart(4, '0'), '-', p.month, '-', p.day, 'T', p.hour, ':', p.minute, ':', p.second].join('');
}

export function easternInputValue(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const wall = wallClock(ms);
  return wall.endsWith(':00') ? wall.slice(0, 16) : wall;
}

/** Convert a datetime-local value to an instant, always using America/New_York. */
export function parseEasternStart(value) {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('Choose a start date and time (Eastern time).');
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) throw new Error('Enter a valid start date and time (Eastern time).');
  const [year, month, day, hour, minute, second] = [
    Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0),
  ];
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, second, 0);
  if (year < 1000 || d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1
      || d.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) {
    throw new Error('Enter a valid start date and time (Eastern time).');
  }
  const naive = d.getTime();
  const wanted = m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + (m[6] || '00');
  const matches = [];
  // Modern Eastern time uses UTC-4 or UTC-5. Also derive offsets around the
  // requested date so historical dates are handled without using the browser zone.
  const offsets = new Set([-4 * 3600000, -5 * 3600000]);
  for (const delta of [-86400000, 0, 86400000]) {
    const sample = naive + delta;
    const wall = wallClock(sample);
    const asUtc = Date.parse(wall + 'Z');
    if (Number.isFinite(asUtc)) offsets.add(asUtc - sample);
  }
  for (const offset of offsets) {
    const candidate = naive - offset;
    if (wallClock(candidate) === wanted && !matches.includes(candidate)) matches.push(candidate);
  }
  if (!matches.length) {
    throw new Error('That Eastern time does not exist because clocks move forward for daylight saving time. Choose another time.');
  }
  if (matches.length > 1) {
    throw new Error('That Eastern time occurs twice because clocks move back for daylight saving time. Choose another time.');
  }
  return new Date(matches[0]).toISOString();
}

export function bindMetricsStartForm(root, { isAdmin, save, clearCache, refresh }) {
  if (!isAdmin()) return;
  const form = root?.querySelector('#rc-metrics-start');
  if (!form) return;
  const input = form.querySelector('input[name="start"]');
  const button = form.querySelector('button[type="submit"]');
  const msg = form.querySelector('[role="status"]');
  const buttonText = button.textContent;
  let saving = false;
  const show = (text, error = false) => {
    msg.textContent = text;
    msg.className = error ? 'roles-msg form-msg err' : 'roles-msg hint';
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!isAdmin()) {
      show('Only an admin can change the metrics start.', true);
      return;
    }
    let start;
    try {
      if (input.validity && (input.validity.badInput || !input.validity.valid)) {
        throw new Error('Choose a valid start date and time (Eastern time).');
      }
      start = parseEasternStart(input.value);
    } catch (err) {
      show(err.message, true);
      return;
    }

    saving = true;
    button.disabled = true;
    input.disabled = true;
    button.textContent = 'Saving…';
    show('Saving…');
    try {
      const result = await save(start);
      if (result?.error) throw new Error(result.error.message || 'Could not save the metrics start.');
    } catch (err) {
      show(err?.message || 'Could not save the metrics start.', true);
      saving = false;
      button.disabled = false;
      input.disabled = false;
      button.textContent = buttonText;
      return;
    }

    clearCache();
    const success = 'Metrics start saved: ' + formatEastern(start) + '.';
    show(success);
    try {
      // Don't redraw a report the user has already left.
      if (root.isConnected === false || root.querySelector('#rc-metrics-start') !== form) return;
      await refresh(success);
    } catch (err) {
      show(success + ' Reports could not be refreshed. Reload the page to see updated reports.', true);
    } finally {
      saving = false;
      button.disabled = false;
      input.disabled = false;
      button.textContent = buttonText;
    }
  });
}
