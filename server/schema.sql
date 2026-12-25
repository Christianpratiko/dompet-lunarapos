-- Multi-household schema with Google sign-in and money invariants enforced.

create extension if not exists pgcrypto;

-- The retired kantong tables are not declared: a database that still has them
-- is migrated at the end of this file, which drops them afterwards.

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
  created_at timestamptz not null default now()
);
-- Day of the month the household's budget period starts (clamped to month length).
alter table households add column if not exists cycle_start_day int not null default 1;

create table if not exists household_members (
  household_id uuid not null references households(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'editor' check (role in ('owner', 'editor', 'viewer')),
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
  accepted_by uuid references users(id) on delete set null,
  role text not null default 'editor' check (role in ('editor', 'viewer'))
);
create index if not exists household_invites_household_idx on household_invites(household_id);

alter table users add column if not exists active_household_id uuid references households(id) on delete set null;

-- Roles were refined from owner/member to owner/editor/viewer: old members can edit data.
alter table household_members drop constraint if exists household_members_role_check;
update household_members set role = 'editor' where role = 'member';
alter table household_members alter column role set default 'editor';
alter table household_members add constraint household_members_role_check
  check (role in ('owner', 'editor', 'viewer'));
alter table household_invites add column if not exists role text not null default 'editor';
alter table household_invites drop constraint if exists household_invites_role_check;
alter table household_invites add constraint household_invites_role_check
  check (role in ('editor', 'viewer'));

create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('cash','bank','ewallet','savings')),
  color text,
  archived bool not null default false
);
alter table accounts add column if not exists household_id uuid references households(id) on delete cascade;
alter table accounts add column if not exists color text;
-- Preferred account for new transactions, per user (accounts are shared by the household).
alter table users add column if not exists default_account_id uuid references accounts(id) on delete set null;

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  group_kind text not null check (group_kind in ('income','fixed','variable')),
  name text not null,
  sort_order int not null default 0,
  archived bool not null default false
);
alter table categories add column if not exists household_id uuid references households(id) on delete cascade;

create table if not exists budget_months (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  month date not null
);
alter table budget_months add column if not exists household_id uuid references households(id) on delete cascade;

create table if not exists budget_lines (
  id uuid primary key default gen_random_uuid(),
  budget_month_id uuid not null references budget_months(id) on delete cascade,
  category_id uuid not null references categories(id) on delete cascade,
  planned numeric(14,2) not null default 0,
  unique (budget_month_id, category_id)
);

create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  client_id uuid not null,
  occurred_on date not null,
  amount numeric(14,2) not null check (amount > 0),
  account_id uuid not null references accounts(id),
  category_id uuid references categories(id),
  note text,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table transactions add column if not exists household_id uuid references households(id) on delete cascade;
alter table transactions add column if not exists created_by uuid references users(id) on delete set null;
alter table transactions add column if not exists edited_by uuid references users(id) on delete set null;
alter table transactions add column if not exists deleted_by uuid references users(id) on delete set null;
alter table transactions add column if not exists created_at timestamptz not null default now();
alter table transactions add column if not exists edited_at timestamptz;

-- Accounts are the monthly envelopes (kantong was retired): a per-month
-- allocation for each account, like budget_lines for categories.
create table if not exists account_budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  budget_month_id uuid not null references budget_months(id) on delete cascade,
  allocation numeric(14,2) not null default 0,
  unique (account_id, budget_month_id)
);
create index if not exists account_budgets_household_idx on account_budgets(household_id);
-- True once the user explicitly sets this account's allocation for the month;
-- until then the default account follows the month's planned income.
alter table account_budgets add column if not exists manual boolean not null default false;

-- One-time backfill for databases created by the old single-household schema.
do $$
declare
  legacy_id uuid;
  first_user uuid;
  legacy_backfill boolean := false;
  kantong_unscoped boolean := false;
begin
  select id into first_user from users order by created_at limit 1;

  -- The kantong tables may be gone: reference them only through dynamic SQL,
  -- which is parsed at execution time, unlike a plain statement in an IF.
  if to_regclass('kantongs') is not null then
    execute 'select exists (select 1 from kantongs where household_id is null)' into kantong_unscoped;
  end if;

  if exists (select 1 from accounts where household_id is null)
     or exists (select 1 from categories where household_id is null)
     or exists (select 1 from budget_months where household_id is null)
     or exists (select 1 from transactions where household_id is null)
     or kantong_unscoped then
    legacy_backfill := true;
    select id into legacy_id from households order by created_at limit 1;
    if legacy_id is null then
      insert into households (name) values ('Keluarga') returning id into legacy_id;
    end if;
    update accounts set household_id = legacy_id where household_id is null;
    update categories set household_id = legacy_id where household_id is null;
    update budget_months set household_id = legacy_id where household_id is null;
    update transactions set household_id = legacy_id where household_id is null;
    if to_regclass('kantongs') is not null then
      execute 'update kantongs set household_id = $1 where household_id is null' using legacy_id;
    end if;
  end if;

  if to_regclass('kantongs') is not null and to_regclass('kantong_logs') is not null then
    execute $q$
      update kantong_logs kl set household_id = k.household_id
      from kantongs k
      where k.id = kl.kantong_id and kl.household_id is null
    $q$;
  end if;

  -- Old single-household users all shared the existing household. Only run
  -- when legacy unscoped data was actually migrated above; a fresh user with
  -- no family is a valid onboarding state and must stay family-less.
  if legacy_backfill and exists (select 1 from users) and not exists (select 1 from household_members) then
    select id into legacy_id from households order by created_at limit 1;
    if legacy_id is null then
      insert into households (name) values ('Keluarga') returning id into legacy_id;
    end if;
    insert into household_members (household_id, user_id, role)
    select legacy_id, u.id, case when u.id = first_user then 'owner' else 'editor' end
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
    and not exists (select 1 from accounts a
                    where a.household_id = h.id and a.name <> 'Tunai');
end $$;

-- One household per user: create or join, never both / never several.
drop index if exists household_members_user_idx;
create unique index if not exists household_members_single_user_key on household_members(user_id);

alter table accounts alter column household_id set not null;
alter table categories alter column household_id set not null;
alter table budget_months alter column household_id set not null;
alter table transactions alter column household_id set not null;

-- Scope formerly-global unique constraints to a household.
alter table budget_months drop constraint if exists budget_months_month_key;
create unique index if not exists budget_months_household_month_key on budget_months(household_id, month);

alter table transactions drop constraint if exists transactions_client_id_key;
create unique index if not exists transactions_household_client_key on transactions(household_id, client_id);

create index if not exists accounts_household_idx on accounts(household_id);
create index if not exists categories_household_idx on categories(household_id);
create index if not exists transactions_household_month_idx on transactions(household_id, occurred_on desc);
create index if not exists transactions_created_by_idx on transactions(created_by) where created_by is not null;
create index if not exists transactions_account_idx on transactions(account_id);
create index if not exists transactions_category_idx on transactions(category_id);
create index if not exists budget_lines_category_idx on budget_lines(category_id);
create index if not exists budget_months_household_idx on budget_months(household_id);

-- Kantong was retired: accounts are the monthly envelopes now. Each active
-- kantong becomes an account keeping its name; its month allocations move to
-- account_budgets and its logs become real expense transactions on it.
-- Idempotent: logs already converted have a transaction with the same client_id.
do $$
declare
  k record;
  new_account uuid;
begin
  if to_regclass('kantongs') is null or to_regclass('kantong_logs') is null or to_regclass('kantong_budgets') is null then
    drop table if exists kantong_budgets;
    drop table if exists kantong_logs;
    drop table if exists kantongs;
    return;
  end if;
  for k in select * from kantongs where archived = false loop
    select a.id into new_account
    from accounts a
    where a.household_id = k.household_id and a.name = k.name
    order by a.archived, a.id
    limit 1;
    if new_account is null then
      insert into accounts (household_id, name, kind)
      values (k.household_id, k.name, 'cash')
      returning id into new_account;
    end if;

    insert into account_budgets (household_id, account_id, budget_month_id, allocation)
    select kb.household_id, new_account, kb.budget_month_id, kb.allocation
    from kantong_budgets kb
    where kb.kantong_id = k.id
    on conflict (account_id, budget_month_id) do update set allocation = excluded.allocation;

    insert into transactions (household_id, client_id, occurred_on, amount, account_id, note)
    select kl.household_id, kl.client_id, kl.occurred_on, kl.amount, new_account, kl.description
    from kantong_logs kl
    where kl.kantong_id = k.id and kl.deleted_at is null
    on conflict (household_id, client_id) do nothing;
  end loop;

  -- Logs booked straight to an account without a kantong.
  insert into transactions (household_id, client_id, occurred_on, amount, account_id, note)
  select kl.household_id, kl.client_id, kl.occurred_on, kl.amount, kl.account_id, kl.description
  from kantong_logs kl
  where kl.deleted_at is null and kl.account_id is not null
  on conflict (household_id, client_id) do nothing;
end $$;

-- Their rows now live in accounts/account_budgets/transactions.
drop table if exists kantong_budgets;
drop table if exists kantong_logs;
drop table if exists kantongs;

-- Retired features: item templates, plan rollover, month status and the
-- unused spend view. Everything the app renders is derived from transactions
-- and the planned/allocation columns in code.
alter table transactions drop column if exists item_template_id;
alter table transactions drop column if exists qty;
alter table transactions drop column if exists unit_price;
drop table if exists item_templates;
alter table budget_lines drop column if exists rollover;
alter table budget_months drop column if exists status;
drop view if exists v_month_spend;

-- Retired model: every transaction is an expense. Older databases may still
-- hold income/transfer/saving rows from the kantong era; they were never
-- created by the current UI. Soft-delete them first (kept for audit, never
-- counted) before dropping the kind/counter columns and their checks.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = current_schema() and table_name = 'transactions' and column_name = 'kind'
  ) then
    update transactions set deleted_at = now() where kind <> 'expense' and deleted_at is null;
  end if;
end $$;
alter table transactions drop column if exists kind;
alter table transactions drop column if exists counter_account_id;

-- Category groups are income / fixed / variable; fold any stray 'saving'
-- category into variable before tightening the check constraint.
update categories set group_kind = 'variable' where group_kind = 'saving';
alter table categories drop constraint if exists categories_group_kind_check;
alter table categories add constraint categories_group_kind_check
  check (group_kind in ('income','fixed','variable'));

-- Unused columns: currency was always IDR, opening_balance was never part of
-- the month balance, and households.created_by was never read.
alter table households drop column if exists currency;
alter table households drop column if exists created_by;
alter table accounts drop column if exists opening_balance;
