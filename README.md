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
   `game cover storage` section in `supabase/schema.sql`. If the storefront
   reports a table permission error, also run the `API table privileges`
   section.

### Full schema SQL (copy/paste)

This is the same schema as [`supabase/schema.sql`](supabase/schema.sql).
Run it in the Supabase SQL editor for a new project.

```sql
-- ============================================================
-- Nexus Arcade — Supabase schema
-- Run this once in the Supabase SQL editor for a new project.
-- ============================================================

-- ---------- games ----------
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text,
  description text,
  cover_image_url text,
  category text,
  platform text,
  base_price numeric not null default 0,      -- stored in KES
  is_free boolean not null default false,
  is_on_offer boolean not null default false,
  discount_percentage numeric not null default 0 check (discount_percentage >= 0 and discount_percentage <= 95),
  specs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.games enable row level security;

-- Anyone (including anonymous shoppers) can read the catalog.
create policy "games are publicly readable"
  on public.games for select
  using (true);

-- ---------- admins allow-list ----------
-- Add a row here (user_id = the Supabase Auth user's id) for every
-- person who should be able to manage the catalog from /admin.
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

create policy "admins can read their own allow-list row"
  on public.admins for select
  using (auth.uid() = user_id);

-- Only allow-listed admins may write to the catalog.
create policy "admins can insert games"
  on public.games for insert
  with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));

create policy "admins can update games"
  on public.games for update
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

create policy "admins can delete games"
  on public.games for delete
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

-- ---------- game cover storage ----------
-- Public URLs are used by the storefront; only allow-listed admins can mutate objects.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'game-covers',
  'game-covers',
  true,
  5242880,
  array['image/jpeg','image/png','image/webp','image/avif','image/gif']
)
on conflict (id) do update set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "anyone can read game covers"
  on storage.objects for select
  using (bucket_id = 'game-covers');

create policy "admins can upload game covers"
  on storage.objects for insert
  with check (
    bucket_id = 'game-covers'
    and exists (select 1 from public.admins a where a.user_id = auth.uid())
  );

create policy "admins can update game covers"
  on storage.objects for update
  using (
    bucket_id = 'game-covers'
    and exists (select 1 from public.admins a where a.user_id = auth.uid())
  )
  with check (
    bucket_id = 'game-covers'
    and exists (select 1 from public.admins a where a.user_id = auth.uid())
  );

create policy "admins can delete game covers"
  on storage.objects for delete
  using (
    bucket_id = 'game-covers'
    and exists (select 1 from public.admins a where a.user_id = auth.uid())
  );

-- ---------- orders ----------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_id text not null unique,
  items jsonb not null,
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  country text,
  currency text not null,
  amount numeric not null,
  status text not null default 'PENDING' check (status in ('PENDING','COMPLETED','FAILED','REVERSED','INVALID')),
  payment_id text,
  order_tracking_id text,
  merchant_reference text,
  checkout_url text,
  created_at timestamptz not null default now()
);

alter table public.orders enable row level security;

-- Orders are written only by the Netlify function, using the
-- service_role key, which bypasses RLS entirely — so no public
-- insert policy is defined here on purpose.

-- Only admins can read or update orders (e.g. to confirm a payment
-- after checking the PesaPal / merchant dashboard).
create policy "admins can read orders"
  on public.orders for select
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

create policy "admins can update orders"
  on public.orders for update
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

-- ---------- API table privileges ----------
-- Table grants let PostgREST access the tables; RLS above limits each role's rows/actions.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.games to anon, authenticated, service_role;
grant insert, update, delete on public.games to authenticated;
grant select on public.admins to authenticated;
grant select, update on public.orders to authenticated;
grant select, insert, update on public.orders to service_role;

-- ---------- helpful indexes ----------
create index if not exists games_category_idx on public.games (category);
create index if not exists orders_status_idx on public.orders (status);
create index if not exists orders_order_id_idx on public.orders (order_id);
```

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
