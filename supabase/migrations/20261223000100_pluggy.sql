-- Extrato separado do orçamento. Somente lançamentos revisados entram em transactions.
create table if not exists public.pluggy_accounts (
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id text not null,
  item_id text not null,
  balance numeric(14,2) not null,
  updated_at timestamptz,
  synced_at timestamptz not null,
  primary key (user_id, account_id)
);

create table if not exists public.pluggy_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_id text not null,
  external_id text not null,
  date date not null,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  direction text not null check (direction in ('in', 'out')),
  is_pix boolean not null,
  seen_at timestamptz not null,
  decision text check (decision in ('import', 'link', 'ignore')),
  transaction_id uuid references public.transactions(id) on delete set null,
  foreign key (user_id, account_id) references public.pluggy_accounts on delete cascade,
  unique (user_id, account_id, external_id),
  unique (user_id, transaction_id)
);
create index if not exists pluggy_entries_snapshot_idx
  on public.pluggy_entries(user_id, account_id, seen_at, date desc, id);

alter table public.pluggy_accounts enable row level security;
alter table public.pluggy_entries enable row level security;
revoke all on public.pluggy_accounts, public.pluggy_entries from public, anon, authenticated;
grant select, insert, update on public.pluggy_accounts, public.pluggy_entries to authenticated;

drop policy if exists own_account on public.pluggy_accounts;
create policy own_account on public.pluggy_accounts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists own_entries on public.pluggy_entries;
create policy own_entries on public.pluggy_entries for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (transaction_id is null or exists (
    select 1 from public.transactions t
    where t.id = transaction_id and t.user_id = (select auth.uid())
  )));

-- A gravação de uma leitura completa é atômica. A decisão do usuário sobrevive
-- à próxima leitura e à recriação de faturas pelo sincronizador de cartões.
create or replace function public.save_pluggy_statement(
  p_account text, p_item text, p_balance numeric, p_updated timestamptz,
  p_synced timestamptz, p_entries jsonb
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  insert into public.pluggy_accounts as a
    (user_id, account_id, item_id, balance, updated_at, synced_at)
  values (owner_id, p_account, p_item, p_balance, p_updated, p_synced)
  on conflict (user_id, account_id) do update set
    item_id = excluded.item_id, balance = excluded.balance,
    updated_at = excluded.updated_at, synced_at = excluded.synced_at
  where a.synced_at < excluded.synced_at;
  if not found then return; end if;

  insert into public.pluggy_entries
    (user_id, account_id, external_id, date, description, amount, direction, is_pix, seen_at)
  select owner_id, p_account, e."externalId", e.date, e.description,
         e.amount, e.direction, e."isPix", p_synced
  from jsonb_to_recordset(p_entries) as e(
    "externalId" text, date date, description text, amount numeric, direction text, "isPix" boolean
  )
  on conflict (user_id, account_id, external_id) do update set
    seen_at = excluded.seen_at, date = excluded.date, description = excluded.description,
    amount = excluded.amount, direction = excluded.direction, is_pix = excluded.is_pix;
end;
$$;

create or replace function public.review_pluggy_entry(
  p_entry uuid, p_seen timestamptz, p_action text, p_target uuid default null,
  p_type text default 'prevista', p_category uuid default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  entry public.pluggy_entries%rowtype;
  target uuid;
begin
  select e.* into entry
  from public.pluggy_entries e join public.pluggy_accounts a using (user_id, account_id)
  where e.id = p_entry and e.user_id = auth.uid()
    and e.seen_at = p_seen and a.synced_at = p_seen
  for update of e;

  if not found or entry.decision is not null and
    not (entry.decision = 'ignore' and p_action = 'restore') then
    raise exception 'stale_entry';
  end if;

  if p_action = 'import' then
    if p_category is not null and not exists (
      select 1 from public.categories where id = p_category and user_id = auth.uid()
        and kind in ('both', case when entry.direction = 'in' then 'income' else 'expense' end)
    ) then raise exception 'invalid_category'; end if;
    insert into public.transactions
      (user_id, date, description, amount, direction, category_id, type, status)
    values (auth.uid(), entry.date, entry.description, entry.amount, entry.direction,
            p_category, p_type, 'concluido')
    returning id into target;
  elsif p_action = 'link' then
    -- Preserva descrição, data, categoria, recorrência e vínculo com a fatura.
    update public.transactions set status = 'concluido'
    where id = p_target and user_id = auth.uid() and amount = entry.amount
      and direction = entry.direction and abs(date - entry.date) <= 31
    returning id into target;
    if not found then raise exception 'invalid_target'; end if;
  elsif p_action = 'restore' and entry.decision = 'ignore' then
    p_action := null;
  elsif p_action is distinct from 'ignore' then
    raise exception 'invalid_action';
  end if;

  update public.pluggy_entries set decision = p_action, transaction_id = target
  where id = entry.id;
end;
$$;

revoke all on function public.save_pluggy_statement(text,text,numeric,timestamptz,timestamptz,jsonb),
  public.review_pluggy_entry(uuid,timestamptz,text,uuid,text,uuid) from public, anon;
grant execute on function public.save_pluggy_statement(text,text,numeric,timestamptz,timestamptz,jsonb),
  public.review_pluggy_entry(uuid,timestamptz,text,uuid,text,uuid) to authenticated;
