create or replace function public.save_pluggy_statement(
  p_account text, p_item text, p_balance numeric, p_updated timestamptz,
  p_synced timestamptz, p_entries jsonb
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  fresh text[];
  movement public.pluggy_entries%rowtype;
  merchant text;
  learned uuid;
  target uuid;
  known boolean := exists(select 1 from public.pluggy_accounts
    where user_id=owner_id and account_id=p_account and item_id=p_item);
begin
  insert into public.pluggy_accounts as a
    (user_id, account_id, item_id, balance, updated_at, synced_at)
  values (owner_id, p_account, p_item, p_balance, p_updated, p_synced)
  on conflict (user_id, account_id) do update set
    item_id = excluded.item_id, balance = excluded.balance,
    updated_at = excluded.updated_at, synced_at = excluded.synced_at
  where a.synced_at < excluded.synced_at;
  if not found then return; end if;

  if known then
    select array_agg(e."externalId") into fresh
    from jsonb_to_recordset(p_entries) as e("externalId" text)
    where not exists (select 1 from public.pluggy_entries x
      where x.user_id = owner_id and x.account_id = p_account and x.external_id = e."externalId");
  end if;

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

  -- Apenas a primeira aparição de cada ID após o primeiro extrato desta conta.
  for movement in
    select e.* from public.pluggy_entries e
    where e.user_id = owner_id and e.account_id = p_account and e.seen_at = p_synced
      and e.external_id = any(fresh) and e.decision is null
      and (e.direction = 'out' or e.is_pix)
      and e.description !~* '(fatura|estorno|devolu|reembolso|mesma titularidade|entre contas|conta pr[oó]pria|aplica[çc][aã]o|resgate|investimento|pagamento.*cart[aã]o)'
    order by e.date, e.id
  loop
    -- Uma correspondência possível nunca conclui um lançamento manual sozinha.
    if exists (
      select 1 from public.transactions t
      where t.user_id = owner_id and t.direction = movement.direction
        and t.amount = movement.amount and t.date between movement.date - 31 and movement.date + 31
        and not exists (select 1 from public.pluggy_entries x
          where x.user_id = owner_id and x.transaction_id = t.id)
    ) or exists (
      select 1 from public.pluggy_entries x
      where x.user_id = owner_id and x.account_id <> p_account and x.date = movement.date
        and x.amount = movement.amount and x.direction = movement.direction
        and lower(x.description) = lower(movement.description)
    ) then continue; end if;

    -- A descrição original do banco sobrevive à edição do lançamento pelo titular.
    merchant := lower(regexp_replace(btrim(movement.description), '[[:space:]]+', ' ', 'g'));
    learned := null;
    if merchant !~ '^(pix|transfer[eê]ncia|compra|pagamento|d[eé]bito|cr[eé]dito|enviado|recebido|via|no| |-|:)+$' then
      select c.id into learned
      from public.pluggy_entries x
      join public.transactions t on t.id = x.transaction_id and t.user_id = owner_id
      join public.categories c on c.id = t.category_id and c.user_id = owner_id
      where x.user_id = owner_id and x.direction = movement.direction
        and lower(regexp_replace(btrim(x.description), '[[:space:]]+', ' ', 'g')) = merchant
        and c.kind in ('both',case when movement.direction='out' then 'expense' else 'income' end)
      order by t.created_at desc, t.id limit 1;
    end if;
    insert into public.transactions(user_id,date,description,amount,direction,type,status,category_id)
    values(owner_id,movement.date,movement.description,movement.amount,movement.direction,
      case when movement.direction='out' then 'diaria' else 'prevista' end,'concluido',learned)
    returning id into target;
    update public.pluggy_entries set decision='import', transaction_id=target
    where user_id=owner_id and id=movement.id;
  end loop;
end;
$$;
