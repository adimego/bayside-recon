// Staff auth, saved quotes, and the admin approval screen.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, RECON_SITE_URL } from './supabase-config.js?v=9f93dd2';
import { quoteVehicleSnapshot, quoteDealSnapshot, quoteResultsSnapshot } from './share.js?v=9f93dd2';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    flowType: 'pkce',
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  },
});

let session = null;
let profile = null;
let roles = [];
// Stores where this person is Store Admin (per-store admin). Global Admins use profiles.role.
let storeAdminStores = [];
let authReady = false;
const listeners = new Set();

export function currentSession() { return session; }
export function currentProfile() { return profile; }
export function isSignedIn() { return Boolean(session?.user); }
export function isApprovedStaff() { return profile?.status === 'approved'; }
export function isAdmin() { return profile?.status === 'approved' && profile?.role === 'admin'; }
// Store Admin: admin rights only at the stores granted to them. The database is the real gate.
export function storeAdminStoreIds() { return isAdmin() ? [] : storeAdminStores; }
export function isStoreAdmin() { return !isAdmin() && profile?.status === 'approved' && storeAdminStores.length > 0; }
export function isStoreAdminAt(storeId) {
  return isStoreAdmin() && storeId != null && storeAdminStores.some((id) => String(id) === String(storeId));
}
// Global Admin, or Store Admin at this store.
export function isAdminAt(storeId) { return isAdmin() || isStoreAdminAt(storeId); }
// Can open the Admin page: global Admin, or Store Admin (limited to their stores there).
export function canOpenAdmin() { return isAdmin() || isStoreAdmin(); }
// Recon roles (Shop, Approver, Sales) live in user_roles. Admin stays on profiles.role.
// The database is the real gate; these only decide what the page shows.
export function currentRoles() { return roles; }
export function hasRole(role) {
  if (profile?.status !== 'approved') return false;
  if (role === 'admin') return isAdmin();
  // Admin counts as Shop and Approver. Sales stays an explicit role.
  // Store Admin is not Shop or Approver everywhere: use canShopAt / canApproveAt for one store.
  if (role === 'shop' || role === 'approver') return isAdmin() || roles.includes(role);
  return roles.includes(role);
}
export function canViewRecon() { return isAdmin() || isStoreAdmin() || (profile?.status === 'approved' && roles.length > 0); }
// Shop / Approver rights for one store. Store Admin counts only at their Store Admin stores.
export function canShopAt(storeId) { return isAdminAt(storeId) || (isApprovedStaff() && roles.includes('shop')); }
export function canApproveAt(storeId) { return isAdminAt(storeId) || (isApprovedStaff() && roles.includes('approver')); }
export function canShop() { return hasRole('shop'); }
export function canApprove() { return hasRole('approver'); }

export function onStaffChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notify() { for (const fn of listeners) fn({ session, profile }); }

async function loadProfile() {
  profile = null;
  roles = [];
  storeAdminStores = [];
  if (!session?.user) return;
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, email, phone, role, status, created_at, approved_at')
    .eq('id', session.user.id)
    .maybeSingle();
  if (error) {
    console.error(error);
    return;
  }
  profile = data;
  if (profile?.status === 'approved') {
    const { data: roleRows, error: roleErr } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', session.user.id);
    if (roleErr) console.error(roleErr);
    else roles = (roleRows || []).map((r) => r.role);
    if (profile.role !== 'admin') {
      const { data: saRows, error: saErr } = await supabase
        .from('user_store_admins')
        .select('store_id')
        .eq('user_id', session.user.id);
      if (saErr) console.error(saErr);
      else storeAdminStores = (saRows || []).map((r) => r.store_id);
    }
  }
}

export async function initStaffAuth() {
  const { data } = await supabase.auth.getSession();
  session = data.session ?? null;
  await loadProfile();
  authReady = true;
  notify();
  supabase.auth.onAuthStateChange(async (event, next) => {
    session = next;
    await loadProfile();
    notify();
    if (event === 'PASSWORD_RECOVERY') {
      location.hash = '#/staff/password';
    }
  });
}

export function authRedirectTo() {
  return RECON_SITE_URL;
}

export async function requestAccount({ fullName, email, password, phone }) {
  const { data, error } = await supabase.auth.signUp({
    email: String(email || '').trim(),
    password,
    options: {
      emailRedirectTo: authRedirectTo(),
      data: {
        full_name: String(fullName || '').trim(),
        phone: String(phone || '').trim() || undefined,
      },
    },
  });
  return { data, error };
}

export async function signIn({ email, password }) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: String(email || '').trim(),
    password,
  });
  if (!error) {
    session = data.session;
    await loadProfile();
    notify();
  }
  return { data, error };
}

export async function signOut() {
  await supabase.auth.signOut();
  session = null;
  profile = null;
  roles = [];
  storeAdminStores = [];
  notify();
}

export async function requestPasswordReset(email) {
  return supabase.auth.resetPasswordForEmail(String(email || '').trim(), {
    redirectTo: authRedirectTo(),
  });
}

export async function updatePassword(newPassword) {
  return supabase.auth.updateUser({ password: newPassword });
}

export async function saveQuote({ customerName, customerPhone, customerEmail, notes, stock, vehicle, deal, results }) {
  if (!isApprovedStaff()) return { error: { message: 'Your account is not approved yet.' } };
  const { data, error } = await supabase
    .from('quotes')
    .insert({
      staff_id: session.user.id,
      customer_name: String(customerName || '').trim(),
      customer_phone: String(customerPhone || '').trim() || null,
      customer_email: String(customerEmail || '').trim() || null,
      notes: String(notes || '').trim() || null,
      stock: stock || null,
      vehicle: quoteVehicleSnapshot(vehicle),
      deal: quoteDealSnapshot(deal),
      results: quoteResultsSnapshot(results),
    })
    .select('id, slug, created_at')
    .single();
  return { data, error };
}

export async function listMyQuotes() {
  const { data, error } = await supabase
    .from('quotes')
    .select('id, slug, customer_name, stock, vehicle, deal, results, notes, created_at, updated_at')
    .order('created_at', { ascending: false });
  return { data: data || [], error };
}

export async function deleteQuote(id) {
  return supabase.from('quotes').delete().eq('id', id);
}

export async function getSharedQuote(slug) {
  const { data, error } = await supabase.rpc('get_shared_quote', { p_slug: slug });
  return { data, error };
}

export async function adminListProfiles() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, email, phone, role, status, created_at, approved_at')
    .order('created_at', { ascending: false });
  return { data: data || [], error };
}

export async function adminListQuotes() {
  const { data, error } = await supabase
    .from('quotes')
    .select('id, slug, staff_id, customer_name, stock, vehicle, notes, created_at')
    .order('created_at', { ascending: false });
  return { data: data || [], error };
}

export async function adminSetStatus(profileId, status) {
  const patch = { status };
  if (status === 'approved') {
    patch.approved_at = new Date().toISOString();
    patch.approved_by = session.user.id;
  }
  return supabase.from('profiles').update(patch).eq('id', profileId);
}

export async function adminDeactivate(profileId) {
  return adminSetStatus(profileId, 'denied');
}

export async function adminListRoles() {
  return supabase.from('user_roles').select('user_id, role');
}

// Replaces the user's roles with exactly this list. The database refuses
// non-admins and refuses removing your own Admin role.
export async function adminSetRoles(userId, roleIds) {
  return supabase.rpc('admin_set_roles', { p_user: userId, p_roles: roleIds });
}

// Store assignments. Admins read every assignment; the database refuses everyone else's.
export async function adminListUserStores() {
  return supabase.from('user_stores').select('user_id, store_id');
}

// Replaces the user's store assignments with exactly this list of store ids. Admin only.
export async function adminSetStores(userId, storeIds) {
  return supabase.rpc('admin_set_stores', { p_user: userId, p_stores: storeIds });
}

// Store Admin grants, one row per person and store. Global Admins read all; Store Admins read their own and others'.
export async function adminListStoreAdmins() {
  return supabase.from('user_store_admins').select('user_id, store_id');
}

// Global Admin only: replace the stores where this person is Store Admin.
export async function adminSetStoreAdmins(userId, storeIds) {
  return supabase.rpc('admin_set_store_admins', { p_user: userId, p_stores: storeIds });
}

// Store Admin: approve, deny, or deactivate a user of their stores. The database checks the scope.
export async function storeAdminSetStatus(profileId, status) {
  return supabase.rpc('store_admin_set_status', { p_user: profileId, p_status: status });
}

// Store Admin: approve a new signup and assign it to one or more of their stores in one action.
export async function storeAdminApproveSignup(profileId, storeIds) {
  return supabase.rpc('store_admin_approve_signup', { p_user: profileId, p_stores: storeIds });
}

export async function listNotifyPrefs() {
  return supabase.rpc('recon_get_notify_prefs');
}

// Admins may pass any user id. Everyone else can only update their own row;
// the database enforces that.
export async function setNotifyPrefs(userId, shopStage, approvalRequest) {
  return supabase.rpc('recon_set_notify_prefs', {
    p_user: userId,
    p_shop: shopStage,
    p_approval: approvalRequest,
  });
}
