/**
 * npm run test:email
 *
 * Proves the "Forgot password?" e-mail really goes out, to the right people, with a working link.
 * It starts a throw-away SMTP server on your machine (nothing leaves it), runs the real backend in
 * production mode against it, requests a reset and inspects the e-mail that arrives.
 */
const { SMTPServer } = require('smtp-server');
const { simpleParser } = require('mailparser');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const PORT = 4700 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'biscotti-mail-'));
const PRIMARY = 'Biscottipremiumcakes@gmail.com', SECONDARY = 'ittssmarjj@gmail.com';
const mails = [];

const smtp = new SMTPServer({
  authOptional: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
  onAuth: (auth, session, cb) => (auth.username === 'mailer' && auth.password === 'secret' ? cb(null, { user: 1 }) : cb(new Error('bad login'))),
  onData(stream, session, cb) { simpleParser(stream).then((m) => { mails.push(m); cb(); }, cb); },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (url, body) => fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
const addresses = (m) => (m.to ? m.to.value.map((a) => a.address.toLowerCase()).sort() : []);

(async () => {
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const env = { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: TMP, PUBLIC_URL: 'https://shop.example',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.server.address().port), SMTP_USER: 'mailer', SMTP_PASS: 'secret', EMAIL_FROM: `Biscotti Premium Cakes <${PRIMARY}>` };
  delete env.VERCEL; delete env.DATABASE_URL; delete env.STAFF_EMAIL; delete env.STAFF_EMAIL2;
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch (_) {} await sleep(100); }
    let n = 0; const ok = (m) => console.log(`  ✓ ${m}`) || n++;

    const r1 = await post('/api/staff/forgot-password', { email: SECONDARY.toUpperCase() });
    assert.equal(r1.status, 200); assert.equal(r1.json.devResetUrl, undefined, 'production never reveals the link in the response');
    for (let i = 0; i < 50 && !mails.length; i++) await sleep(100);
    assert.equal(mails.length, 1, 'one e-mail sent');
    const m = mails[0];
    assert.deepEqual(addresses(m), [SECONDARY, PRIMARY.toLowerCase()].sort());
    ok(`asking with the SECONDARY address e-mails BOTH ${PRIMARY} and ${SECONDARY}`);
    assert.equal(m.from.value[0].address, PRIMARY); assert.match(m.subject, /reset/i);
    const link = /https:\/\/shop\.example\/\?resetToken=([a-f0-9]{64})/.exec(m.text);
    assert.ok(link, 'text body has the reset link'); assert.ok(m.html.includes(link[0]), 'HTML body has the same link');
    ok('the e-mail is from Biscotti, has a one-time link on your PUBLIC_URL, in both text and HTML');

    assert.equal((await post('/api/staff/reset-password', { token: link[1], newPassword: 'brand-new-pass' })).status, 200);
    assert.equal((await post('/api/staff/login', { username: 'staff', password: 'brand-new-pass' })).status, 200);
    assert.equal((await post('/api/staff/reset-password', { token: link[1], newPassword: 'again-again' })).status, 400, 'single use');
    ok('the link from the e-mail resets the password once (and only once)');

    mails.length = 0;
    await post('/api/staff/forgot-password', { email: PRIMARY });
    for (let i = 0; i < 50 && !mails.length; i++) await sleep(100);
    assert.deepEqual(addresses(mails[0]), [SECONDARY, PRIMARY.toLowerCase()].sort());
    ok('asking with the PRIMARY address also reaches both inboxes');

    mails.length = 0;
    const r3 = await post('/api/staff/forgot-password', { email: 'stranger@example.com' });
    await sleep(600);
    assert.equal(r3.status, 200); assert.equal(mails.length, 0);
    ok('an unknown address gets the same reply and NO e-mail is sent');
    console.log(`\nAll ${n} e-mail checks passed.`);
  } catch (e) { console.error('\n✗ FAILED:', e.message); process.exitCode = 1; }
  server.kill('SIGTERM'); smtp.close(); fs.rmSync(TMP, { recursive: true, force: true }); setTimeout(() => process.exit(), 300);
})();
