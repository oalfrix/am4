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
