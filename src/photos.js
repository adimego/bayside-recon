// Vehicle photo helpers for the standalone Recon site.
// The vAuto feeds and thumbnails stay on the payment tool site, so relative
// thumbnail paths (assets/thumbs/...) are served from there.

export const FEED_BASE = 'https://adimego.github.io/bayside-payment-tool/';

function clean(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

export function cleanPhotoUrl(v) {
  const s = clean(v);
  if (!s) return null;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (/^http:\/\/[^\s"'<>]+$/i.test(s)) return 'https://' + s.slice(7);
  // Other stores keep their thumbs in assets/thumbs/<store>/ so stock numbers cannot collide.
  if (/^assets\/thumbs\/(?:[a-z0-9-]+\/)?[A-Za-z0-9_-]+\.(jpe?g|png|webp)$/i.test(s)) return s;
  return null;
}

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Safe photo URL for a vehicle, or null. Relative thumbnails point at the payment tool site. */
export function vehiclePhoto(v) {
  const p = cleanPhotoUrl(v?.photo);
  if (!p) return null;
  return p.startsWith('assets/') ? FEED_BASE + p : p;
}

/**
 * 3:2 thumbnail markup. Vehicles without a photo get a neutral placeholder
 * with the make and model so every card lines up the same way.
 */
export function vehiclePhotoHtml(v, { className = 'vthumb', eager = false } = {}) {
  const name = v?.name || [v?.year, v?.make, v?.model, v?.trim].filter(Boolean).join(' ') || 'Vehicle';
  const src = vehiclePhoto(v);
  if (src) {
    return `<div class="${className}"><img src="${escHtml(src)}" alt="${escHtml(name)}" width="134" height="90" loading="${eager ? 'eager' : 'lazy'}" decoding="async"></div>`;
  }
  const label = [v?.make, v?.model].filter(Boolean).join(' ') || name;
  return `<div class="${className} no-photo" role="img" aria-label="${escHtml(name)}, photo coming soon"><span class="np-name">${escHtml(label)}</span><span class="np-note">Photo coming soon</span></div>`;
}
