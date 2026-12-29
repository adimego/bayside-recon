// Bayside Recon: standalone recon site for every Bayside Auto Group store.
// Routes: #/ (home), #/recon..., #/staff..., #/admin.
import { initStaffAuth, onStaffChange, isSignedIn, isApprovedStaff, canViewRecon, isAdmin, canOpenAdmin, currentProfile } from './staff.js?v=9f93dd2';
import { renderStaff, renderAdmin, updateStaffNav } from './staff-ui.js?v=9f93dd2';
import { renderRecon } from './recon-ui.js?v=9f93dd2';
import { FEED_BASE } from './photos.js?v=9f93dd2';

const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// CDJR VA photos come from the payment tool's public inventory feed.
let inventory = [];
let inventoryPromise = null;
function loadInventory() {
  if (!inventoryPromise) {
    inventoryPromise = fetch(FEED_BASE + 'data/inventory.json', { cache: 'no-cache' })
      .then((res) => (res.ok ? res.json() : { vehicles: [] }))
      .then((data) => { inventory = data.vehicles || []; })
      .catch((err) => { console.error(err); inventoryPromise = null; });
  }
  return inventoryPromise;
}

function setTab(name) {
  document.querySelectorAll('.tabs a').forEach((a) => {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

function renderHome() {
  setTab('home');
  const signedIn = isSignedIn();
  const approved = isApprovedStaff();
  const name = currentProfile()?.full_name;
  let status;
  let actions;
  if (!signedIn) {
    status = 'Sign in with your Bayside staff account to open Recon.';
    actions = '<a class="btn primary" href="#/staff">Sign in</a> <a class="btn" href="#/staff/request">Request an account</a>';
  } else if (!approved) {
    status = 'Your account is signed in but not approved yet. An admin needs to approve it first.';
    actions = '<a class="btn" href="#/staff">Account status</a>';
  } else if (!canViewRecon()) {
    status = `${esc(name || 'You')} ${name ? 'is' : 'are'} signed in, but no Recon role is assigned yet. Ask an admin to give you Recon access.`;
    actions = '<a class="btn" href="#/staff">My account</a>';
  } else {
    status = `Signed in as ${esc(name || 'staff')}.`;
    actions = `<a class="btn primary" href="#/recon">Open Recon</a>${canOpenAdmin() ? ' <a class="btn" href="#/admin">Admin</a>' : ''}`;
  }
  app.innerHTML = `
    <section class="card recon-home">
      <h1>Bayside Recon</h1>
      <p class="hint">Used vehicle reconditioning for every Bayside Auto Group store: CDJR VA, Ford, KIA, Prince Frederick, and CDJR MD.</p>
      <p>${status}</p>
      <div class="btns">${actions}</div>
    </section>
    <section class="card">
      <h2>What you can do here</h2>
      <ul class="recon-home-list">
        <li>Follow each pre-owned vehicle from New Arrival to Frontline Ready.</li>
        <li>Shop: add work lines, notes, and photos of the shop bill, then ask for approval.</li>
        <li>Approvers: approve or decline lines, mark Wholesale, and check reports.</li>
        <li>Admins: approve accounts and set each person's roles and stores.</li>
      </ul>
    </section>`;
}

function route() {
  updateStaffNav();
  let hash = location.hash.replace(/^#/, '') || '/';
  let [path] = hash.split('?');
  let parts = path.split('/').filter(Boolean);
  const legacy = (parts[0] === 'recon' && ['metrics', 'shop-time', 'reports'].includes(parts[1]))
    || ['metrics', 'shop-time'].includes(parts[0]);
  if (legacy) {
    const query = hash.includes('?') ? hash.slice(hash.indexOf('?')) : '';
    hash = '/reports' + query;
    history.replaceState(null, '', '#' + hash);
    lastPath = routeKey(location.hash);
    [path] = hash.split('?');
    parts = path.split('/').filter(Boolean);
  }
  if (parts[0] === 'staff') { setTab('staff'); renderStaff(app, parts); }
  else if (parts[0] === 'admin') { setTab('admin'); renderAdmin(app); }
  else if (parts[0] === 'reports') {
    setTab('reports');
    loadInventory().then(() => renderRecon(app, ['recon', 'reports'], () => inventory));
  }
  else if (parts[0] === 'recon') {
    setTab('recon');
    loadInventory().then(() => renderRecon(app, parts, () => inventory));
  } else renderHome();
}

let lastPath = null;
// Recon links carry ?store=<code>, which picks the vehicle, so the whole hash counts there.
const routeKey = (h) => (h.startsWith('#/recon') ? h : h.split('?')[0]);
window.addEventListener('hashchange', () => {
  const path = routeKey(location.hash);
  if (path !== lastPath) { lastPath = path; route(); window.scrollTo(0, 0); }
});

async function start() {
  await initStaffAuth();
  onStaffChange(() => {
    updateStaffNav();
    route();
  });
  loadInventory();
  lastPath = routeKey(location.hash);
  route();
}
start();
