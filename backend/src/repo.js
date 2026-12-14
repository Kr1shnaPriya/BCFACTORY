/**
 * Data-access layer — every read/write the app performs goes through here.
 *
 * Images: staff photos arrive from the browser as (already resized) data URLs.
 * Instead of bloating the menu JSON with megabytes of base64, each image is
 * stored once in the `media` table and referenced by a short URL
 * (/media/<id>). The menu API therefore stays tiny and browsers cache images.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, migrate } = require('./db');
const { hashPassword } = require('./auth');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; if (extra) this.extra = extra; }
}

// Registered staff e-mail: where "Forgot password?" reset links are sent.
const DEFAULT_STAFF_EMAIL = 'Biscottipremiumcakes@gmail.com';
const STAFF_EMAIL_TARGET = process.env.STAFF_EMAIL || DEFAULT_STAFF_EMAIL;
// Secondary (recovery) e-mail: "Forgot password?" works with either address, and the link goes to both.
const DEFAULT_STAFF_EMAIL2 = 'ittssmarjj@gmail.com';
const STAFF_EMAIL2_TARGET = process.env.STAFF_EMAIL2 || DEFAULT_STAFF_EMAIL2;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SEED_FILE = path.join(__dirname, '..', 'seed', 'menu.seed.json');
const SEED_MENU = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
const LEAD_SEED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'seed', 'lead-groups.seed.json'), 'utf8'));
const ORDER_FORM_SEED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'seed', 'order-form.seed.json'), 'utf8'));

/* ------------------------------------------------------------------ */
/* Settings + menu version                                             */
/* ------------------------------------------------------------------ */
async function getSetting(key, q = db.query.bind(db)) {
  const { rows } = await q('SELECT value FROM settings WHERE key = ?', [key]);
  return rows[0] ? rows[0].value : null;
}
const setSetting = (q, key, value) =>
  q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, String(value)]);

// Every menu write bumps this counter. Browsers use it (through the ETag) to
// know cheaply whether anything changed since they last looked.
const bumpVersion = (q) =>
  q(`INSERT INTO settings (key, value) VALUES ('menu_version', '1')
     ON CONFLICT (key) DO UPDATE SET value = CAST(CAST(settings.value AS INTEGER) + 1 AS TEXT)`);

async function getVersion() {
  return parseInt((await getSetting('menu_version')) || '1', 10);
}

/* ------------------------------------------------------------------ */
/* Images                                                              */
/* ------------------------------------------------------------------ */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;
const PLAIN_URL_RE = /^(https?:\/\/[^\s"'<>]{1,1900}|\/?[A-Za-z0-9_\-./%]{1,500})$/;

function sniffMime(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.slice(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Validates raw image bytes and stores them (deduplicated by content hash). Returns '/media/<id>'. */
async function storeImageBuffer(q, buffer) {
  if (!buffer || !buffer.length) throw new HttpError(400, 'Empty image');
  if (buffer.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Image is too large (max 4 MB)');
  const mime = sniffMime(buffer);
  if (!mime) throw new HttpError(400, 'Unsupported image type. Use JPG, PNG, WebP or GIF.');
  const id = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32);
  await q('INSERT INTO media (id, mime, data, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
    [id, mime, buffer, Date.now()]);
  return `/media/${id}`;
}

/** Accepts a data URL (stored in the DB) or an ordinary URL/path (kept as-is). */
async function resolveImage(q, value) {
  if (typeof value !== 'string') return '';
  const v = value.trim();
  if (!v) return '';
  if (v.startsWith('data:')) {
    const m = DATA_URL_RE.exec(v);
    if (!m) throw new HttpError(400, 'Unsupported image format');
    return storeImageBuffer(q, Buffer.from(m[2].replace(/\s/g, ''), 'base64'));
  }
  if (!PLAIN_URL_RE.test(v)) throw new HttpError(400, 'Invalid image address');
  return v;
}

async function getMedia(id) {
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const { rows } = await db.query('SELECT mime, data FROM media WHERE id = ?', [id]);
  if (!rows[0]) return null;
  return { mime: rows[0].mime, data: Buffer.from(rows[0].data) };
}

/** Removes stored images that nothing references any more (1-hour grace for in-flight uploads). */
async function cleanupMedia() {
  try {
    await db.query(
      `DELETE FROM media
       WHERE created_at < ?
         AND ('/media/' || id) NOT IN (
           SELECT image FROM categories
           UNION SELECT image FROM products
           UNION SELECT image FROM gallery
           UNION SELECT image FROM addons
           UNION SELECT photo FROM orders
           UNION SELECT value FROM settings WHERE key = 'bakeroom_image')`,
      [Date.now() - 60 * 60 * 1000]);
  } catch (err) {
    console.error('[media] cleanup skipped:', err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Menu — read                                                         */
/* ------------------------------------------------------------------ */
async function getMenu() {
  const [cats, prods, gal, bake, version, orderForm, addons] = await Promise.all([
    db.query('SELECT id, name, tagline, description, image, tone, parent_id FROM categories ORDER BY sort_order, id'),
    db.query('SELECT id, category_id, name, price, tags, image, available, description, lead_group, stock, qty_on FROM products ORDER BY sort_order, id'),
    db.query('SELECT id, image FROM gallery ORDER BY sort_order, id'),
    getSetting('bakeroom_image'),
    getVersion(),
    getOrderForm(),
    db.query('SELECT id, name, description, price, image, options, stock, available FROM addons ORDER BY sort_order, id'),
  ]);

  const products = {};
  cats.rows.forEach((c) => { products[c.id] = []; });
  prods.rows.forEach((p) => {
    let tags = [];
    try { tags = JSON.parse(p.tags); } catch (_) { /* corrupt row → no tags */ }
    const item = { id: p.id, n: p.name, p: Number(p.price), t: tags, available: Number(p.available) !== 0, desc: p.description || '', group: p.lead_group || '', stock: p.stock == null ? null : Number(p.stock), qtyOn: p.qty_on == null ? true : Number(p.qty_on) !== 0 };
    if (p.image) item.img = p.image;
    (products[p.category_id] || (products[p.category_id] = [])).push(item);
  });

  return {
    version,
    publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
    categories: cats.rows.map((c) => ({
      id: c.id, name: c.name, tagline: c.tagline, desc: c.description, image: c.image, tone: c.tone, parent: c.parent_id || '',
    })),
    products,
    bakeroomImage: bake || '',
    gallery: gal.rows.map((g) => g.image),
    galleryIds: gal.rows.map((g) => g.id),
    orderForm,
    addons: addons.rows.map((a) => ({ id: a.id, name: a.name, desc: a.description, note: a.description, price: Number(a.price), image: a.image, options: parseOptions(a.options), stock: a.stock == null ? null : Number(a.stock), available: a.available == null ? true : Number(a.available) !== 0 })),
  };
}

/* ------------------------------------------------------------------ */
/* Menu — validation                                                   */
/* ------------------------------------------------------------------ */
// Every cake's "Eggless … Charge ₹N" tag now reads the same: egg-free is included in the price.
const EGG_TAG_RE = /^eggless\b.*\bcharge\b/i;
const EGG_TAG_NEW = 'Eggfree extra charge included';
const normalizeEggTag = (tag) => (EGG_TAG_RE.test(String(tag).trim()) ? EGG_TAG_NEW : tag);

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function cleanProduct(body = {}) {
  const n = str(body.n, 120);
  const p = typeof body.p === 'number' ? body.p : parseFloat(body.p);
  if (!n) throw new HttpError(400, 'Cake name is required');
  if (!Number.isFinite(p) || p < 0 || p > 10_000_000) throw new HttpError(400, 'Enter a valid price');
  const t = (Array.isArray(body.t) ? body.t : []).map((x) => str(x, 120)).filter(Boolean).slice(0, 30);
  return { n, p, t };
}

function cleanExtras(body = {}, groupIds = []) {
  const out = {};
  if (body.group !== undefined) {
    const g = String(body.group || '');
    if (g && !groupIds.includes(g)) throw new HttpError(400, 'Unknown order-notice group');
    out.group = g;
  }
  if (body.desc !== undefined) out.desc = typeof body.desc === 'string' ? body.desc.trim().slice(0, 400) : '';
  if (body.available !== undefined) {
    const a = body.available;
    out.available = (a === false || a === 0 || a === '0' || a === 'false') ? 0 : 1;
  }
  if (body.stock !== undefined) {   // cakes left: empty = no limit, 0 = sold out
    if (body.stock === null || body.stock === '') out.stock = null;
    else {
      const n = Number(body.stock);
      if (!Number.isInteger(n) || n < 0 || n > 100000) throw new HttpError(400, 'Cakes in stock must be a whole number from 0 to 100000 (or empty for no limit)');
      out.stock = n;
    }
  }
  if (body.qtyOn !== undefined) {
    const a = body.qtyOn;
    out.qtyOn = (a === false || a === 0 || a === '0' || a === 'false') ? 0 : 1;
  }
  return out;
}

async function applyExtras(q, id, ex) {
  if ('group' in ex) await q('UPDATE products SET lead_group = ? WHERE id = ?', [ex.group, id]);
  if ('desc' in ex) await q('UPDATE products SET description = ? WHERE id = ?', [ex.desc, id]);
  if ('available' in ex) await q('UPDATE products SET available = ? WHERE id = ?', [ex.available, id]);
  if ('stock' in ex) await q('UPDATE products SET stock = ? WHERE id = ?', [ex.stock, id]);
  if ('qtyOn' in ex) await q('UPDATE products SET qty_on = ? WHERE id = ?', [ex.qtyOn, id]);
}

/* Puts every cake that appears in the lead-time list into its group (only cakes that have none yet). */
async function applyLeadGroups(q) {
  const ids = await leadIds(q);
  for (const [groupId, names] of Object.entries(LEAD_SEED)) {
    if (!ids.includes(groupId)) continue;   // staff removed that group: don't bring it back
    for (const name of names) {
      await q("UPDATE products SET lead_group = ? WHERE lead_group = '' AND LOWER(name) = LOWER(?)", [groupId, name]);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Menu — writes (every one is transactional and bumps the version)    */
/* ------------------------------------------------------------------ */
async function updateCategory(id, body = {}) {
  await db.tx(async (q) => {
    const { rows } = await q('SELECT id FROM categories WHERE id = ?', [id]);
    if (!rows[0]) throw new HttpError(404, 'Collection not found');
    const tagline = str(body.tagline, 200);
    const desc = str(body.desc, 800);
    const name = str(body.name, 120);
    if (name) await q('UPDATE categories SET name = ? WHERE id = ?', [name, id]);
    if (tagline) await q('UPDATE categories SET tagline = ? WHERE id = ?', [tagline, id]);
    if (desc) await q('UPDATE categories SET description = ? WHERE id = ?', [desc, id]);
    if (typeof body.image === 'string' && body.image.trim()) {
      await q('UPDATE categories SET image = ? WHERE id = ?', [await resolveImage(q, body.image), id]);
    }
    await bumpVersion(q);
  });
  await cleanupMedia();
}

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'category';

async function addCategory(body = {}) {
  const name = str(body.name, 120);
  if (!name) throw new HttpError(400, 'Please enter a name');
  await db.tx(async (q) => {
    const parent = str(body.parent, 60);
    if (parent) {
      const { rows } = await q('SELECT id, parent_id FROM categories WHERE id = ?', [parent]);
      if (!rows[0]) throw new HttpError(404, 'Parent category not found');
      if (rows[0].parent_id) throw new HttpError(400, 'Subcategories cannot have their own subcategories');
    }
    let id = slugify(name);
    const { rows: ex } = await q('SELECT id FROM categories WHERE id = ?', [id]);
    if (ex[0]) id = `${id}-${Date.now().toString(36)}`;
    const { rows: m } = await q('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories');
    await q('INSERT INTO categories (id, name, tagline, description, image, tone, sort_order, parent_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, name, str(body.tagline, 200), str(body.desc, 800), await resolveImage(q, body.image), 'signature', Number(m[0].m) + 1, parent]);
    await bumpVersion(q);
  });
}

async function deleteCategory(id) {
  await db.tx(async (q) => {
    const { rows } = await q('SELECT id FROM categories WHERE id = ?', [id]);
    if (!rows[0]) throw new HttpError(404, 'Category not found');
    const { rows: kids } = await q('SELECT id FROM categories WHERE parent_id = ?', [id]);
    for (const k of kids) {
      await q('DELETE FROM products WHERE category_id = ?', [k.id]);
      await q('DELETE FROM categories WHERE id = ?', [k.id]);
    }
    await q('DELETE FROM products WHERE category_id = ?', [id]);
    await q('DELETE FROM categories WHERE id = ?', [id]);
    await bumpVersion(q);
  });
  await cleanupMedia();
}

/* Add-on options, e.g. Colour: [{ label: 'Red', hex: '#e53935', available: true }, ...] */
function parseOptions(raw) {
  try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; }
}
/* Number of items in stock: blank = no limit (null), otherwise a whole number 0–100000. */
function cleanCount(v, label) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100000) throw new HttpError(400, `${label} must be a whole number from 0 to 100000 (or empty for no limit)`);
  return n;
}
function cleanOptions(list, addonName) {
  if (list == null || list === '') return [];
  if (!Array.isArray(list)) throw new HttpError(400, `${addonName}: options are not valid`);
  if (list.length > 6) throw new HttpError(400, `${addonName}: up to 6 options`);
  return list.map((g, gi) => {
    const name = str(g && g.name, 30);
    if (!name) throw new HttpError(400, `${addonName}: option ${gi + 1} needs a name`);
    const values = (Array.isArray(g.values) ? g.values : []).slice(0, 24).map((v) => {
      const out = {
        label: str(v && v.label, 30),
        hex: /^#[0-9a-fA-F]{6}$/.test(String((v && v.hex) || '')) ? String(v.hex).toLowerCase() : '',
        available: !v || v.available !== false,
      };
      const count = cleanCount(v && v.count, `${addonName}: ${out.label} count`);
      if (count != null) out.count = count;   // no key = no limit
      return out;
    }).filter((v) => v.label);
    return { name, swatch: !!g.swatch, values };
  }).filter((g) => g.values.length);
}

async function addProduct(catId, body) {
  const item = cleanProduct(body);
  const ex = cleanExtras(body, await leadIds());
  await db.tx(async (q) => {
    const { rows } = await q('SELECT id FROM categories WHERE id = ?', [catId]);
    if (!rows[0]) throw new HttpError(404, 'Collection not found');
    const image = await resolveImage(q, body && body.img);
    const { rows: m } = await q('SELECT COALESCE(MAX(sort_order), 0) AS m FROM products WHERE category_id = ?', [catId]);
    await q('INSERT INTO products (category_id, name, price, tags, image, sort_order, available, description, lead_group, stock, qty_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [catId, item.n, item.p, JSON.stringify(item.t), image, Number(m[0].m) + 1, ex.available ?? 1, ex.desc ?? '', ex.group ?? '', ex.stock ?? null, ex.qtyOn ?? 1]);
    await bumpVersion(q);
  });
}

async function updateProduct(id, body) {
  const item = cleanProduct(body);
  const ex = cleanExtras(body, await leadIds());
  await db.tx(async (q) => {
    const { rows } = await q('SELECT image FROM products WHERE id = ?', [id]);
    if (!rows[0]) throw new HttpError(404, 'Cake not found (it may have been removed on another device)');
    const newImage = await resolveImage(q, body && body.img);
    await q('UPDATE products SET name = ?, price = ?, tags = ?, image = ? WHERE id = ?',
      [item.n, item.p, JSON.stringify(item.t), newImage || rows[0].image, id]);
    await applyExtras(q, id, ex);
    await bumpVersion(q);
  });
  await cleanupMedia();
}

/** Partial update used by the staff toggles: { available?, desc?, group? } */
async function patchProduct(id, body) {
  const ex = cleanExtras(body, await leadIds());
  if (!Object.keys(ex).length) throw new HttpError(400, 'Nothing to update');
  await db.tx(async (q) => {
    const { rows } = await q('SELECT id FROM products WHERE id = ?', [id]);
    if (!rows[0]) throw new HttpError(404, 'Cake not found (it may have been removed on another device)');
    await applyExtras(q, id, ex);
    await bumpVersion(q);
  });
}

async function deleteProduct(id) {
  await db.tx(async (q) => {
    const r = await q('DELETE FROM products WHERE id = ?', [id]);
    if (!r.rowCount) throw new HttpError(404, 'Cake not found (it may have been removed on another device)');
    await bumpVersion(q);
  });
  await cleanupMedia();
}

async function addGalleryImage(image) {
  await db.tx(async (q) => {
    const src = await resolveImage(q, image);
    if (!src) throw new HttpError(400, 'Photo is required');
    const { rows } = await q('SELECT COALESCE(MAX(sort_order), 0) AS m FROM gallery');
    await q('INSERT INTO gallery (image, sort_order) VALUES (?, ?)', [src, Number(rows[0].m) + 1]);
    await bumpVersion(q);
  });
}

async function deleteGalleryImage(id) {
  await db.tx(async (q) => {
    const r = await q('DELETE FROM gallery WHERE id = ?', [id]);
    if (!r.rowCount) throw new HttpError(404, 'Photo not found (it may have been removed on another device)');
    await bumpVersion(q);
  });
  await cleanupMedia();
}

/** Replaces the whole menu with `menu` (same shape as the seed file). Used for seed, reset and import. */
async function replaceMenuTx(q, menu) {
  await q('DELETE FROM products');
  await q('DELETE FROM gallery');
  await q('DELETE FROM categories');

  const cats = Array.isArray(menu.categories) ? menu.categories : [];
  for (let i = 0; i < cats.length; i++) {
    const c = cats[i];
    await q('INSERT INTO categories (id, name, tagline, description, image, tone, sort_order, parent_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [str(c.id, 60), str(c.name, 120), str(c.tagline, 200), str(c.desc || c.description, 800),
        await resolveImage(q, c.image), str(c.tone, 40), i, str(c.parent, 60)]);
  }
  const products = menu.products || {};
  const groupIds = await leadIds(q);
  for (const catId of Object.keys(products)) {
    const list = products[catId] || [];
    for (let i = 0; i < list.length; i++) {
      const item = cleanProduct(list[i]);
      item.t = item.t.map(normalizeEggTag);
      const ex = cleanExtras({ available: list[i].available, desc: list[i].desc, group: groupIds.includes(list[i].group) ? list[i].group : '', stock: list[i].stock, qtyOn: list[i].qtyOn }, groupIds);
      await q('INSERT INTO products (category_id, name, price, tags, image, sort_order, available, description, lead_group, stock, qty_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [catId, item.n, item.p, JSON.stringify(item.t), await resolveImage(q, list[i].img), i, ex.available ?? 1, ex.desc ?? '', ex.group ?? '', ex.stock ?? null, ex.qtyOn ?? 1]);
    }
  }
  const gallery = Array.isArray(menu.gallery) ? menu.gallery : [];
  for (let i = 0; i < gallery.length; i++) {
    const src = await resolveImage(q, gallery[i]);
    if (src) await q('INSERT INTO gallery (image, sort_order) VALUES (?, ?)', [src, i]);
  }
  await setSetting(q, 'bakeroom_image', await resolveImage(q, menu.bakeroomImage));
  await applyLeadGroups(q);
  await bumpVersion(q);
}

const replaceMenu = async (menu) => { await db.tx((q) => replaceMenuTx(q, menu)); await cleanupMedia(); };
const resetMenu = () => replaceMenu(SEED_MENU);

/* ------------------------------------------------------------------ */
/* "Customise Your Cake" form + add-ons (staff-editable)               */
/* ------------------------------------------------------------------ */
async function getOrderForm(q) {
  let saved = {};
  try { saved = JSON.parse((await getSetting('order_form', q)) || '{}'); } catch (_) { /* fall back to defaults */ }
  const base = ORDER_FORM_SEED.form;
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const styles = base.styles.map((d) => {
    const s = (saved.styles || []).find((x) => x && x.id === d.id) || {};
    const out = { id: d.id, label: s.label || d.label, enabled: s.enabled !== false };
    if ('perKg' in d) out.perKg = Number.isFinite(Number(s.perKg)) ? Number(s.perKg) : d.perKg;
    return out;
  });
  const weightOut = (d, w) => {
    const out = { id: d.id, label: w.label || d.label, enabled: w.enabled !== false };
    const kg = d.kg != null ? d.kg : w.kg;
    if (kg != null) out.kg = Number(kg);
    const st = Array.isArray(w.styles) ? w.styles : d.styles;
    if (Array.isArray(st)) out.styles = st.filter((id) => base.styles.some((x) => x.id === id));
    if (d.custom) out.custom = true;
    return out;
  };
  const savedW = Array.isArray(saved.weights) ? saved.weights : [];
  const weights = base.weights.map((d) => weightOut(d, savedW.find((x) => x && x.id === d.id) || {}));
  savedW.filter((w) => w && w.custom && !base.weights.some((d) => d.id === w.id))
    .forEach((w) => weights.push(weightOut({ id: String(w.id), label: w.label, kg: w.kg, custom: true }, w)));
  // The notice groups are the staff's own list (they can add / rename / remove). Until they first save one, the defaults apply.
  const groups = Array.isArray(saved.groups)
    ? saved.groups.filter((g) => g && g.id).map((g) => ({ id: String(g.id), name: String(g.name || ''), note: String(g.note || '') }))
    : base.groups.map((d) => ({ ...d }));
  const texts = {};
  Object.keys(base.texts).forEach((k) => { texts[k] = (saved.texts && typeof saved.texts[k] === 'string' && saved.texts[k]) || base.texts[k]; });
  const multi = { ...base.multi, ...(saved.multi || {}) };
  multi.qtyEnabled = multi.qtyEnabled !== false;
  return { ...base, ...saved, styles, weights, groups, texts, multi, delivery: { ...base.delivery, ...(saved.delivery || {}) } };
}

const leadIds = async (q) => (await getOrderForm(q)).groups.map((g) => g.id);

const num = (v, min, max, label) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${label} must be a number between ${min} and ${max}`);
  return n;
};

function cleanOrderForm(body = {}) {
  const f = body.form || {};
  const base = ORDER_FORM_SEED.form;
  const pick = (list, id) => (Array.isArray(list) ? list : []).find((x) => x && x.id === id) || {};
  const styles = base.styles.map((d) => {
    const given = pick(f.styles, d.id);
    const out = { id: d.id, label: str(given.label, 60) || d.label, enabled: given.enabled !== false };
    if ('perKg' in d) out.perKg = num(given.perKg === '' || given.perKg == null ? 0 : given.perKg, 0, 100000, `${out.label} price per kg`);
    return out;
  });
  const styleIds = base.styles.map((x) => x.id);
  const cleanStyles = (v, fallback) => (Array.isArray(v) ? v.filter((id) => styleIds.includes(id)) : fallback);
  const weights = base.weights.map((d) => {
    const given = pick(f.weights, d.id);
    const out = { id: d.id, label: str(given.label, 30) || d.label, enabled: given.enabled !== false };
    if (d.kg != null) out.kg = d.kg;
    const st = cleanStyles(given.styles, d.styles);
    if (st) out.styles = st;
    return out;
  });
  (Array.isArray(f.weights) ? f.weights : []).filter((w) => w && w.custom && !base.weights.some((d) => d.id === w.id)).slice(0, 12).forEach((w) => {
    const label = str(w.label, 30);
    if (!label) throw new HttpError(400, 'Please name the new cake weight');
    const kg = num(w.kg, 0.5, 100, `${label} weight in kg`);
    const id = /^w[a-z0-9]{2,16}$/.test(String(w.id || '')) ? String(w.id) : `w${Date.now().toString(36)}${Math.floor(Math.random() * 36).toString(36)}`;
    const out = { id, label, kg, enabled: w.enabled !== false, custom: true };
    const st = cleanStyles(w.styles, undefined);
    if (st) out.styles = st;
    weights.push(out);
  });
  if (!weights.some((w) => w.enabled)) throw new HttpError(400, 'Keep at least one cake weight switched on');
  // Notice groups: any number (up to 20). Existing groups keep their id; new rows get one.
  const givenGroups = Array.isArray(f.groups) ? f.groups : base.groups;
  if (givenGroups.length > 20) throw new HttpError(400, 'You can have up to 20 order-notice groups');
  const seen = new Set();
  const groups = givenGroups.map((g, i) => {
    const name = str(g && g.name, 80);
    if (!name) throw new HttpError(400, `Order-notice group ${i + 1} needs a name`);
    let id = typeof (g && g.id) === 'string' && /^[a-z0-9_]{1,32}$/.test(g.id) ? g.id : '';
    while (!id || seen.has(id)) id = `g_${crypto.randomBytes(3).toString('hex')}`;
    seen.add(id);
    return { id, name, note: str(g.note, 240) };
  });
  const texts = {};
  Object.keys(base.texts).forEach((k) => { texts[k] = str(f.texts && f.texts[k], 200) || base.texts[k]; });
  const delivery = f.delivery || {};
  const form = {
    title: str(f.title, 100) || base.title,
    subtitle: str(f.subtitle, 220) || base.subtitle,
    styles, weights, groups, texts,
    multi: {
      maxCakes: Math.round(num((f.multi || {}).maxCakes ?? base.multi.maxCakes, 1, 10, 'Maximum cakes per order')),
      maxQty: Math.round(num((f.multi || {}).maxQty ?? base.multi.maxQty, 1, 100, 'Maximum quantity per cake')),
      qtyEnabled: (f.multi || {}).qtyEnabled !== false && (f.multi || {}).qtyEnabled !== 0 && (f.multi || {}).qtyEnabled !== 'false',
    },
    styleNote: str(f.styleNote, 200),
    delivery: {
      freeKm: num(delivery.freeKm ?? base.delivery.freeKm, 0, 500, 'Free delivery distance'),
      perKm: num(delivery.perKm ?? base.delivery.perKm, 0, 10000, 'Delivery charge per km'),
      freeMinOrder: num(delivery.freeMinOrder ?? base.delivery.freeMinOrder ?? 400, 0, 1000000, 'Minimum order for free delivery'),
    },
    addonsTitle: str(f.addonsTitle, 60) || base.addonsTitle,
    addonsSubtitle: str(f.addonsSubtitle, 220) || base.addonsSubtitle,
    addonsNote: str(f.addonsNote, 200),
  };
  const list = Array.isArray(body.addons) ? body.addons : [];
  if (list.length > 12) throw new HttpError(400, 'You can have up to 12 add-ons');
  const addons = list.map((a, i) => {
    const name = str(a && a.name, 60);
    if (!name) throw new HttpError(400, `Add-on ${i + 1} needs a name`);
    return { name, desc: str(a.note != null ? a.note : a.desc, 160), price: num(a.price ?? 0, 0, 1000000, `${name} price`), image: a.image, options: cleanOptions(a.options, name), stock: cleanCount(a.stock, `${name} items in stock`), available: a.available !== false && a.available !== 0 && a.available !== 'false' };
  });
  return { form, addons };
}

/** Cakes whose notice group was removed simply have no note any more. */
async function clearOrphanGroups(q, ids) {
  if (!ids.length) { await q("UPDATE products SET lead_group = '' WHERE lead_group <> ''"); return; }
  await q(`UPDATE products SET lead_group = '' WHERE lead_group <> '' AND lead_group NOT IN (${ids.map(() => '?').join(',')})`, ids);
}

/** Change only the parts of the form that are sent (e.g. just the notice groups); everything else stays as it is. */
async function replaceAddons(q, addons) {
  await q('DELETE FROM addons');
  for (let i = 0; i < addons.length; i++) {
    const a = addons[i];
    await q('INSERT INTO addons (name, description, price, image, options, stock, available, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [a.name, a.desc, a.price, await resolveImage(q, a.image), JSON.stringify(a.options || []), a.stock == null ? null : a.stock, a.available === false ? 0 : 1, i]);
  }
}

/* Partial save: { form } changes only the order form, { addons } (with optional wording in form) only the add-ons. */
async function patchOrderForm(body = {}) {
  const current = await getOrderForm();
  const hasAddons = Array.isArray(body.addons);
  const { form, addons } = cleanOrderForm({ form: { ...current, ...(body.form || {}) }, addons: hasAddons ? body.addons : [] });
  await db.tx(async (q) => {
    await setSetting(q, 'order_form', JSON.stringify(form));
    await clearOrphanGroups(q, form.groups.map((g) => g.id));
    if (hasAddons) await replaceAddons(q, addons);
    await bumpVersion(q);
  });
  if (hasAddons) await cleanupMedia();
}

async function saveOrderForm(body) {
  const { form, addons } = cleanOrderForm(body);
  await db.tx(async (q) => {
    await setSetting(q, 'order_form', JSON.stringify(form));
    await clearOrphanGroups(q, form.groups.map((g) => g.id));
    await replaceAddons(q, addons);
    await bumpVersion(q);
  });
  await cleanupMedia();
}

/* ------------------------------------------------------------------ */
/* Orders (Bake Room custom-cake requests)                             */
/* ------------------------------------------------------------------ */
async function addOrder(fields, photoBuffer) {
  const order = {
    receivedAt: Date.now(),
    name: str(fields.name, 120), phone: str(fields.phone, 40), occasion: str(fields.occasion, 120),
    date: str(fields.date, 40), size: str(fields.size, 80), flavour: str(fields.flavour, 120),
    details: str(fields.details, 3000),
  };
  if (!order.name && !order.phone) throw new HttpError(400, 'Please include a name or phone number');
  return db.tx(async (q) => {
    const photo = photoBuffer ? await storeImageBuffer(q, photoBuffer) : '';
    const { rows } = await q(
      `INSERT INTO orders (received_at, name, phone, occasion, needed_on, size, flavour, details, photo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [order.receivedAt, order.name, order.phone, order.occasion, order.date, order.size, order.flavour, order.details, photo]);
    return { id: rows[0].id, ...order, receivedAt: new Date(order.receivedAt).toISOString(), photoUrl: photo || null };
  });
}

/* ------------------------------------------------------------------ */
/* Cake orders sent on WhatsApp: stock goes down when the customer sends, staff confirm / cancel after */
/* ------------------------------------------------------------------ */
async function reserveCakes(body = {}) {
  const raw = Array.isArray(body.items) ? body.items : [];
  if (!raw.length || raw.length > 20) throw new HttpError(400, 'Your order has no cakes in it');
  const want = new Map();   // product id -> cakes wanted (the same cake on two lines is added up)
  for (const it of raw) {
    const id = Number(it && it.id), qty = Number(it && it.qty);
    if (!Number.isInteger(id) || id < 1 || !Number.isInteger(qty) || qty < 1 || qty > 1000) throw new HttpError(400, 'Invalid cake in your order');
    want.set(id, (want.get(id) || 0) + qty);
  }
  const contact = body.contact || {};
  return db.tx(async (q) => {
    const short = [], taken = [];
    for (const [id, qty] of want) {
      const { rows } = await q('SELECT id, name, stock, available FROM products WHERE id = ?', [id]);
      const p = rows[0];
      if (!p) throw new HttpError(409, 'One of the cakes in your order is no longer on the menu.', { code: 'gone' });
      if (Number(p.available) === 0) { short.push({ id, name: p.name, left: 0 }); continue; }
      if (p.stock != null && Number(p.stock) < qty) { short.push({ id, name: p.name, left: Number(p.stock) }); continue; }
      taken.push({ id, name: p.name, qty, limited: p.stock != null });
    }
    if (short.length) {
      throw new HttpError(409, `Sorry, ${short.map((s) => (s.left > 0 ? `only ${s.left} of ${s.name} left` : `${s.name} is sold out`)).join('; ')}.`, { code: 'stock', short });
    }
    for (const t of taken) {
      if (!t.limited) continue;
      const r = await q('UPDATE products SET stock = stock - ? WHERE id = ? AND stock IS NOT NULL AND stock >= ?', [t.qty, t.id, t.qty]);
      if (!r.rowCount) throw new HttpError(409, `Sorry, ${t.name} was just taken by another customer. Please check how many are left.`, { code: 'stock', short: [{ id: t.id, name: t.name, left: 0 }] });
    }
    const { rows } = await q('INSERT INTO cake_orders (sent_at, status, name, phone, summary, items, total) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
      [Date.now(), 'pending', str(contact.name, 80), str(contact.phone, 30), str(body.summary, 6000),
        JSON.stringify(taken.map((t) => ({ id: t.id, name: t.name, qty: t.qty, limited: t.limited }))), Math.max(0, Math.round(Number(body.total) || 0))]);
    await bumpVersion(q);
    return { id: rows[0].id };
  });
}

async function listCakeOrders() {
  const { rows } = await db.query('SELECT * FROM cake_orders ORDER BY sent_at DESC, id DESC LIMIT 300');
  return rows.map((o) => {
    let items = []; try { items = JSON.parse(o.items); } catch (_) { /* no items */ }
    return { id: o.id, sentAt: new Date(Number(o.sent_at)).toISOString(), status: o.status, name: o.name, phone: o.phone, summary: o.summary, items, total: Number(o.total) };
  });
}

/* pending -> confirmed (stock stays down); pending/confirmed -> cancelled (the cakes go back into stock) */
async function setCakeOrderStatus(id, status) {
  if (!['confirmed', 'cancelled'].includes(status)) throw new HttpError(400, 'Status must be confirmed or cancelled');
  await db.tx(async (q) => {
    const { rows } = await q('SELECT status, items FROM cake_orders WHERE id = ?', [id]);
    const o = rows[0];
    if (!o) throw new HttpError(404, 'Order not found');
    if (o.status === status) return;
    if (o.status === 'cancelled') throw new HttpError(409, 'This order was cancelled and its cakes are already back in stock.');
    if (status === 'cancelled') {
      let items = []; try { items = JSON.parse(o.items); } catch (_) { /* nothing to return */ }
      for (const it of items) if (it.limited) await q('UPDATE products SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL', [Number(it.qty) || 0, it.id]);
    }
    await q('UPDATE cake_orders SET status = ? WHERE id = ?', [status, id]);
    await bumpVersion(q);
  });
}

async function listOrders() {
  const { rows } = await db.query('SELECT * FROM orders ORDER BY received_at DESC, id DESC LIMIT 500');
  return rows.map((o) => ({
    id: o.id, receivedAt: new Date(Number(o.received_at)).toISOString(), name: o.name, phone: o.phone,
    occasion: o.occasion, date: o.needed_on, size: o.size, flavour: o.flavour, details: o.details,
    photoUrl: o.photo || null,
  }));
}

/* ------------------------------------------------------------------ */
/* Staff account + password reset                                      */
/* ------------------------------------------------------------------ */
async function getStaff() {
  const { rows } = await db.query('SELECT username, password_hash, email, email2, is_default FROM staff WHERE id = 1');
  const s = rows[0];
  return s && { username: s.username, passwordHash: s.password_hash, email: s.email, email2: s.email2 || '', isDefault: !!s.is_default };
}

async function updateStaff({ username, passwordHash, email, email2 }) {
  // email2 undefined = leave the secondary e-mail as it is (null → COALESCE keeps the old value)
  await db.query('UPDATE staff SET username = ?, password_hash = ?, email = ?, email2 = COALESCE(?, email2), is_default = 0 WHERE id = 1',
    [username, passwordHash, email, email2 === undefined ? null : email2]);
}

async function saveResetToken(tokenHash, expiresAt) {
  await db.tx(async (q) => {
    await q('DELETE FROM reset_tokens'); // only the newest link is ever valid
    await q('INSERT INTO reset_tokens (token_hash, expires_at) VALUES (?, ?)', [tokenHash, expiresAt]);
  });
}

/** Single-use: returns true (and deletes the token) only if it exists and hasn't expired. */
async function consumeResetToken(tokenHash) {
  return db.tx(async (q) => {
    const { rows } = await q('SELECT expires_at FROM reset_tokens WHERE token_hash = ?', [tokenHash]);
    if (!rows[0]) return false; // wrong guess: leave the real token alone so nobody can cancel it by spamming
    await q('DELETE FROM reset_tokens WHERE token_hash = ?', [tokenHash]);
    return Number(rows[0].expires_at) > Date.now();
  });
}

let secretCache = null;
async function getSessionSecret() {
  if (secretCache) return secretCache;
  secretCache = process.env.SESSION_SECRET || (await getSetting('session_secret'));
  return secretCache;
}

/* ------------------------------------------------------------------ */
/* First-run initialisation                                            */
/* ------------------------------------------------------------------ */
async function init() {
  await migrate();

  const envPassword = process.env.STAFF_PASSWORD;
  const passwordHash = await hashPassword(envPassword || 'biscotti2026');
  const generatedSecret = crypto.randomBytes(48).toString('hex');

  await db.tx(async (q) => {
    // Cold starts on serverless can race; this lock makes first-run seeding happen exactly once.
    if (db.dialect === 'postgres') await q('SELECT pg_advisory_xact_lock(727274)');

    if (!(await getSetting('seeded', q))) {
      await replaceMenuTx(q, SEED_MENU);
      await setSetting(q, 'seeded', '1');
      console.log('[db] First run: loaded the default Biscotti menu.');
    }
    const { rows } = await q('SELECT id FROM staff WHERE id = 1');
    if (!rows[0]) {
      await q('INSERT INTO staff (id, username, password_hash, email, email2, is_default) VALUES (1, ?, ?, ?, ?, ?)',
        [process.env.STAFF_USERNAME || 'staff', passwordHash, STAFF_EMAIL_TARGET, STAFF_EMAIL2_TARGET, envPassword ? 0 : 1]);
      await setSetting(q, 'migrated_staff_email_v1', '1'); // new account already has the right e-mails
      await setSetting(q, 'migrated_staff_email2_v1', '1');
      console.log('[db] First run: created the staff account.');
    } else if (!(await getSetting('migrated_staff_email_v1', q))) {
      // One-time: databases created earlier had a blank / older registered e-mail.
      await q('UPDATE staff SET email = ? WHERE id = 1', [STAFF_EMAIL_TARGET]);
      await setSetting(q, 'migrated_staff_email_v1', '1');
      console.log(`[db] Staff reset e-mail set to ${STAFF_EMAIL_TARGET}.`);
    }
    // One-time: databases created before this change still hold the old "Eggless Extra Charge ₹50" tags.
    if (!(await getSetting('migrated_eggfree_tag_v1', q))) {
      const { rows: all } = await q('SELECT id, tags FROM products');
      let changed = 0;
      for (const r of all) {
        let tags; try { tags = JSON.parse(r.tags); } catch (_) { continue; }
        const next = tags.map(normalizeEggTag);
        if (JSON.stringify(next) !== JSON.stringify(tags)) {
          await q('UPDATE products SET tags = ? WHERE id = ?', [JSON.stringify(next), r.id]);
          changed++;
        }
      }
      await setSetting(q, 'migrated_eggfree_tag_v1', '1');
      if (changed) { await bumpVersion(q); console.log(`[db] Updated the egg-free tag on ${changed} cakes.`); }
    }
    // One-time: the "Customise Your Cake" form settings and the four default add-ons
    // (also applied to databases created before this feature existed).
    // One-time: secondary (recovery) e-mail for older databases.
    if (!(await getSetting('migrated_staff_email2_v1', q))) {
      await q("UPDATE staff SET email2 = ? WHERE id = 1 AND email2 = ''", [STAFF_EMAIL2_TARGET]);
      await setSetting(q, 'migrated_staff_email2_v1', '1');
      console.log(`[db] Staff secondary reset e-mail set to ${STAFF_EMAIL2_TARGET}.`);
    }
    // One-time: put the cakes from the lead-time list into their "order notice" groups (older databases).
    if (!(await getSetting('migrated_leadgroups_v1', q))) {
      await applyLeadGroups(q);
      await setSetting(q, 'migrated_leadgroups_v1', '1');
      await bumpVersion(q);
    }
    if (!(await getSetting('order_form', q))) await setSetting(q, 'order_form', JSON.stringify(ORDER_FORM_SEED.form));
    // One-time: Heart Shape ₹100 and Eggless ₹50 defaults (and their names) for databases created earlier.
    if (!(await getSetting('migrated_style_prices_v1', q))) {
      try {
        const f = JSON.parse(await getSetting('order_form', q));
        (f.styles || []).forEach((s) => {
          if (s.id === 'heart') { if (!Number(s.perKg)) s.perKg = 100; if (s.label === 'Heart-Shaped Cake') s.label = 'Heart Shaped Cake'; }
          if (s.id === 'egg_free') { if (!Number(s.perKg)) s.perKg = 50; if (s.label === 'Egg-Free Cake') s.label = 'Eggless Cake'; }
        });
        await setSetting(q, 'order_form', JSON.stringify(f));
      } catch (_) { /* unreadable settings: leave as they are */ }
      await setSetting(q, 'migrated_style_prices_v1', '1');
      await bumpVersion(q);
    }
    await q("UPDATE categories SET image = 'customized/hero.jpg' WHERE id = 'customized' AND image = 'customized/anniversary.jpg'");
    // One-time: the "Customized Cake" category and its four subcategories (databases created earlier).
    if (!(await getSetting('migrated_customized_v1', q))) {
      const { rows: have } = await q("SELECT id FROM categories WHERE id = 'customized'");
      if (!have[0]) {
        const { rows: mx } = await q('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories');
        let order = Number(mx[0].m) + 1;
        for (const c of SEED_MENU.categories.filter((x) => x.id === 'customized' || x.parent === 'customized')) {
          await q('INSERT INTO categories (id, name, tagline, description, image, tone, sort_order, parent_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [c.id, c.name, c.tagline, c.desc, await resolveImage(q, c.image), c.tone || '', order++, c.parent || '']);
        }
      }
      await setSetting(q, 'migrated_customized_v1', '1');
      await bumpVersion(q);
    }
    if (!(await getSetting('seeded_addons_v1', q))) {
      const { rows: n } = await q('SELECT COUNT(*) AS n FROM addons');
      if (Number(n[0].n) === 0) {
        for (let i = 0; i < ORDER_FORM_SEED.addons.length; i++) {
          const a = ORDER_FORM_SEED.addons[i];
          await q('INSERT INTO addons (name, description, price, image, options, sort_order) VALUES (?, ?, ?, ?, ?, ?)', [a.name, a.desc, a.price, a.image, JSON.stringify(a.options || []), i]);
        }
      }
      await setSetting(q, 'seeded_addons_v1', '1');
      await bumpVersion(q);
    }
    // One-time: the "pre-booking" note is now optional per add-on (only Bouquet and Chocolates start with it).
    if (!(await getSetting('addon_notes_v1', q))) {
      await q("UPDATE addons SET description = ''");
      for (const a of ORDER_FORM_SEED.addons) {
        if (a.desc) await q('UPDATE addons SET description = ? WHERE name = ?', [a.desc, a.name]);
      }
      await setSetting(q, 'addon_notes_v1', '1');
      await bumpVersion(q);
    }
    // One-time: from 2 kg upwards every style is available; Customized Cake gets its "design your own cake" wording.
    if (!(await getSetting('weight_styles_v2', q))) {
      try {
        const f = JSON.parse(await getSetting('order_form', q));
        (f.weights || []).forEach((w) => {
          if (w.id === '2' || w.id === '3' || (w.custom && Array.isArray(w.styles) && w.styles.length === 1 && w.styles[0] === 'tier')) delete w.styles;
        });
        await setSetting(q, 'order_form', JSON.stringify(f));
      } catch (_) { /* unreadable settings: leave as they are */ }
      await q("UPDATE categories SET tagline = ?, description = ? WHERE id = 'customized' AND tagline = 'Your dream cake, beautifully crafted.'",
        [SEED_MENU.categories.find((c) => c.id === 'customized').tagline, SEED_MENU.categories.find((c) => c.id === 'customized').desc]);
      await setSetting(q, 'weight_styles_v2', '1');
      await bumpVersion(q);
    }
    // One-time: 1 kg and 1.5 kg have no Tier Cake option.
    if (!(await getSetting('weight_styles_v3', q))) {
      try {
        const f = JSON.parse(await getSetting('order_form', q));
        (f.weights || []).forEach((w) => {
          if ((w.id === '1' || w.id === '1.5') && (!Array.isArray(w.styles) || w.styles.includes('tier'))) w.styles = ['two_layer', 'heart', 'egg_free'];
        });
        await setSetting(q, 'order_form', JSON.stringify(f));
      } catch (_) { /* unreadable settings: leave as they are */ }
      await setSetting(q, 'weight_styles_v3', '1');
      await bumpVersion(q);
    }
    // One-time: colour options for the starter add-ons of databases created earlier.
    if (!(await getSetting('seeded_addon_options_v1', q))) {
      for (const a of ORDER_FORM_SEED.addons) {
        if (a.options && a.options.length) await q("UPDATE addons SET options = ? WHERE name = ? AND options = ''", [JSON.stringify(a.options), a.name]);
      }
      await setSetting(q, 'seeded_addon_options_v1', '1');
      await bumpVersion(q);
    }
    // One-time: customer-facing cake descriptions for cakes that have none yet (staff edits are never overwritten).
    if (!(await getSetting('seeded_cake_descriptions_v1', q))) {
      for (const list of Object.values(SEED_MENU.products)) {
        for (const p of list) {
          if (p.desc) await q("UPDATE products SET description = ? WHERE name = ? AND description = ''", [p.desc, p.n]);
        }
      }
      await setSetting(q, 'seeded_cake_descriptions_v1', '1');
      await bumpVersion(q);
    }
    if (!(await getSetting('session_secret', q))) await setSetting(q, 'session_secret', generatedSecret);
  });
}

let readyPromise = null;
const ready = () => {
  if (!readyPromise) readyPromise = init().catch((err) => { readyPromise = null; throw err; });
  return readyPromise;
};

module.exports = {
  HttpError, ready, getVersion, getMenu, getMedia, cleanupMedia,
  updateCategory, addCategory, deleteCategory, addProduct, updateProduct, deleteProduct,
  addGalleryImage, deleteGalleryImage, resetMenu, replaceMenu, saveOrderForm, patchOrderForm, patchProduct, reserveCakes, listCakeOrders, setCakeOrderStatus, EMAIL_RE,
  addOrder, listOrders,
  getStaff, updateStaff, saveResetToken, consumeResetToken, getSessionSecret,
  storeImageBuffer,
};
