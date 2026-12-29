// Additional tasks: an internal checklist, separate from shop bill lines.
// The database enforces roles and store assignments.
import { formatStamp, matchesSearch } from './recon-core.js?v=9f93dd2';

// A board view only. Never add this to STAGES.
export const OPEN_TASKS_VIEW = '__open_tasks__';

export const TASK_MAX_LENGTH = 200;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function taskPermissions(v, { approved = false, admin = false, roles = [] } = {}) {
  const active = Boolean(v && !v.archived_at && !v.exit_outcome && approved);
  const manage = active && (admin || roles.includes('approver') || roles.includes('manager'));
  return { manage, complete: manage || (active && roles.includes('shop')) };
}

export function validateTask(value) {
  const text = String(value ?? '').trim();
  if (!text) return { ok: false, error: 'Write a task first.' };
  if ([...text].length > TASK_MAX_LENGTH) return { ok: false, error: 'A task can be at most 200 characters.' };
  if (/[\u0000-\u001f\u007f-\u009f]/.test(text)) return { ok: false, error: 'A task must be a single line.' };
  return { ok: true, value: text };
}

export function openTaskBadge(count) {
  const n = Number(count) || 0;
  return n > 0 ? '<span class="rc-open-tasks">' + n + (n === 1 ? ' open task' : ' open tasks') + '</span>' : '';
}

function safe(call) {
  return Promise.resolve().then(call).then(
    (r) => r || { data: null, error: null },
    (error) => ({ data: null, error: error instanceof Error ? error : { message: String(error) } }),
  );
}

export async function loadOpenTaskCounts(client) {
  const counts = new Map();
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await safe(() => client.rpc('recon_open_task_counts')
      .order('vehicle_id', { ascending: true }).range(from, from + size - 1));
    if (error) {
      console.error(error);
      const failed = new Map();
      failed.error = error;
      return failed;
    }
    for (const row of data || []) counts.set(row.vehicle_id, Number(row.open_count) || 0);
    if (!data || data.length < size) return counts;
  }
}

export function openTaskVehicles(vehicles, counts, text = '') {
  return (vehicles || [])
    .filter((v) => !v.archived_at && !v.exit_outcome && (counts.get(v.id) || 0) > 0)
    .filter((v) => !String(text || '').trim() || matchesSearch(v, text))
    .sort((a, b) => Date.parse(a.stage_entered_at) - Date.parse(b.stage_entered_at) || String(a.stock).localeCompare(String(b.stock)));
}

export function openTaskListHtml(list) {
  if (!list) return '<div class="meta rc-tile-tasks">Loading open tasks…</div>';
  if (list.error) return '<div class="meta rc-tile-tasks">Open the vehicle to see its tasks.</div>';
  const shown = list.slice(0, 3);
  const more = list.length - shown.length;
  if (!shown.length) return '';
  return '<ul class="rc-tile-tasks" aria-label="Open tasks">' +
    shown.map((t) => '<li>' + esc(t) + '</li>').join('') +
    (more > 0 ? '<li class="meta">+' + more + (more === 1 ? ' more task' : ' more tasks') + '</li>' : '') +
    '</ul>';
}

/** Fetch task text only when the Open Tasks view is used, through the same secured read as the vehicle page. */
export function createOpenTaskDetails(client, onChange) {
  const details = new Map();
  const requested = new Set();
  const queue = [];
  let running = 0;

  function next() {
    while (running < 6 && queue.length) {
      const id = queue.shift();
      running += 1;
      safe(() => client.rpc('recon_list_vehicle_tasks', { p_vehicle: id })).then(({ data, error }) => {
        details.set(id, error ? { error } : (data?.tasks || []).filter((t) => !t.completed_at).map((t) => t.description));
        running -= 1;
        onChange(id, details.get(id));
        next();
      });
    }
  }

  return {
    html(id) {
      if (!requested.has(id)) {
        requested.add(id);
        queue.push(id);
        queueMicrotask(next);
      }
      return '<div class="rc-tile-task-box" data-task-details="' + esc(id) + '">' + openTaskListHtml(details.get(id)) + '</div>';
    },
  };
}

const EVENT_LABELS = {
  added: 'Added',
  edited: 'Edited',
  removed: 'Removed',
  completed: 'Completed',
  reopened: 'Reopened',
};

export function createVehicleTasks({ client, getUser, confirmRemove = (text) => window.confirm(text) }) {
  const s = {
    vehicle: null, tasks: [], events: [], error: '', msg: '', loadError: '',
    draft: '', editingId: null, editDraft: '', busy: false, historyOpen: false,
  };
  let section = null;

  async function fetchTasks() {
    const { data, error } = await safe(() => client.rpc('recon_list_vehicle_tasks', { p_vehicle: s.vehicle.id }));
    s.loadError = error ? (error.message || 'Could not load additional tasks.') : '';
    if (!error) {
      s.tasks = data?.tasks || [];
      s.events = data?.events || [];
    }
  }

  async function load(vehicle) {
    s.vehicle = vehicle;
    await fetchTasks();
  }

  function perms() {
    return taskPermissions(s.vehicle, getUser());
  }

  function html(vehicle = s.vehicle) {
    s.vehicle = vehicle;
    const p = perms();
    const inactive = vehicle?.archived_at || vehicle?.exit_outcome;
    const open = s.tasks.filter((t) => !t.completed_at).length;

    const form = (kind, value, id = '') =>
      '<form class="rc-task-form" data-task-form="' + kind + '" data-task-id="' + esc(id) + '">' +
      '<label>' + (kind === 'add' ? 'New task' : 'Edit task') +
      '<input name="description" type="text" required maxlength="' + TASK_MAX_LENGTH + '" autocomplete="off" value="' + esc(value) + '"></label>' +
      '<div class="rc-task-actions"><button class="btn small primary" type="submit">' +
      (kind === 'add' ? 'Add task' : 'Save task') + '</button>' +
      (kind === 'edit' ? '<button class="btn small" type="button" data-task-act="cancel">Cancel</button>' : '') +
      '</div></form>';

    const button = (action, id, label, extra = '') =>
      '<button class="btn small ' + extra + '" type="button" data-task-act="' + action +
      '" data-task-id="' + esc(id) + '">' + label + '</button>';

    const rows = s.tasks.map((t) => {
      if (p.manage && s.editingId === t.id) return '<li class="rc-task">' + form('edit', s.editDraft, t.id) + '</li>';
      const done = Boolean(t.completed_at);
      const actions =
        (p.complete ? button(done ? 'reopen' : 'complete', t.id, done ? 'Reopen' : 'Mark done') : '') +
        (p.manage ? button('edit', t.id, 'Edit') + button('remove', t.id, 'Remove', 'danger') : '');
      return '<li class="rc-task' + (done ? ' is-done' : '') + '">' +
        '<div class="item-top"><div class="item-name rc-task-name">' + esc(t.description) + '</div>' +
        '<span class="badge ' + (done ? 'completed' : '') + '">' + (done ? 'Done' : 'Open') + '</span></div>' +
        '<div class="item-who">Added by ' + esc(t.created_by_name || 'Staff') + ' · ' + esc(formatStamp(t.created_at)) + '</div>' +
        (done ? '<div class="item-who">Completed by ' + esc(t.completed_by_name || 'Staff') + ' · ' + esc(formatStamp(t.completed_at)) + '</div>' : '') +
        (actions ? '<div class="rc-task-actions">' + actions + '</div>' : '') +
        '</li>';
    }).join('');

    const history = s.events.length ?
      '<details class="rc-task-history"' + (s.historyOpen ? ' open' : '') + '><summary>Task history</summary><ul class="timeline">' +
      s.events.map((e) => '<li><div class="when">' + esc(formatStamp(e.created_at)) + '</div><div class="what">' +
        esc(EVENT_LABELS[e.action] || e.action) + ' by ' + esc(e.actor_name || 'Staff') + ': ' + esc(e.description) +
        (e.previous_description ? ' (previously: ' + esc(e.previous_description) + ')' : '') +
        '</div></li>').join('') + '</ul></details>' : '';

    return '<section class="card rc-tasks" id="rc-tasks" aria-labelledby="rc-tasks-heading">' +
      '<h2 id="rc-tasks-heading">Additional tasks</h2>' +
      '<p class="hint">' + (inactive
        ? 'This vehicle has left the recon process. Its tasks are kept here and can be changed again if it returns.'
        : 'Internal checklist, separate from shop bill lines. Open tasks do not hold up the next stage.') + '</p>' +
      (s.loadError ? '<p class="form-msg err" role="alert">' + esc(s.loadError) + '</p>' + button('retry', '', 'Try again') : '') +
      (!s.loadError && s.tasks.length ? '<p class="hint">' + open + ' open · ' + (s.tasks.length - open) + ' done</p>' : '') +
      (s.tasks.length ? '<ul class="rc-task-list">' + rows + '</ul>' :
        (!s.loadError ? '<p class="hint">No additional tasks yet.</p>' : '')) +
      (p.manage && !s.loadError ? form('add', s.draft) : '') +
      '<p class="form-msg ' + (s.error ? 'err' : 'ok') + '" role="status"' + (s.error || s.msg ? '' : ' hidden') + '>' +
      esc(s.error || s.msg) + '</p>' +
      history + '</section>';
  }

  function redraw(focusSelector = '') {
    if (!section || !section.isConnected) return;
    const parent = section.parentElement;
    const template = document.createElement('template');
    template.innerHTML = html();
    const next = template.content.firstElementChild;
    parent.replaceChild(next, section);
    bind(next);
    if (next && focusSelector) next.querySelector(focusSelector)?.focus();
  }

  async function change(action, taskId = null, description = null) {
    if (s.busy) return;
    const p = perms();
    const allowed = ['add', 'edit', 'remove'].includes(action) ? p.manage : p.complete;
    if (!allowed) return;
    s.error = '';
    s.msg = '';
    let value = description;
    if (action === 'add' || action === 'edit') {
      const parsed = validateTask(description);
      if (!parsed.ok) {
        s.error = parsed.error;
        redraw();
        return;
      }
      value = parsed.value;
    }
    s.busy = true;
    section?.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const { error } = await safe(() => client.rpc('recon_change_vehicle_task', {
      p_vehicle: s.vehicle.id, p_action: action, p_task: taskId, p_description: value,
    }));
    if (error) {
      s.error = error.message || 'Could not save the task.';
    } else {
      if (action === 'add') {
        // Keep anything typed while the request was saving.
        if (s.draft.trim() === value) s.draft = '';
      }
      if (action === 'edit' || (action === 'remove' && s.editingId === taskId)) {
        s.editingId = null;
        s.editDraft = '';
      }
      s.msg = {
        add: 'Task added.', edit: 'Task saved.', remove: 'Task removed.',
        complete: 'Task marked done.', reopen: 'Task reopened.',
      }[action];
      await fetchTasks();
    }
    s.busy = false;
    redraw(action === 'add' && !error ? '[data-task-form="add"] input' : '');
  }

  function bind(root) {
    section = root?.id === 'rc-tasks' ? root : root?.querySelector('#rc-tasks') || null;
    if (!section) return;
    const el = section;
    if (s.busy) el.querySelectorAll('button').forEach((b) => { b.disabled = true; });

    el.addEventListener('input', (e) => {
      const f = e.target.closest('[data-task-form]');
      if (!f) return;
      if (f.dataset.taskForm === 'add') s.draft = e.target.value;
      else s.editDraft = e.target.value;
    });
    el.querySelector('.rc-task-history')?.addEventListener('toggle', (e) => {
      s.historyOpen = e.currentTarget.open;
    });
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const f = e.target.closest('[data-task-form]');
      if (!f || s.busy) return;
      const value = f.querySelector('input').value;
      if (f.dataset.taskForm === 'add') {
        s.draft = value;
        change('add', null, value);
      } else {
        s.editDraft = value;
        change('edit', f.dataset.taskId, value);
      }
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-task-act]');
      if (!b) return;
      e.stopPropagation();
      if (s.busy || b.disabled) return;
      const action = b.dataset.taskAct;
      const id = b.dataset.taskId;
      const t = s.tasks.find((x) => String(x.id) === String(id));
      if (action === 'retry') {
        fetchTasks().then(() => redraw());
      } else if (action === 'cancel') {
        s.editingId = null; s.editDraft = ''; s.error = ''; s.msg = '';
        redraw();
      } else if (t && action === 'edit' && perms().manage) {
        s.editingId = t.id; s.editDraft = t.description; s.error = ''; s.msg = '';
        redraw('[data-task-form="edit"] input');
      } else if (t && action === 'remove' && perms().manage) {
        if (confirmRemove('Remove this task?')) change('remove', t.id);
      } else if (t && (action === 'complete' || action === 'reopen')) {
        change(action, t.id);
      }
    });
  }

  return { load, html, bind };
}
