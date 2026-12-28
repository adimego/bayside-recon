import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanPhotoUrl, vehiclePhoto, vehiclePhotoHtml, FEED_BASE } from '../src/photos.js';

test('feeds are read from the payment tool site', () => {
  assert.equal(FEED_BASE, 'https://adimego.github.io/bayside-payment-tool/');
  const ui = readFileSync(new URL('../src/recon-ui.js', import.meta.url), 'utf8');
  for (const f of ['inventory-ford.json', 'inventory-prince-frederick.json', 'inventory-cdjr-md.json', 'inventory-kia.json']) {
    assert.ok(ui.includes(`FEED_BASE + 'data/${f}'`), f);
  }
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes("FEED_BASE + 'data/inventory.json'"));
});

test('relative thumbnails load from the payment tool site', () => {
  assert.equal(vehiclePhoto({ photo: 'assets/thumbs/VG406032.jpg' }), FEED_BASE + 'assets/thumbs/VG406032.jpg');
  for (const p of ['ford/TED56906.jpg', 'prince-frederick/ME303239.jpg', 'cdjr-md/GC179216.jpg', 'kia/GPE12813.jpg']) {
    assert.equal(vehiclePhoto({ photo: `assets/thumbs/${p}` }), `${FEED_BASE}assets/thumbs/${p}`);
  }
  assert.equal(vehiclePhoto({ photo: 'https://pictures.example.com/a.jpg' }), 'https://pictures.example.com/a.jpg');
  assert.equal(vehiclePhoto({ photo: 'http://pictures.example.com/a.jpg' }), 'https://pictures.example.com/a.jpg');
  assert.equal(vehiclePhoto({ photo: 'javascript:alert(1)' }), null);
  assert.equal(vehiclePhoto({ photo: 'assets/thumbs/ford/../VG406032.jpg' }), null);
  assert.equal(vehiclePhoto({}), null);
  assert.equal(cleanPhotoUrl('assets/thumbs/a/b/c.jpg'), null);
});

test('photo markup uses the remote thumbnail or the placeholder', () => {
  assert.match(vehiclePhotoHtml({ photo: 'assets/thumbs/kia/GPE12813.jpg', name: 'Kia' }), /src="https:\/\/adimego\.github\.io\/bayside-payment-tool\/assets\/thumbs\/kia\/GPE12813\.jpg"/);
  assert.match(vehiclePhotoHtml({ make: 'Kia', model: 'Sorento' }), /no-photo/);
});
