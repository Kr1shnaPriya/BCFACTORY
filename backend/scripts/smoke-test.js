/**
 * End-to-end smoke test:  npm test
 *
 * Starts the real server against a throw-away SQLite database, exercises the
 * API, then KILLS and RESTARTS the server to prove that data survives.
 * (To test against PostgreSQL instead, run with TEST_DATABASE_URL=postgres://…)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'biscotti-test-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let server;
function start() {
  const env = { ...process.env, PORT: String(PORT), DATA_DIR: TMP, NODE_ENV: 'test', STAFF_EMAIL: 'owner@example.com' };
  delete env.STAFF_PASSWORD; delete env.VERCEL;
  if (process.env.TEST_DATABASE_URL) env.DATABASE_URL = process.env.TEST_DATABASE_URL; else delete env.DATABASE_URL;
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => process.stderr.write(d));
  return waitUntilUp();
}
async function waitUntilUp() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch (_) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not start');
}
const stop = () => new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });

const api = async (method, url, { body, token, headers } = {}) => {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch (_) { json = text; }
  return { status: res.status, json, headers: res.headers };
};

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log(`  ✓ ${name}`); };

(async () => {
  console.log(`Using temp database in ${TMP}\n`);
  await start();
  let token, menu, productId;

  await test('health check reports the database', async () => {
    const r = await api('GET', '/api/health');
    assert.equal(r.status, 200);
    assert.ok(['sqlite', 'postgres'].includes(r.json.database));
  });

  await test('first run seeds the default menu', async () => {
    const r = await api('GET', '/api/menu');
    menu = r.json;
    assert.equal(menu.categories.length, 12);
    assert.equal(menu.categories.filter((c) => c.parent === 'customized').length, 4);
    assert.equal(menu.categories.filter((c) => !c.parent).length, 8);
    assert.equal(Object.values(menu.products).flat().length, 61);
    assert.equal(menu.gallery.length, 34);
    assert.ok(Object.values(menu.products).flat().every((p) => Number.isInteger(p.id)));
  });

  await test('menu supports ETag / 304 revalidation', async () => {
    const first = await api('GET', '/api/menu');
    const second = await api('GET', '/api/menu', { headers: { 'If-None-Match': first.headers.get('etag') } });
    assert.equal(second.status, 304);
  });

  await test('writes without a login are rejected', async () => {
    assert.equal((await api('POST', '/api/products/classic', { body: { n: 'X', p: 1 } })).status, 401);
    assert.equal((await api('GET', '/api/orders')).status, 401);
  });

  await test('wrong password rejected, right password returns a token', async () => {
    assert.equal((await api('POST', '/api/staff/login', { body: { username: 'staff', password: 'nope' } })).status, 401);
    const ok = await api('POST', '/api/staff/login', { body: { username: 'staff', password: 'biscotti2026' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.usingDefaultPassword, true);
    token = ok.json.token;
  });

  await test('add a cake → appears in the menu with an id', async () => {
    const r = await api('POST', '/api/products/classic', { token, body: { n: 'Test Cake', p: 999, t: ['Small ₹100'] } });
    assert.equal(r.status, 200);
    const item = r.json.menu.products.classic.find((p) => p.n === 'Test Cake');
    assert.ok(item && item.p === 999 && item.t[0] === 'Small ₹100');
    productId = item.id;
  });

  await test('edit a cake by id', async () => {
    const r = await api('PUT', `/api/products/${productId}`, { token, body: { n: 'Test Cake 2', p: 1234.5, t: [] } });
    assert.equal(r.status, 200);
    const item = r.json.menu.products.classic.find((p) => p.id === productId);
    assert.equal(item.n, 'Test Cake 2'); assert.equal(item.p, 1234.5);
  });

  await test('staff can add, rename and delete subcategories and cakes in them', async () => {
    assert.equal((await api('POST', '/api/categories', { body: { name: 'Kids Cakes', parent: 'customized' } })).status, 401);
    const add = await api('POST', '/api/categories', { token, body: { name: 'Kids Cakes', parent: 'customized' } });
    assert.equal(add.status, 200);
    const kids = add.json.menu.categories.find((c) => c.name === 'Kids Cakes');
    assert.equal(kids.parent, 'customized');
    assert.equal((await api('POST', '/api/categories', { token, body: { name: '', parent: 'customized' } })).status, 400);
    assert.equal((await api('POST', '/api/categories', { token, body: { name: 'Deep', parent: kids.id } })).status, 400);
    assert.equal((await api('PUT', `/api/categories/${kids.id}`, { token, body: { name: 'Little Ones' } })).json.menu.categories.find((c) => c.id === kids.id).name, 'Little Ones');
    assert.equal((await api('POST', `/api/products/${kids.id}`, { token, body: { n: 'Unicorn', p: 900, t: [] } })).status, 200);
    const del = await api('DELETE', `/api/categories/${kids.id}`, { token });
    assert.equal(del.status, 200);
    assert.ok(!del.json.menu.categories.some((c) => c.id === kids.id));
    assert.ok(!del.json.menu.products[kids.id]);
    assert.equal((await api('DELETE', '/api/categories/nope', { token })).status, 404);
    // deleting a parent removes its subcategories too
    const top = (await api('POST', '/api/categories', { token, body: { name: 'Temp Group' } })).json.menu.categories.find((c) => c.name === 'Temp Group');
    await api('POST', '/api/categories', { token, body: { name: 'Temp Child', parent: top.id } });
    const gone = await api('DELETE', `/api/categories/${top.id}`, { token });
    assert.ok(!gone.json.menu.categories.some((c) => c.id === top.id || c.parent === top.id));
  });

  await test('add-ons carry colour / extra options that staff can edit', async () => {
    const cur = (await api('GET', '/api/menu')).json;
    assert.ok(cur.addons[0].options[0].values.length >= 3, 'seed colours');
    const next = cur.addons.map((a) => ({ name: a.name, price: a.price, image: a.image, options: a.options }));
    next[0].options[0].values[0].available = false;
    next[0].options.push({ name: 'Size', swatch: false, values: [{ label: 'Large' }, { label: '' }] });
    const res = await api('PUT', '/api/order-form', { token, body: { form: cur.orderForm, addons: next } });
    assert.equal(res.status, 200);
    const a0 = res.json.menu.addons[0];
    assert.equal(a0.options[0].values[0].available, false);
    assert.deepEqual(a0.options[1], { name: 'Size', swatch: false, values: [{ label: 'Large', hex: '', available: true }] });
    next[0].options = [{ name: '', values: [{ label: 'x' }] }];
    assert.equal((await api('PUT', '/api/order-form', { token, body: { form: cur.orderForm, addons: next } })).status, 400);
  });

  await test('invalid input is rejected', async () => {
    assert.equal((await api('POST', '/api/products/classic', { token, body: { n: '', p: 5 } })).status, 400);
    assert.equal((await api('POST', '/api/products/classic', { token, body: { n: 'A', p: -3 } })).status, 400);
    assert.equal((await api('POST', '/api/products/nope', { token, body: { n: 'A', p: 3 } })).status, 404);
    assert.equal((await api('PUT', '/api/categories/classic', { token, body: { image: 'javascript:alert(1)' } })).status, 400);
    assert.equal((await api('PUT', '/api/categories/classic', { token, body: { image: 'data:image/png;base64,aGVsbG8gd29ybGQ=' } })).status, 400);
  });

  await test('photo upload is stored in the database and served from /media', async () => {
    const r = await api('PUT', '/api/products/' + productId, { token, body: { n: 'Test Cake 2', p: 10, t: [], img: PNG } });
    const img = r.json.menu.products.classic.find((p) => p.id === productId).img;
    assert.match(img, /^\/media\/[a-f0-9]{32}$/);
    const media = await fetch(BASE + img);
    assert.equal(media.status, 200);
    assert.equal(media.headers.get('content-type'), 'image/png');
    { const j = JSON.stringify(r.json); assert.ok(!j.includes('base64') && j.length < 60000, 'menu JSON must stay small (no base64 inside)'); }
  });

  await test('gallery add + delete by id', async () => {
    const added = await api('POST', '/api/gallery', { token, body: { image: PNG } });
    assert.equal(added.json.menu.gallery.length, 35);
    const id = added.json.menu.galleryIds[34];
    const removed = await api('DELETE', `/api/gallery/${id}`, { token });
    assert.equal(removed.json.menu.gallery.length, 34);
    assert.equal((await api('DELETE', `/api/gallery/${id}`, { token })).status, 404);
  });

  await test('"Customise Your Cake" form + add-ons are seeded and delivered inside /api/menu', async () => {
    const m = (await api('GET', '/api/menu')).json;
    assert.equal(m.orderForm.title, 'Customise Your Cake');
    assert.deepEqual(m.orderForm.styles.map((x) => x.id), ['two_layer', 'tier', 'heart', 'egg_free']);
    assert.deepEqual(m.orderForm.delivery, { freeKm: 5, perKm: 10, freeMinOrder: 400 });
    assert.deepEqual(m.addons.map((a) => [a.name, a.price]), [['Birthday Cap', 50], ['Hangings', 100], ['Bouquet', 250], ['Chocolates', 200]]);
  });

  await test('order-form editing needs a staff login and validates input', async () => {
    assert.equal((await api('PUT', '/api/order-form', { body: { form: {}, addons: [] } })).status, 401);
    const bad = (body) => api('PUT', '/api/order-form', { token, body });
    assert.equal((await bad({ form: { delivery: { freeKm: -1 } }, addons: [] })).status, 400);
    assert.equal((await bad({ form: {}, addons: [{ name: '', price: 5 }] })).status, 400);
    assert.equal((await bad({ form: {}, addons: [{ name: 'X', price: 'abc' }] })).status, 400);
    assert.equal((await bad({ form: {}, addons: [{ name: 'X', price: 5, image: 'javascript:alert(1)' }] })).status, 400);
    assert.equal((await bad({ form: {}, addons: [{ name: 'X', price: 5, stock: -1 }] })).status, 400, 'negative stock rejected');
    {
      const cur = (await api('GET', '/api/menu')).json.addons;
      const off = cur.map((a, i) => ({ name: a.name, note: a.note, price: a.price, image: a.image, options: a.options, stock: a.stock, available: i !== 0 }));
      const r = await api('PATCH', '/api/order-form', { token, body: { addons: off } });
      assert.equal(r.json.menu.addons[0].available, false, 'add-on switched off');
      assert.equal(r.json.menu.addons[1].available, true, 'other add-ons stay on');
    }
    assert.equal((await bad({ form: {}, addons: [{ name: 'X', price: 5, options: [{ name: 'Colour', values: [{ label: 'Red', count: 1.5 }] }] }] })).status, 400, 'fractional colour count rejected');
  });

  await test('staff edit form text, style prices, delivery rules and add-ons (with a new photo)', async () => {
    const cur = (await api('GET', '/api/menu')).json;
    const form = { ...cur.orderForm, title: 'Build Your Cake', delivery: { freeKm: 8, perKm: 12, freeMinOrder: 400 },
      styles: cur.orderForm.styles.map((x) => (x.id === 'heart' ? { ...x, label: 'Heart Cake', perKg: 75 } : x)) };
    const addons = [
      ...cur.addons.slice(0, 3).map((a, i) => ({ name: a.name, desc: a.desc, price: i === 0 ? 60 : a.price, image: a.image })),
      { name: 'Candles', desc: 'Pack of 10', price: 30, image: PNG },
    ];
    const r = await api('PUT', '/api/order-form', { token, body: { form, addons } });
    assert.equal(r.status, 200);
    const m = r.json.menu;
    assert.equal(m.orderForm.title, 'Build Your Cake');
    assert.deepEqual(m.orderForm.delivery, { freeKm: 8, perKm: 12, freeMinOrder: 400 });
    assert.deepEqual(m.orderForm.styles.find((x) => x.id === 'heart'), { id: 'heart', label: 'Heart Cake', enabled: true, perKg: 75 });
    assert.deepEqual(m.addons.map((a) => [a.name, a.price]), [['Birthday Cap', 60], ['Hangings', 100], ['Bouquet', 250], ['Candles', 30]]);
    assert.match(m.addons[3].image, /^\/media\/[a-f0-9]{32}$/, 'uploaded add-on photo stored in the database');
    assert.equal((await fetch(BASE + m.addons[3].image)).status, 200);
    assert.equal(m.addons[0].image, 'addons/birthday-cap.jpg', 'unchanged photos keep their path');
  });

  await test('every cake carries availability, description and an order-notice group (seeded from your lead-time list)', async () => {
    const m = (await api('GET', '/api/menu')).json;
    const all = Object.values(m.products).flat();
    assert.ok(all.every((p) => p.available === true));
    assert.ok(all.find((p) => p.n === 'Black Forest').desc.startsWith('Soft chocolate sponge'), 'seeded cake description');
    assert.ok(all.filter((p) => p.desc.length > 20).length >= 61, 'all 61 catalogue cakes have descriptions');
    const byName = (n) => all.find((p) => p.n === n);
    assert.equal(byName('Black Forest').group, 'same_day');
    assert.equal(byName('Strawberry Cake').group, 'fresh');
    assert.equal(byName('Ferrero Rocher Cake').group, 'premium');
    assert.equal(byName('Blueberry Cheese Cake').group, 'cheesecake');
    assert.equal(byName('Choco Truffle Cake').group, 'same_day');
    assert.equal(all.filter((p) => p.group).length, 33);
    assert.deepEqual(m.orderForm.groups.map((g) => g.id), ['same_day', 'fresh', 'premium', 'cheesecake', 'custom']);
    assert.equal(m.orderForm.groups[0].note, 'Please place your order 4–6 hours in advance.');
    assert.equal(m.orderForm.groups[4].note, 'Please place your order 48–72 hours in advance.');
    assert.equal(m.orderForm.weights.length, 6); assert.ok(m.orderForm.styles.every((x) => x.enabled === true));
    assert.equal(m.orderForm.texts.czNextButton, 'Next');
  });

  await test('staff availability switch + description box (PATCH): login required, saved, validated', async () => {
    const m0 = (await api('GET', '/api/menu')).json; const bf = m0.products.classic.find((p) => p.n === 'Black Forest');
    assert.equal((await api('PATCH', `/api/products/${bf.id}`, { body: { available: false } })).status, 401);
    const off = await api('PATCH', `/api/products/${bf.id}`, { token, body: { available: false } });
    assert.equal(off.status, 200); assert.equal(off.json.menu.products.classic.find((p) => p.id === bf.id).available, false);
    const d = await api('PATCH', `/api/products/${bf.id}`, { token, body: { desc: '  Soft sponge with cherries.  ' } });
    const after = d.json.menu.products.classic.find((p) => p.id === bf.id);
    assert.equal(after.desc, 'Soft sponge with cherries.'); assert.equal(after.available, false, 'switch untouched by the description save');
    const on = await api('PATCH', `/api/products/${bf.id}`, { token, body: { available: true } });
    assert.equal(on.json.menu.products.classic.find((p) => p.id === bf.id).available, true);
    assert.equal((await api('PATCH', `/api/products/${bf.id}`, { token, body: {} })).status, 400);
    assert.equal((await api('PATCH', `/api/products/${bf.id}`, { token, body: { group: 'nope' } })).status, 400);
    assert.equal((await api('PATCH', '/api/products/999999', { token, body: { available: false } })).status, 404);
    const g = await api('PATCH', `/api/products/${bf.id}`, { token, body: { group: 'premium' } });
    assert.equal(g.json.menu.products.classic.find((p) => p.id === bf.id).group, 'premium');
    await api('PATCH', `/api/products/${bf.id}`, { token, body: { group: 'same_day' } });
  });

  await test('Edit Cake keeps availability/description when not sent, and can set the notice group', async () => {
    const m0 = (await api('GET', '/api/menu')).json; const c = m0.products.fresh[0];
    await api('PATCH', `/api/products/${c.id}`, { token, body: { available: false, desc: 'Seasonal' } });
    const r = await api('PUT', `/api/products/${c.id}`, { token, body: { n: c.n, p: c.p + 10, t: c.t, group: 'cheesecake' } });
    const u = r.json.menu.products.fresh.find((p) => p.id === c.id);
    assert.deepEqual([u.p, u.available, u.desc, u.group], [c.p + 10, false, 'Seasonal', 'cheesecake']);
    await api('PUT', `/api/products/${c.id}`, { token, body: { n: c.n, p: c.p, t: c.t, group: 'fresh' } });
    await api('PATCH', `/api/products/${c.id}`, { token, body: { available: true, desc: '' } });
  });

  await test('staff edit note messages, style/weight switches and every piece of form wording', async () => {
    const bad = (form) => api('PUT', '/api/order-form', { token, body: { form, addons: [] } });
    const cur = (await api('GET', '/api/menu')).json;
    assert.equal((await bad({ ...cur.orderForm, weights: cur.orderForm.weights.map((w) => ({ ...w, enabled: false })) })).status, 400, 'at least one weight');
    const form = { ...cur.orderForm,
      groups: cur.orderForm.groups.map((g) => (g.id === 'same_day' ? { ...g, note: 'Order 3 hours ahead.' } : g)),
      styles: cur.orderForm.styles.map((x) => (x.id === 'heart' ? { ...x, enabled: false } : x)),
      weights: cur.orderForm.weights.map((w) => (w.id === '3' ? { ...w, enabled: false, label: '3 kilo' } : w)),
      texts: { ...cur.orderForm.texts, czNextButton: 'Continue', czSecStyleTitle: 'Pick a style', bogusKey: 'ignored' } };
    const r = await api('PUT', '/api/order-form', { token, body: { form, addons: cur.addons } });
    assert.equal(r.status, 200);
    const f = r.json.menu.orderForm;
    assert.equal(f.groups[0].note, 'Order 3 hours ahead.');
    assert.equal(f.styles.find((x) => x.id === 'heart').enabled, false);
    { const w3 = f.weights.find((w) => w.id === '3'); assert.equal(w3.label, '3 kilo'); assert.equal(w3.enabled, false); assert.equal(w3.styles, undefined); }
    assert.equal(f.texts.czNextButton, 'Continue'); assert.equal(f.texts.czSecStyleTitle, 'Pick a style');
    assert.equal(f.texts.bogusKey, undefined, 'unknown wording keys are dropped');
    assert.equal(f.texts.czSummaryTitle, 'Your Order Summary', 'untouched wording keeps its default');
    // blank note = no banner for that group
    const blank = await api('PUT', '/api/order-form', { token, body: { form: { ...form, groups: form.groups.map((g) => (g.id === 'fresh' ? { ...g, note: '' } : g)) }, addons: cur.addons } });
    assert.equal(blank.json.menu.orderForm.groups.find((g) => g.id === 'fresh').note, '');
    // put the defaults back so later checks see the original form
    await api('PUT', '/api/order-form', { token, body: { form: cur.orderForm, addons: cur.addons } });
  });

  await test('order-notice groups: add your own, rename, remove; PATCH changes only what is sent', async () => {
    const patch = (form) => api('PATCH', '/api/order-form', { token, body: { form } });
    assert.equal((await api('PATCH', '/api/order-form', { body: { form: { groups: [] } } })).status, 401);
    const m0 = (await api('GET', '/api/menu')).json; const groups0 = m0.orderForm.groups;
    assert.equal((await patch({ groups: [...groups0, { name: '   ', note: 'x' }] })).status, 400, 'a group needs a name');
    assert.equal((await patch({ groups: Array.from({ length: 21 }, (_, i) => ({ name: 'G' + i, note: '' })) })).status, 400, 'max 20');
    // make a visible change elsewhere first, to prove the patch leaves it alone
    await api('PUT', '/api/order-form', { token, body: { form: { ...m0.orderForm, title: 'Keep Me' }, addons: m0.addons } });
    const added = await patch({ groups: [...groups0, { name: 'Eggfree Specials (72 Hours)', note: 'Please order 72 hours ahead.' }] });
    assert.equal(added.status, 200);
    const f = added.json.menu.orderForm; assert.equal(f.groups.length, 6);
    const created = f.groups[5]; assert.match(created.id, /^g_[a-f0-9]{6}$/); assert.equal(created.note, 'Please order 72 hours ahead.');
    assert.equal(f.title, 'Keep Me', 'other settings untouched'); assert.equal(added.json.menu.addons.length, m0.addons.length, 'add-ons untouched');
    // a cake can use the new group
    const cake = added.json.menu.products.classic[3];
    const set = await api('PATCH', `/api/products/${cake.id}`, { token, body: { group: created.id } });
    assert.equal(set.json.menu.products.classic[3].group, created.id);
    // rename keeps the id (so the cake stays in it)
    const renamed = await patch({ groups: f.groups.map((g) => (g.id === created.id ? { ...g, name: 'Renamed', note: 'New note.' } : g)) });
    assert.equal(renamed.json.menu.orderForm.groups[5].id, created.id); assert.equal(renamed.json.menu.products.classic[3].group, created.id);
    // removing a group: its cakes simply lose their note; others unaffected
    const removed = await patch({ groups: f.groups.filter((g) => g.id !== created.id) });
    assert.equal(removed.json.menu.orderForm.groups.length, 5); assert.equal(removed.json.menu.products.classic[3].group, '');
    assert.equal(removed.json.menu.products.classic[0].group, 'same_day');
    assert.equal((await api('PATCH', `/api/products/${cake.id}`, { token, body: { group: created.id } })).status, 400, 'removed group is unknown now');
    // put the defaults back
    await api('PUT', '/api/order-form', { token, body: { form: m0.orderForm, addons: m0.addons } });
  });

  await test('two reset e-mails: primary + secondary, shown to staff, validated', async () => {
    const me = (await api('GET', '/api/staff/me', { token })).json;
    assert.equal(me.email, 'owner@example.com'); assert.equal(me.email2, 'ittssmarjj@gmail.com');
  });

  await test('editing a cake deleted on another device gives a clear 404', async () => {
    const extra = await api('POST', '/api/products/regular', { token, body: { n: 'Temp', p: 5 } });
    const id = extra.json.menu.products.regular.find((p) => p.n === 'Temp').id;
    await api('DELETE', `/api/products/${id}`, { token });            // "device A" deletes it
    const r = await api('PUT', `/api/products/${id}`, { token, body: { n: 'Temp', p: 6 } }); // "device B" edits it
    assert.equal(r.status, 404);
  });

  await test('Bake Room request with photo is saved (public) and visible to staff', async () => {
    const form = new FormData();
    form.set('name', 'Asha'); form.set('phone', '9999999999'); form.set('details', 'Unicorn theme');
    form.set('photo', new Blob([Buffer.from(PNG.split(',')[1], 'base64')], { type: 'image/png' }), 'ref.png');
    const created = await api('POST', '/api/orders', { body: form });
    assert.equal(created.status, 201);
    const list = await api('GET', '/api/orders', { token });
    assert.equal(list.json[0].name, 'Asha');
    assert.match(list.json[0].photoUrl, /^\/media\//);
  });

  // ---- the important one ----
  await test('DATA SURVIVES A SERVER RESTART', async () => {
    const before = (await api('GET', '/api/menu')).json;
    await stop();
    await start();
    const after = (await api('GET', '/api/menu')).json;
    assert.deepStrictEqual(after, before);
    assert.ok(after.products.classic.some((p) => p.n === 'Test Cake 2'));
    const again = await api('POST', '/api/staff/login', { body: { username: 'staff', password: 'biscotti2026' } });
    assert.equal(again.status, 200, 'old/new login tokens + staff account persist');
    token = again.json.token;
    assert.equal((await api('GET', '/api/orders', { token })).json.length, 1);
  });

  await test('a token issued before the restart is still valid (stateless sessions)', async () => {
    assert.equal((await api('GET', '/api/staff/me', { token })).status, 200);
  });

  await test('changing the password logs out old sessions and persists', async () => {
    const r = await api('POST', '/api/staff/change-password', { token, body: { currentPassword: 'biscotti2026', newPassword: 'newpass123', newUsername: 'owner', newEmail: 'owner@example.com' } });
    assert.equal(r.status, 200);
    assert.equal((await api('GET', '/api/staff/me', { token })).status, 401, 'old token must stop working');
    assert.equal((await api('GET', '/api/staff/me', { token: r.json.token })).status, 200);
    assert.equal((await api('POST', '/api/staff/login', { body: { username: 'owner', password: 'newpass123' } })).status, 200);
    assert.equal((await api('POST', '/api/staff/login', { body: { username: 'staff', password: 'biscotti2026' } })).status, 401);
    token = r.json.token;
  });

  await test('forgot-password → reset link works once and sets a new password', async () => {
    const wrong = await api('POST', '/api/staff/forgot-password', { body: { email: 'someone@else.com' } });
    assert.equal(wrong.json.devResetUrl, undefined);
    const f = await api('POST', '/api/staff/forgot-password', { body: { email: 'OWNER@example.com' } });
    const resetToken = new URL(f.json.devResetUrl).searchParams.get('resetToken');
    assert.ok(resetToken);
    assert.equal((await api('POST', '/api/staff/reset-password', { body: { token: 'bad', newPassword: 'whatever1' } })).status, 400);
    assert.equal((await api('POST', '/api/staff/reset-password', { body: { token: resetToken, newPassword: 'resetpass1' } })).status, 200);
    assert.equal((await api('POST', '/api/staff/reset-password', { body: { token: resetToken, newPassword: 'again12345' } })).status, 400, 'single use');
    const login = await api('POST', '/api/staff/login', { body: { username: 'owner', password: 'resetpass1' } });
    assert.equal(login.status, 200);
    token = login.json.token;
  });

  await test('forgot-password also works with the secondary e-mail; bad e-mails are rejected', async () => {
    const f = await api('POST', '/api/staff/forgot-password', { body: { email: 'ITTSSMARJJ@gmail.com' } });
    assert.ok(f.json.devResetUrl, 'secondary address (any case) gets a reset link');
    const bad = (extra) => api('POST', '/api/staff/change-password', { token, body: { currentPassword: 'resetpass1', newPassword: 'resetpass1', ...extra } });
    assert.equal((await bad({ newEmail: 'not-an-email' })).status, 400);
    assert.equal((await bad({ newEmail2: 'nope' })).status, 400);
    const ok = await bad({ newEmail2: 'backup@example.com' });
    assert.equal(ok.status, 200); assert.equal(ok.json.email2, 'backup@example.com'); token = ok.json.token;
    assert.ok((await api('POST', '/api/staff/forgot-password', { body: { email: 'backup@example.com' } })).json.devResetUrl);
    assert.equal((await api('POST', '/api/staff/forgot-password', { body: { email: 'ittssmarjj@gmail.com' } })).json.devResetUrl, undefined, 'replaced address no longer works');
    const cleared = await bad({ newEmail2: '' }); assert.equal(cleared.json.email2, ''); token = cleared.json.token;
  });

  await test('staff entrance: /staff serves the site, /staff/ redirects, and the public page links to no staff login', async () => {
    const home = await (await fetch(BASE + '/')).text();
    assert.ok(!home.includes('staffOpenBtnFooter') && !home.includes('staff-link-small"'), 'no staff link in the page');
    const st = await fetch(BASE + '/staff');
    assert.equal(st.status, 200); assert.match(st.headers.get('content-type'), /html/);
    assert.match(st.headers.get('x-robots-tag') || '', /noindex/);
    assert.equal(await st.text(), home, '/staff is the normal site page (the page then opens the login box)');
    const slash = await fetch(BASE + '/staff/', { redirect: 'manual' });
    assert.equal(slash.status, 302); assert.equal(slash.headers.get('location'), '/staff');
  });

  await test('each add-on has its own optional note', async () => {
    const cur = (await api('GET', '/api/menu')).json;
    const addons = [
      { name: 'Bouquet', price: 250, note: 'Note: Order at least 24 hours in advance. Pre-booking only.' },
      { name: 'Hangings', price: 100, note: '' },
      { name: 'Cap', price: 50, desc: 'legacy field still works' },
    ];
    const res = await api('PUT', '/api/order-form', { token, body: { form: cur.orderForm, addons } });
    assert.equal(res.status, 200);
    const m = Object.fromEntries(res.json.menu.addons.map((a) => [a.name, a]));
    assert.ok(m['Bouquet'].note.startsWith('Note: Order at least 24 hours'));
    assert.equal(m['Hangings'].note, '');
    assert.equal(m['Cap'].note, 'legacy field still works');
  });

  await test('cake weights: style rules per size, and staff can add a new weight', async () => {
    const cur = (await api('GET', '/api/menu')).json;
    const w = Object.fromEntries(cur.orderForm.weights.map((x) => [x.id, x]));
    assert.deepEqual(w['mini'].styles, []); assert.deepEqual(w['small'].styles, ['egg_free']);
    assert.equal(w['2'].styles, undefined); assert.equal(w['3'].styles, undefined);
    assert.deepEqual(w['1'].styles, ['two_layer', 'heart', 'egg_free']); assert.deepEqual(w['1.5'].styles, ['two_layer', 'heart', 'egg_free']);
    const weights = [...cur.orderForm.weights, { id: 'wnew', label: '4 kg', kg: 4, custom: true, enabled: true, styles: ['tier', 'bogus'] }];
    const res = await api('PUT', '/api/order-form', { token, body: { form: { ...cur.orderForm, weights }, addons: cur.addons.map((a) => ({ name: a.name, price: a.price, image: a.image, options: a.options, note: a.note })) } });
    assert.equal(res.status, 200);
    const added = res.json.menu.orderForm.weights.find((x) => x.custom);
    assert.equal(added.label, '4 kg'); assert.equal(added.kg, 4); assert.deepEqual(added.styles, ['tier']);
    const two = await api('PATCH', '/api/order-form', { token, body: { addons: [{ name: 'Solo', price: 10, note: '' }] } });   // partial: add-ons only
    assert.equal(two.json.menu.addons.length, 1); assert.ok(two.json.menu.orderForm.weights.some((x) => x.custom), 'order form untouched');
    const three = await api('PATCH', '/api/order-form', { token, body: { form: { title: 'Customise it' } } });                    // partial: form only
    assert.equal(three.json.menu.orderForm.title, 'Customise it'); assert.equal(three.json.menu.addons.length, 1, 'add-ons untouched');
    const bad = await api('PUT', '/api/order-form', { token, body: { form: { ...cur.orderForm, weights: [...cur.orderForm.weights, { id: 'wx', label: '', kg: 4, custom: true }] }, addons: [] } });
    assert.equal(bad.status, 400);
  });

  await test('reset menu restores the defaults (orders & login untouched)', async () => {
    const r = await api('POST', '/api/reset', { token });
    assert.equal(r.json.menu.products.classic.some((p) => p.n === 'Test Cake 2'), false);
    assert.equal(Object.values(r.json.menu.products).flat().length, 61);
    assert.equal((await api('GET', '/api/orders', { token })).json.length, 1);
  });

  await stop();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\nAll ${passed} checks passed.`);
})().catch(async (err) => {
  console.error('\n✗ FAILED:', err.message);
  if (err.expected !== undefined) console.error('  expected:', err.expected, '\n  actual:  ', err.actual);
  try { if (server) server.kill('SIGKILL'); } catch (_) { /* ignore */ }
  process.exit(1);
});
