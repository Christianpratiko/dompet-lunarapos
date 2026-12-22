-- Multi-household schema with Google sign-in and money invariants enforced.

create extension if not exists pgcrypto;

-- People allowed to sign in. Rows are created on first successful Google login.
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  google_sub text not null unique,
  email text not null,
  name text,
  picture text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- Opaque server-side sessions; the cookie holds a random token, the DB a hash.
create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  valid_until timestamptz not null
);
create index if not exists sessions_user_idx on sessions(user_id);

-- A household is the shared budget workspace. A user belongs to at most one:
-- either they created it (owner) or joined via an invite (member).
create table if not exists households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Keluarga',
  currency text not null default 'IDR',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists household_members (
  household_id uuid not null references households(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists household_invites (
  token text primary key,
  household_id uuid not null references households(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references users(id) on delete set null
);
create index if not exists household_invites_household_idx on household_invites(household_id);

alter table users add column if not exists active_household_id uuid references households(id) on delete set null;

create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('cash','bank','ewallet','savings')),
  opening_balance numeric(14,2) not null default 0,
  archived bool not null default false
);
alter table accounts add column if not exists household_id uuid references households(id) on delete cascade;

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  group_kind text not null check (group_kind in ('income','fixed','variable','saving')),
  name text not null,
  sort_order int not null default 0,
  archived bool not null default false
);
alter table categories add column if not exists household_id uuid references households(id) on delete cascade;

create table if not exists item_templates (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name text not null,
  category_id uuid references categories(id) on delete set null,
  default_unit_price numeric(14,2),
  active bool not null default true
);
alter table item_templates add column if not exists household_id uuid references households(id) on delete cascade;

create table if not exists budget_months (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  month date not null,
  status text not null default 'open' check (status in ('open','closed'))
);
alter table budget_months add column if not exists household_id uuid references households(id) on delete cascade;

create table if not exists budget_lines (
  id uuid primary key default gen_random_uuid(),
  budget_month_id uuid not null references budget_months(id) on delete cascade,
  category_id uuid not null references categories(id) on delete cascade,
  planned numeric(14,2) not null default 0,
  rollover numeric(14,2) not null default 0,
  unique (budget_month_id, category_id)
);

create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  client_id uuid not null,
  kind text not null check (kind in ('expense','income','transfer','saving')),
  occurred_on date not null,
  amount numeric(14,2) not null check (amount > 0),
  account_id uuid not null references accounts(id),
  counter_account_id uuid references accounts(id),
  category_id uuid references categories(id),
  item_template_id uuid references item_templates(id),
  qty numeric(10,2),
  unit_price numeric(14,2),
  note text,
  created_by text not null default 'me',
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (
    (kind = 'transfer' and counter_account_id is not null and category_id is null)
    or (kind = 'saving' and counter_account_id is not null)
    or (kind in ('expense','income') and counter_account_id is null and category_id is not null)
  )
);
alter table transactions add column if not exists household_id uuid references households(id) on delete cascade;

-- Actuals are derived, never typed in.
create or replace view v_month_spend as
select date_trunc('month', occurred_on)::date as month,
       category_id,
       sum(amount) as actual
from transactions
where deleted_at is null and kind = 'expense'
group by 1,2;

-- Kantong (UI: "Rekening"): a fund with one allocation target. Logs are the
-- source of actuals.
create table if not exists kantongs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name text not null,
  color text not null default '#0071E3',
  sort_order int not null default 0,
  archived bool not null default false,
  created_at timestamptz not null default now()
);
alter table kantongs add column if not exists household_id uuid references households(id) on delete cascade;

create table if not exists kantong_logs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  client_id uuid not null,
  kantong_id uuid not null references kantongs(id) on delete cascade,
  occurred_on date not null,
  amount numeric(14,2) not null check (amount > 0),
  description text not null default '',
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table kantong_logs add column if not exists household_id uuid references households(id) on delete cascade;

-- A kantong's allocation target is planned per month, like budget_lines.
create table if not exists kantong_budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  kantong_id uuid not null references kantongs(id) on delete cascade,
  budget_month_id uuid not null references budget_months(id) on delete cascade,
  allocation numeric(14,2) not null default 0,
  unique (kantong_id, budget_month_id)
);
create index if not exists kantong_budgets_household_idx on kantong_budgets(household_id);

-- One-time backfill for databases created by the old single-household schema.
do $$
declare
  legacy_id uuid;
  first_user uuid;
  legacy_backfill boolean := false;
begin
  select id into first_user from users order by created_at limit 1;

  if exists (select 1 from accounts where household_id is null)
     or exists (select 1 from categories where household_id is null)
     or exists (select 1 from item_templates where household_id is null)
     or exists (select 1 from budget_months where household_id is null)
     or exists (select 1 from transactions where household_id is null)
     or exists (select 1 from kantongs where household_id is null) then
    legacy_backfill := true;
    select id into legacy_id from households order by created_at limit 1;
    if legacy_id is null then
      insert into households (name, created_by) values ('Keluarga', first_user) returning id into legacy_id;
    end if;
    update accounts set household_id = legacy_id where household_id is null;
    update categories set household_id = legacy_id where household_id is null;
    update item_templates set household_id = legacy_id where household_id is null;
    update budget_months set household_id = legacy_id where household_id is null;
    update transactions set household_id = legacy_id where household_id is null;
    update kantongs set household_id = legacy_id where household_id is null;
  end if;

  update kantong_logs kl set household_id = k.household_id
  from kantongs k
  where k.id = kl.kantong_id and kl.household_id is null;

  -- Old single-household users all shared the existing household. Only run
  -- when legacy unscoped data was actually migrated above; a fresh user with
  -- no family is a valid onboarding state and must stay family-less.
  if legacy_backfill and exists (select 1 from users) and not exists (select 1 from household_members) then
    select id into legacy_id from households order by created_at limit 1;
    if legacy_id is null then
      insert into households (name, created_by) values ('Keluarga', first_user) returning id into legacy_id;
    end if;
    insert into household_members (household_id, user_id, role)
    select legacy_id, u.id, case when u.id = first_user then 'owner' else 'member' end
    from users u
    on conflict do nothing;
  end if;

  -- Single-family rule: if a user somehow has multiple memberships, keep the
  -- active household when valid (else the earliest joined) and drop the rest.
  with ranked as (
    select hm.household_id, hm.user_id,
           row_number() over (
             partition by hm.user_id
             order by (hm.household_id = u.active_household_id) desc nulls last,
                      hm.joined_at, hm.household_id
           ) as rn
    from household_members hm join users u on u.id = hm.user_id
  )
  delete from household_members hm
  using ranked r
  where hm.household_id = r.household_id and hm.user_id = r.user_id and r.rn > 1;

  update users u set active_household_id = hm.household_id
  from household_members hm
  where hm.user_id = u.id and u.active_household_id is distinct from hm.household_id;

  -- Orphaned households (from the dedupe above) cannot be joined via invite.
  delete from household_invites i
  where not exists (select 1 from household_members hm where hm.household_id = i.household_id);

  -- Drop completely empty orphaned households (only a zero-balance default
  -- account, no budget data); keep orphaned households that still hold data.
  delete from households h
  where not exists (select 1 from household_members hm where hm.household_id = h.id)
    and not exists (select 1 from categories c where c.household_id = h.id)
    and not exists (select 1 from transactions t where t.household_id = h.id)
    and not exists (select 1 from budget_months bm where bm.household_id = h.id)
    and not exists (select 1 from kantongs k where k.household_id = h.id)
    and not exists (select 1 from kantong_logs kl where kl.household_id = h.id)
    and not exists (select 1 from accounts a
                    where a.household_id = h.id
                      and (a.opening_balance <> 0 or a.name <> 'Tunai'));
end $$;

-- One household per user: create or join, never both / never several.
drop index if exists household_members_user_idx;
create unique index if not exists household_members_single_user_key on household_members(user_id);

alter table accounts alter column household_id set not null;
alter table categories alter column household_id set not null;
alter table item_templates alter column household_id set not null;
alter table budget_months alter column household_id set not null;
alter table transactions alter column household_id set not null;
alter table kantongs alter column household_id set not null;
alter table kantong_logs alter column household_id set not null;

-- Scope formerly-global unique constraints to a household.
alter table budget_months drop constraint if exists budget_months_month_key;
create unique index if not exists budget_months_household_month_key on budget_months(household_id, month);

alter table transactions drop constraint if exists transactions_client_id_key;
create unique index if not exists transactions_household_client_key on transactions(household_id, client_id);

alter table kantong_logs drop constraint if exists kantong_logs_client_id_key;
create unique index if not exists kantong_logs_household_client_key on kantong_logs(household_id, client_id);

create index if not exists accounts_household_idx on accounts(household_id);
create index if not exists categories_household_idx on categories(household_id);
create index if not exists transactions_household_month_idx on transactions(household_id, occurred_on desc);
create index if not exists budget_months_household_idx on budget_months(household_id);
create index if not exists kantongs_household_idx on kantongs(household_id);
create index if not exists kantong_logs_household_month_idx on kantong_logs(household_id, occurred_on desc);

-- "Daftar Barang" mode was removed: a kantong is now always one allocation.
-- Item-mode kantongs move their planned total into budget, so their remaining
-- stays the same; existing logs keep their amounts.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_name = 'kantongs' and column_name = 'mode') then
    if to_regclass('kantong_items') is not null then
      update kantongs k
      set budget = coalesce((
            select sum(ki.qty * ki.unit_price) from kantong_items ki
            where ki.kantong_id = k.id and ki.archived = false
          ), 0)
      where k.mode = 'items';
    end if;
    alter table kantongs drop constraint if exists kantongs_mode_check;
    alter table kantongs drop column mode;
  end if;
  if exists (select 1 from information_schema.columns
             where table_name = 'kantong_logs' and column_name = 'item_id') then
    alter table kantong_logs drop column item_id;
  end if;
  drop table if exists kantong_items;
end $$;

-- Kantong allocation became month-scoped (kantong_budgets). Copy the old
-- household-wide value into every month that already exists, then drop the
-- column so a new month starts from 0 (copy it explicitly with /months/copy).
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_name = 'kantongs' and column_name = 'budget') then
    insert into kantong_budgets (household_id, kantong_id, budget_month_id, allocation)
    select k.household_id, k.id, bm.id, k.budget
    from kantongs k
    join budget_months bm on bm.household_id = k.household_id
    where k.budget <> 0
    on conflict (kantong_id, budget_month_id) do nothing;
    alter table kantongs drop column budget;
  end if;
end $$;
