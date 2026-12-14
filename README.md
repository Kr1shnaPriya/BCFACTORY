# Biscotti Cake Factory — Website

Customer website + staff-editable menu for Biscotti Cake Factory (Mathara, Calicut),
with a Node/Express API and a **real database**. Whatever staff save is stored in the
database, survives refreshes, restarts and redeploys, and is the same on every device.

```
biscotti-website/
├── frontend/            The website (HTML/CSS/JS, photos)
├── backend/
│   ├── server.js        Web server (serves the site + API + uploaded photos)
│   ├── src/             db.js (SQLite/PostgreSQL) · repo.js (queries) · routes.js · auth.js
│   ├── seed/            The original Biscotti menu — loaded on first run / "Reset menu"
│   ├── scripts/         smoke-test.js · import-from-redis.js
│   └── data/            SQLite database file lives here (created automatically)
├── .env.example         Every setting, documented
├── Dockerfile           One-container deployment
└── vercel.json          Vercel deployment
```

## What changed in this version

- **Cake details page**: clicking a cake opens its details in a new tab (`/?cake=<category>~<id>`). The listing no longer shows prices, the WhatsApp button or tags.
- **Order form order**: 1) weight (Mini, Small, 1 kg, 1.5 kg, …), 2) *Customize Your Cake (Optional)* style tiles. Heart Shape ₹100 and Eggless ₹50 are flat charges (editable in *Order form & add-ons*).
- **Billing** lists each charge by name (2 Layer Cake Charge, Tier Cake Charge, Heart Shape Cake Charge, Eggless Cake Charge).
- **Preparation timing** follows the cake's order-notice group. The first number in the group note sets the earliest slot (`4–6 hours` → 4 h, `6–8 hours` → 6 h, `24 hours` → 24 h). Staff edits reach open pages within 30 s.
- **Add-ons** carry the note "Order at least 24 hours in advance. Pre-booking only."
- **WhatsApp message** has a highlighted allergen block.
- **Bake Room removed.** New **Customized Cake** category with Birthday, Anniversary, Wedding and Theme subcategories. Staff can add, rename and delete subcategories (`POST /api/categories`, `PUT/DELETE /api/categories/:id`) and add / edit / delete cakes inside them.
- Existing databases upgrade automatically on first start (new category, style prices).

## 1. Run it on your computer (2 minutes)

Requires [Node.js 18+](https://nodejs.org).

```bash
cd backend
npm install
npm start
```

Open **http://localhost:3000**. Staff log in at **http://localhost:3000/staff** (first run: **staff / biscotti2026**) —
change it straight away (Staff mode → *Change password*).

No setup needed: the database file `backend/data/biscotti.db` is created for you and filled
with the default menu. To back it up, stop the server and copy that file (or, while running:
`sqlite3 backend/data/biscotti.db ".backup backup.db"`).

## 2. Put it online so every device sees the same data

Data is shared across devices only when the site runs on a server that all devices reach.
Pick **one** of these. The code chooses the database automatically: if `DATABASE_URL` is set it
uses PostgreSQL, otherwise a SQLite file.

### Option A — Vercel + free PostgreSQL (what you were already using)

Vercel's disk is thrown away between requests, so it needs an external database.

1. Create a free PostgreSQL database — [Neon](https://neon.tech) is the easiest (in Vercel:
   your project → **Storage** → add **Neon**; this adds `DATABASE_URL` for you).
   Otherwise copy Neon's connection string and add it yourself under **Settings → Environment Variables**
   as `DATABASE_URL`.
2. Also add `PUBLIC_URL` (your site address, e.g. `https://yourshop.vercel.app`) and, if you want the
   "Forgot password?" email to work, the `SMTP_*` variables from `.env.example`.
3. Deploy. Open `https://your-site/api/health` — it must say `"database":"postgres"`.

> Without `DATABASE_URL` on Vercel the API answers with a clear "database not connected" message
> instead of pretending to save.

### Option B — Render / Railway / Fly / a VPS (SQLite, no extra service)

These run a normal Node server. You **must** attach a persistent disk/volume, otherwise the database file
is erased on every deploy (free plans without a disk can't do this — use Option A there).

- Build command: `cd backend && npm install` · Start command: `cd backend && npm start`
- Mount the disk at e.g. `/data` and set `DATA_DIR=/data`
- Set `PUBLIC_URL`, and optionally `STAFF_PASSWORD` for the very first run.

Or use the included **Dockerfile**: `docker build -t biscotti .` then
`docker run -p 3000:3000 -v biscotti-data:/data biscotti`.

### Moving data from the old version (Upstash Redis on Vercel)

If staff already edited the live menu on the old version, copy it over once. Get the Redis URL/token from
Vercel → Storage → your Redis store (`.env.local` tab), then:

```bash
cd backend
KV_REST_API_URL="https://…" KV_REST_API_TOKEN="…" DATABASE_URL="postgres://…" npm run import:redis
```

It only reads from Redis and replaces the new database's menu, staff login and requests with the old ones.
(Edits that an earlier version saved only inside one device's browser were never shared and can't be recovered;
this version deletes those stale browser copies automatically.)

## 3. How saving works

- The browser **never** keeps the real data. Staff edits are sent to the server; the page updates only after the
  server confirms and returns what is now stored. If a save fails (offline, session expired) a red message says
  so — nothing is silently kept on one device.
- Open devices re-check the menu every 30 seconds and whenever the tab/app is reopened, so a price changed on
  the shop's phone appears on customers' screens without a manual refresh.
- Edits target cakes by **id**, so two staff phones editing at once can't overwrite the wrong cake.
- Staff photos are shrunk in the browser, then stored **inside the database** (`media` table) and served from
  `/media/<id>` with long caching — the menu data itself stays tiny.
- Staff stay logged in across a page refresh in the same tab; closing the tab logs out.

## 4. The cake order flow (WhatsApp)

Tapping the WhatsApp icon on a **menu cake** opens **Customise Your Cake** → **Add-ons** → WhatsApp.
(The Bake Room button and the Bake Room gallery photos open WhatsApp directly — no popup, no questions.)

1. **Style** — Two Layer, Tier, Heart-Shaped, Egg-Free. Two Layer and Tier replace each other.
2. **Weight** — 1, 1.5, 2, 3, 4, 5 kg, Small Cake, Mini Cake. **1.5 kg is enabled only when Two Layer Cake is ticked.**
3. Date & time, message on cake (100 chars), special requests (200), contact details, allergies, takeaway / home delivery.
4. **Next → Add-ons** (tick any, or **Skip Add-ons**), then **Continue to WhatsApp**: one message with every answer,
   the price breakdown, the add-ons and — if staff have added a photo to that cake — the photo link.

**How the price is worked out** (all editable by staff):

| Part | Where it comes from | Staff change it in |
|---|---|---|
| Cake price | cake price per kg × weight | *Edit cake → Price* |
| Two Layer / Tier charge per kg | number boxes in *Edit cake* (stored as the tags `2 Layer Charge/Kg ₹50`, `Tier Charge/Kg ₹100`) | *Edit cake* |
| Small / Mini cake (fixed price) | number boxes in *Edit cake* (tags `Small cake ₹430`, `Mini cake ₹280`) | *Edit cake* |
| Egg-free charge (one flat amount) | the cake's own price box (`0` = included, shown as the tag "Eggfree extra charge included"); cakes with none use the default | the cake's card or *Edit cake*; default in *Order form & add-ons* |
| Heart-Shaped per-kg charge | default 0 | *Order form & add-ons* |
| Add-ons (photo, name, text, price) | the four defaults, any number up to 12 | *Order form & add-ons* |
| Home-delivery rule (free km, ₹ per km) and all form wording | defaults 5 km / ₹10 | *Order form & add-ons* |

A style or size is offered only when its box in *Edit cake* has a price (an empty box means "not offered for this cake"). Home-delivery distance can't be measured on the site, so the
estimate shows ₹0 delivery and the message says the exact charge is confirmed on WhatsApp.

In staff mode, **Edit cake → Test price calculator** opens the form with the values you've typed (nothing is saved or
sent) so you can check the maths before saving.

### Staff entrance

The public pages have **no staff link or button**. Staff open **`https://your-site/staff`** (or `https://your-site/#staff`),
and the login box appears. Login, passwords, "Forgot password?" and every Staff Edit tool are exactly as before; if you are
already logged in in that browser tab you go straight into Staff Edit. Hiding the link is only tidiness — the password is
what protects editing — so keep the staff password strong. (`/staff` is also marked `noindex` so search engines skip it.)

### Staff tools (after logging in)

- **Cake photos**: menu cakes have **no photos by default** (the hero slideshow and each collection's header photo are unchanged).
  To add one later, tap the dashed **+ Photo** box on the cake (or *Edit cake → Cake photo*). It is saved for every device, shown
  on the card and in the Customise form, and its link is added to that cake's WhatsApp message.
- **Availability switch** on every cake (green = ON). OFF shows the cake greyed out as *Currently unavailable* with its
  WhatsApp button disabled; the switch saves immediately ("Product disabled / enabled").
- **Description box** under every cake (blank for now). It saves when you click away; customers see it once it isn't empty.
- **Prices on the menu card**: every card has boxes for price per kg, Egg-free, 2 Layer /kg, Tier /kg, Small and Mini cake.
  Type a number and click away — it saves at once (an empty box means "not offered"; Egg-free `0` = included) and the card's tags
  update. Customers get the new price straight away.
- **Order notice** ("Note: Please place your order 4–6 hours in advance") shows at the top of the Customise form and is
  chosen per cake in *Edit cake*. The five groups and their notes are editable under *Order form & add-ons*. Ticking
  Two Layer, Tier or Heart-Shaped switches the note to the **Custom & Tiered** group (48–72 hours); the Bake Room popup
  uses it too. 33 cakes from your lead-time list are assigned already; **the other 28 have no note until you pick a
  group for them**: use the **Order notice** drop-down on the card.
  **Order notices** (button above the menu, and a section in *Order form & add-ons*) lists the groups as two columns,
  *Group name* and *Note message*. Edit them, **+ Add another group**, or **Remove** one (cakes in a removed group just show no note).
- **Order form & add-ons** edits everything else: style names / extra charges / show-or-hide, weight names / show-or-hide,
  delivery rule, add-ons (photo, text, price) and **all section titles, labels, placeholders and buttons**.
- **Edit cake → Test price calculator** previews the customer form with the values typed (nothing saved or sent).

## 5. Settings (environment variables)

All optional — see `.env.example`. Real environment variables always override `backend/.env`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. Empty → SQLite file. **Required on Vercel.** |
| `DATA_DIR` | Folder for the SQLite file (point at a persistent disk in production). |
| `STAFF_USERNAME` / `STAFF_PASSWORD` / `STAFF_EMAIL` / `STAFF_EMAIL2` | First-run staff login and the two reset e-mails (defaults `Biscottipremiumcakes@gmail.com` and `ittssmarjj@gmail.com`). Changeable later in *Change password*. |
| `PUBLIC_URL` | Your site's address; used in password-reset emails (prevents Host-header spoofing). |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` `EMAIL_FROM` | Sends the "Forgot password?" email. |
| `SESSION_SECRET` | Optional fixed signing secret; otherwise one is generated and stored in the database. |

## 6. Security notes

- Passwords are stored as salted **scrypt** hashes, never plain text. Login tokens are signed and expire after 8 h.
- Changing or resetting the password immediately logs out every other device.
- Login, password-reset and request endpoints are rate-limited; reset links last 30 min and work once.
- Without SMTP configured, the reset link is written to the **server log** only. (It is shown in the browser
  only when running locally, never in production.)
- Menu text is HTML-escaped; uploaded images are checked by content (JPG/PNG/WebP/GIF only, ≤ 4 MB).
- Change the default password before going live — the site reminds staff until they do.

## 7. API reference

Prefix `/api`. Staff endpoints need `Authorization: Bearer <token>` from `/staff/login`. Every successful staff
write returns `{ ok: true, menu }` with the fresh menu.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/health` | — | Database type + menu version |
| GET | `/menu` | — | Collections, cakes, gallery, order-form settings and add-ons (ETag / 304 supported) |
| POST | `/orders` | — | Bake Room request (multipart, optional `photo`) |
| POST | `/staff/login` | — | `{username,password}` → `{token}` |
| POST | `/staff/forgot-password` · `/staff/reset-password` | — | Email reset flow — either registered e-mail works and the link goes to **both** |
| GET | `/staff/me` | staff | Current username/email |
| POST | `/staff/change-password` | staff | `{currentPassword,newPassword,newUsername?,newEmail?}` |
| PUT | `/categories/:id` | staff | `{tagline,desc,image}` |
| POST | `/products/:catId` | staff | `{n,p,t,img?}` add a cake |
| PUT / DELETE | `/products/:id` | staff | Edit / remove a cake by id (`PUT` also takes `group`) |
| PATCH | `/products/:id` | staff | Quick change: `{available?, desc?, group?}` (the availability switch, description box, notice drop-down) |
| PATCH | `/order-form` | staff | Change only what is sent, e.g. `{form:{groups:[…]}}` (the Order notices popup) |
| POST | `/gallery` | staff | `{image}` add a gallery photo |
| DELETE | `/gallery/:id` | staff | Remove a gallery photo |
| PUT | `/order-form` | staff | `{form,addons}` edit the Customise-Your-Cake wording, style/delivery prices and add-ons |
| POST | `/reset` | staff | Restore the default menu (keeps requests and login) |
| GET | `/orders` | staff | List Bake Room requests |
| GET | `/media/:id` *(no `/api`)* | — | An uploaded photo |

Note: the current Bake Room section sends enquiries through WhatsApp, so no on-site form posts to `/orders`
yet. The endpoint and table are ready if you add one.

## 8. Tests

```bash
cd backend
npm test                                              # SQLite
TEST_DATABASE_URL="postgres://user:pass@host/db" npm test   # PostgreSQL (use a throw-away database!)
npm run test:email                                    # proves the "Forgot password?" e-mail is sent to BOTH addresses (uses a fake local mail server)
```

Starts the real server, exercises login, editing, photos, orders and password reset, then **kills and restarts
the server and checks that every change is still there**.

## Troubleshooting

- **"Changes only show on my phone"** — open `/api/health`. If it errors or shows the wrong database, the site is
  not talking to your database (check `DATABASE_URL`). Staff-mode saves now show a red error instead of
  silently saving locally.
- **First load is slow after idle** — free hosts sleep; the site retries automatically and shows the last known menu meanwhile.
- **Forgot-password e-mail never arrives** — it needs the `SMTP_*` settings (for Gmail: an App Password for the sending account). Check Spam, and `PUBLIC_URL` must be your real address. `npm run test:email` shows the e-mail itself is built and addressed correctly; if that passes, the problem is the SMTP login.
- **Forgot the staff password and no SMTP set up** — request a reset on the login screen and read the link
  from the server logs, or delete the `staff` row and restart to recreate the default login.
