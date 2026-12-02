# Nexus Arcade

A responsive digital game store: searchable/sortable catalog, game detail
popups with specs and add-to-cart, an admin panel for managing games and
offers, and PesaPal checkout (via your Central Payment API) priced in
KES, UGX, TZS, MWK, RWF, ZMW and ZiG (Zimbabwe).

```
gamehub/
├── index.html              storefront
├── css/style.css           all styles (storefront + admin)
├── js/
│   ├── supabase-client.js  Supabase project URL + anon key
│   ├── countries.js        country / currency list + display rates
│   └── app.js               catalog, search, sort, cart, checkout
├── admin/
│   ├── index.html           admin login + dashboard
│   └── admin.js             auth gate, game CRUD, order status
├── netlify/functions/
│   └── create-payment.js    re-prices the cart server-side and calls
│                             the Central Payment API
├── netlify.toml
├── supabase/schema.sql      tables + Row Level Security policies
└── .env.example
```

## 1. Create the Supabase project

1. Create a new project at supabase.com.
2. Open the SQL editor and run `supabase/schema.sql`.
3. In **Project settings → API**, copy the **Project URL**, the
   **anon public key**, and the **service_role key** (keep the last one
   secret — it never goes in frontend code).
4. In **Authentication → Users**, create one user per admin (email +
   password). Then insert a matching row into `admins`:
   ```sql
   insert into public.admins (user_id)
   values ('paste-the-user-uuid-here');
   ```
5. The schema creates a public `game-covers` Storage bucket. Cover-image
   downloads are public for the storefront; uploads, replacements and
   deletions are restricted by Storage RLS to accounts in `admins`.
   If you already ran an earlier version of the schema, run only the
   `game cover storage` section in `supabase/schema.sql`.

## 2. Wire up the frontend

Edit `js/supabase-client.js`:
```js
const SUPABASE_URL = 'https://your-project-ref.supabase.co';
const SUPABASE_ANON_KEY = 'your-anon-key';
```

Edit the social links and WhatsApp/Telegram numbers in `index.html`
(search for `wa.me`, `t.me`, `facebook.com`, etc. — there are two
WhatsApp/Telegram spots: the footer and the floating buttons).

## 3. Deploy

- Push this folder to a GitHub repo.
- In Netlify: **Add new site → Import an existing project**, point it
  at the repo. Build command: none needed, publish directory `.`.
- In **Site configuration → Environment variables**, add the four
  variables from `.env.example` with your real values:
  `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `MERCHANT_API_KEY`,
  `CENTRAL_API_URL`.
- Deploy. The storefront is at `/`, the admin panel at `/admin/`.

## 4. Add games

Sign in at `/admin/` with an account you added to the `admins` table.
For each game set a title, category, platform, cover image URL or upload
a JPEG, PNG, WebP, AVIF or GIF cover image (up to 5 MB),
description, base price in **KES**, and spec rows (Genre, Release
date, Requirements, whatever you need — add or remove rows freely).
Flip **Free game** for giveaways, or **On offer** plus a discount % to
run a sale; the storefront shows the FREE / -X% badge and strikes
through the old price automatically.

## 5. Payments

Checkout always re-prices the cart on the server from the live
Supabase data — so a shopper can never alter a price from the browser.
Orders are written to the `orders` table as `PENDING`, then the
Central Payment API opens a PesaPal checkout session and the shopper
is redirected there. PesaPal/your Central API does not push status
changes back to this site automatically, so **confirm each order in
the Orders tab of `/admin/`** (cross-check against your PesaPal /
merchant dashboard) before you mark it `COMPLETED` and fulfil it.

### Currencies

`js/countries.js` and `netlify/functions/create-payment.js` both ship
with placeholder KES exchange rates for Uganda, Tanzania, Malawi,
Rwanda, Zambia and Zimbabwe — good enough to launch with, but you
should confirm with your Central Payment API / PesaPal merchant
account exactly which currencies it can settle, and keep the rates
current (or swap them for a live FX API call inside the function).

## Security notes baked in

- The Supabase **anon key** is the only credential in frontend code —
  it can only do what the RLS policies in `schema.sql` allow (read
  games, nothing else as an anonymous visitor).
- The **service_role key** and **merchant API key** live only in
  Netlify's environment variables and are used only inside
  `netlify/functions/create-payment.js`, which runs on the server.
- The admin panel's write access to `games`/`orders` is gated by the
  `admins` allow-list table, checked by RLS on every request — not
  just by hiding the UI.
