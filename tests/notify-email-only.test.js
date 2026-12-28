// The recon alert Edge Function must be email only: no carrier gateway sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../supabase/functions/notify-pending-approval/index.ts', import.meta.url), 'utf8');

test('notify-pending-approval has no text recipient logic', () => {
  assert.doesNotMatch(src, /gatewayRecipients|smsText|body\.texts/);
  assert.doesNotMatch(src, /smtp text failed/);
  // Only one kind of send remains: the email with Bcc recipients.
  assert.equal((src.match(/client\.send\(/g) || []).length, 1);
});

test('notify-pending-approval drops carrier gateway addresses from email recipients', () => {
  assert.match(src, /!isGatewayAddress\(e\)/);
  for (const d of ['vtext\\.com', 'tmomail\\.net', 'mms\\.cricketwireless\\.net']) assert.ok(src.includes(d), d);
});

test('notify-pending-approval links point at the standalone Recon site', () => {
  assert.match(src, /const SITE_URL = "https:\/\/adimego\.github\.io\/bayside-recon";/);
  assert.match(src, /const QUEUE_URL = `\$\{SITE_URL\}\/#\/recon\/approvals`;/);
  // Links built by the database still name the payment tool and are rewritten.
  assert.match(src, /given\.startsWith\(`\$\{OLD_SITE_URL\}\/#\/recon`\)\) return SITE_URL \+ given\.slice\(OLD_SITE_URL\.length\);/);
  assert.doesNotMatch(src, /return `\$\{OLD_SITE_URL\}/);
});
