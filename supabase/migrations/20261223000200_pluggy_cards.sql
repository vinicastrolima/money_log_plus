-- C6. Uma compra representa o plano inteiro, mesmo com várias linhas bancárias.
-- As tabelas são exclusivas do titular. Excluir a compra não libera a reimportação.
create table if not exists public.pluggy_card_accounts (
  user_id uuid not null references auth.users on delete cascade,
  item_id text not null,
  account_id text,
  credit_card_id uuid references public.credit_cards on delete set null,
  synced_at timestamptz not null,
  updated_at timestamptz,
  status text not null check (status in ('ok','unavailable','unmapped')),
  primary key (user_id,item_id)
);

create table if not exists public.pluggy_card_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  item_id text not null,
  account_id text not null,
  credit_card_id uuid references public.credit_cards on delete set null,
  external_id text not null check (external_id <> ''),
  provider_id text,
  date date not null,
  reported_on date not null,
  description text not null,
  merchant text not null,
  amount numeric(14,2) not null check (amount > 0),
  total_amount numeric(14,2) check (total_amount > 0),
  installments int not null check (installments > 0),
  installment int not null check (installment > 0),
  status text not null check (status in ('PENDING','POSTED')),
  decision text check (decision in ('import','link','ignore')),
  reason text,
  purchase_id uuid references public.card_purchases on delete set null,
  notify boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id,item_id,account_id,external_id)
);
create index if not exists pluggy_cards_provider on public.pluggy_card_entries
  (user_id,item_id,account_id,provider_id,installment) where provider_id is not null;
create index if not exists pluggy_cards_feed on public.pluggy_card_entries
  (user_id,item_id,account_id,reported_on desc);
create index if not exists pluggy_cards_purchase on public.pluggy_card_entries (purchase_id);
create index if not exists pluggy_cards_merchant on public.pluggy_card_entries (user_id,merchant);
create index if not exists pluggy_cards_push on public.pluggy_card_entries
  (user_id,item_id,created_at desc) where notify;

alter table public.pluggy_card_accounts enable row level security;
alter table public.pluggy_card_entries enable row level security;
drop policy if exists own_card_account on public.pluggy_card_accounts;
create policy own_card_account on public.pluggy_card_accounts to authenticated
using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid()) and (credit_card_id is null or exists (
    select from public.credit_cards c where c.user_id = (select auth.uid()) and c.id = credit_card_id
  ))
);
drop policy if exists own_card_entry on public.pluggy_card_entries;
create policy own_card_entry on public.pluggy_card_entries to authenticated
using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid()) and (credit_card_id is null or exists (
    select from public.credit_cards c where c.user_id = (select auth.uid()) and c.id = credit_card_id
  )) and (purchase_id is null or exists (
    select from public.card_purchases p where p.user_id = (select auth.uid()) and p.id = purchase_id
      and p.credit_card_id = pluggy_card_entries.credit_card_id
  ))
);
revoke all on public.pluggy_card_accounts, public.pluggy_card_entries from public, anon, authenticated;
grant select,insert,update on public.pluggy_card_accounts, public.pluggy_card_entries to authenticated;

-- Mesmas regras de fechamento e vencimento de src/lib/cards.ts. Normaliza dias 29 a 31.
create or replace function public.card_due(p_date date, p_due int, p_close int, p_payment boolean, p_offset int)
returns date language sql immutable strict security invoker set search_path = '' as $$
  with base as (
    select date_trunc('month', p_date::timestamp)::date as first_day
  ), cycle as (
    select first_day, least(first_day+p_close-1, (first_day+interval '1 month')::date-1) as closing
    from base
  ), period as (
    select (first_day + make_interval(months => p_offset + (p_close >= p_due)::int +
      case when p_payment then -(p_date < closing)::int else (p_date > closing)::int end))::date as m
    from cycle
  )
  select least(m+p_due-1,(m+interval '1 month')::date-1) from period
$$;

-- Recalcula dentro da transação da compra. Não apaga pagamentos nem recria seus vínculos.
create or replace function public.refresh_card_invoices(p_card uuid, p_prune boolean default false)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  card public.credit_cards%rowtype;
  closing int;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  cat uuid;
  line record;
begin
  select * into strict card from public.credit_cards where id=p_card and user_id=owner_id for no key update;
  closing := coalesce(card.closing_day, ((card.due_day + 23) % 31) + 1);
  select id into cat from public.categories where user_id=owner_id and name='Cartão' and kind <> 'income'
    order by created_at limit 1;
  for line in
    with parts as (
      select public.card_due(p.purchase_date,card.due_day,closing,false,i) as due,
        case when i=p.installments-1
          then p.total_amount - trunc(p.total_amount/p.installments,2)*i
          else trunc(p.total_amount/p.installments,2) end as amount
      from public.card_purchases p cross join lateral generate_series(0,p.installments-1) i
      where p.user_id=owner_id and p.credit_card_id=p_card
      union all
      select public.card_due(s.start_date,card.due_day,closing,false,i),s.amount
      from public.card_subscriptions s cross join generate_series(0,35) i
      where s.active and s.user_id=owner_id and s.credit_card_id=p_card
      union all
      select a.invoice_due_date,-a.amount from public.card_invoice_prepayments a
      where a.user_id=owner_id and a.credit_card_id=p_card
    ), totals as (
      select due, greatest(0,sum(amount)) as amount from parts where due>=today group by due
    ), scheduled as (
      select t.id,t.status,t.amount as current_amount,
        case when extract(day from t.date)=least(card.due_day,
            extract(day from date_trunc('month',t.date::timestamp)+interval '1 month - 1 day'))
          then t.date else public.card_due(t.date,card.due_day,closing,true,0) end as due
      from public.transactions t where t.user_id=owner_id and t.credit_card_id=p_card and t.direction='out'
    )
    select due,totals.amount,scheduled.id,scheduled.status,scheduled.current_amount,
      count(scheduled.id) over (partition by due) as existing
    from totals full join scheduled using (due) where due>=today
  loop
    -- Não alterar fatura quitada, com pagamentos ambíguos ou data anterior a hoje.
    if line.status='concluido' or line.existing>1 then continue; end if;
    if line.amount>0 then
      if line.id is null then
        insert into public.transactions(user_id,date,description,amount,direction,category_id,type,status,credit_card_id)
          values(owner_id,line.due,card.name,line.amount,'out',cat,'prevista','pendente',p_card);
      elsif line.current_amount <> line.amount or p_prune then
        update public.transactions set amount=line.amount,description=card.name
          where id=line.id and user_id=owner_id and status<>'concluido';
      end if;
    elsif p_prune and line.id is not null then
      delete from public.transactions t where t.id=line.id and t.user_id=owner_id and t.status<>'concluido'
        and not exists(select from public.pluggy_entries e where e.user_id=owner_id and e.transaction_id=t.id);
    end if;
  end loop;
end;
$$;

-- Serializa consultas do mesmo titular e revisões, inclusive timer + webhook.
create or replace function public.save_pluggy_card(
  p_item text, p_account text, p_card uuid, p_updated timestamptz, p_synced timestamptz, p_entries jsonb
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  local_id uuid;
  prior public.pluggy_card_accounts%rowtype;
  entry public.pluggy_card_entries%rowtype;
  card_status text;
  movement record;
  original date;
  merchant_key text;
  expected numeric;
  learned uuid;
  target uuid;
  why text;
  outcome text;
  fresh boolean;
  affected boolean := false;
  today date := (p_synced at time zone 'America/Sao_Paulo')::date;
begin
  if owner_id is null or jsonb_typeof(p_entries) is distinct from 'array' then raise exception 'invalid_input'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,7));
  select * into prior from public.pluggy_card_accounts where user_id=owner_id and item_id=p_item;
  if prior.synced_at >= p_synced then return prior.status; end if;
  select case when count(*)=1 then (array_agg(c.id))[1] end into local_id
  from public.credit_cards c where c.user_id=owner_id and
    (case when p_card is null then lower(regexp_replace(c.name,'[[:space:]]','','g')) in ('c6','c6bank')
          else c.id=p_card end);
  card_status := case when p_account is null then 'unavailable' when local_id is null then 'unmapped' else 'ok' end;
  insert into public.pluggy_card_accounts(user_id,item_id,account_id,credit_card_id,synced_at,updated_at,status)
    values(owner_id,p_item,p_account,local_id,p_synced,p_updated,card_status)
  on conflict (user_id,item_id) do update set account_id=excluded.account_id,credit_card_id=excluded.credit_card_id,
    synced_at=excluded.synced_at,updated_at=excluded.updated_at,status=excluded.status;
  if card_status <> 'ok' then return card_status; end if;
  perform 1 from public.credit_cards where id=local_id and user_id=owner_id for update;

  for movement in
    select * from jsonb_to_recordset(p_entries) as m(
      "externalId" text, "providerId" text, date date, "purchaseDate" date,
      description text, merchant text, amount numeric, "totalAmount" numeric,
      installment int, installments int, status text, uncertain boolean
    ) order by m.date, m.installment, m."externalId"
  loop
    original := coalesce(movement."purchaseDate",movement.date);
    merchant_key := lower(regexp_replace(btrim(movement.merchant),'[[:space:]]+',' ','g'));
    expected := coalesce(movement."totalAmount",movement.amount*movement.installments);
    -- O ID bancário pode sobreviver à troca do ID da Pluggy entre autorização e liquidação.
    select * into entry from public.pluggy_card_entries e
      where e.user_id=owner_id and e.item_id=p_item and e.account_id=p_account
        and (e.external_id=movement."externalId" or
          (e.provider_id=movement."providerId" and e.installment=movement.installment))
      order by (e.external_id=movement."externalId") desc limit 1;
    if found then
      if entry.status='POSTED' and movement.status='PENDING' then continue; end if;
      if (entry.status,entry.amount,entry.total_amount,entry.installments,entry.installment,
          entry.description,entry.reported_on,entry.date,entry.provider_id) is distinct from
         (movement.status,movement.amount,movement."totalAmount",movement.installments,movement.installment,
          movement.description,movement.date,original,coalesce(movement."providerId",entry.provider_id)) then
        update public.pluggy_card_entries set status=movement.status,reported_on=movement.date,
          provider_id=coalesce(movement."providerId",entry.provider_id),
          amount=movement.amount,total_amount=movement."totalAmount",installments=movement.installments,
          installment=movement.installment,description=movement.description,date=original,
          reason=case when (entry.amount,entry.installments,entry.installment)
              is distinct from (movement.amount,movement.installments,movement.installment)
              or (movement."totalAmount" is not null and movement."totalAmount" <>
                coalesce(entry.total_amount,entry.amount*entry.installments))
            then 'changed' else entry.reason end, updated_at=p_synced
        where user_id=owner_id and id=entry.id;
      end if;
      continue;
    end if;

    fresh := original>=today or (prior.status='ok' and prior.account_id=p_account
      and prior.credit_card_id=local_id and original >= (prior.synced_at at time zone 'America/Sao_Paulo')::date - 3);
    target := null;
    outcome := null;
    why := null;
    if not coalesce(fresh,false) and (movement.installment=1 or movement.uncertain is not false) then
      why := 'baseline';
    elsif movement.uncertain is not false or movement.installments not between 1 and 48
        or movement.installment not between 1 and movement.installments or original>today
        or abs(expected-movement.amount*movement.installments) >= movement.installments*0.01 then
      why := 'uncertain';
    elsif movement.installment>1 then
      -- Nunca materializar um plano a partir de uma parcela posterior. Vincular
      -- somente se a data original e o plano já identificado forem inequívocos.
      select case when count(distinct e.purchase_id)=1 then (array_agg(e.purchase_id))[1] end into target
        from public.pluggy_card_entries e join public.card_purchases p
          on p.id=e.purchase_id and p.user_id=owner_id and p.credit_card_id=local_id
        where e.user_id=owner_id and e.credit_card_id=local_id and e.merchant=merchant_key
          and e.date=movement."purchaseDate" and e.installments=movement.installments
          and e.installment=1 and abs(p.total_amount-expected)<=movement.installments*0.01;
      why := 'installment';
      if target is not null then outcome := 'link';
      elsif not coalesce(fresh,false) then why := 'baseline'; end if;
    elsif exists (
      select from public.card_subscriptions s where s.user_id=owner_id and s.credit_card_id=local_id
        and s.active and s.start_date<=original+31
        and (abs(s.amount-movement.amount)<=0.01 or lower(btrim(s.description))=merchant_key)
    ) then why := 'subscription';
    elsif exists (
      -- Verificar tanto o valor da compra quanto uma parcela de um plano já digitado.
      -- Aceitar diferenças de arredondamento e planos cadastrados só pelas parcelas restantes.
      select from public.card_purchases p where p.user_id=owner_id and p.credit_card_id=local_id
        and p.purchase_date between (original-make_interval(months=>p.installments)-interval '40 days')::date and original+40
        and (abs(p.total_amount-expected)<=greatest(p.installments,movement.installments)*0.01
          or abs(p.total_amount-movement.amount)<=0.01
          or abs(p.total_amount-movement.amount*p.installments)<=p.installments*0.01
          or abs(p.total_amount-trunc(p.total_amount/p.installments,2)*(p.installments-1)
              -movement.amount)<=0.01
          or abs(p.total_amount-expected*p.installments)<=p.installments*0.01
          or (abs(p.purchase_date-original)<=2 and lower(btrim(p.description))=merchant_key
              and not exists(select from public.pluggy_card_entries x
                where x.user_id=owner_id and x.purchase_id=p.id)))
    ) or exists (
      select from public.transactions t where t.user_id=owner_id and t.credit_card_id is null
        and t.direction='out' and t.date between original-2 and original+2 and t.amount in (expected,movement.amount)
    ) or exists (
      -- Outra chave técnica, reconexão ou remoção manual da compra já tratada.
      select from public.pluggy_card_entries e where e.user_id=owner_id and e.credit_card_id=local_id
        and e.date between original-5 and original+5 and e.merchant=merchant_key
        and (e.amount=movement.amount or e.status='PENDING' and movement.status='POSTED')
    ) then why := 'duplicate';
    else
      learned := null;
      if length(merchant_key)>=3 and merchant_key !~ '^(compra|cart[aã]o|pagamento|cr[eé]dito|d[eé]bito|pix| |-|\*)+$' then
        select p.category_id into learned from public.card_purchases p
          join public.categories c on c.id=p.category_id and c.user_id=owner_id and c.kind in ('expense','both')
          where p.user_id=owner_id and (lower(regexp_replace(btrim(p.description),'[[:space:]]+',' ','g'))=merchant_key
            or exists(select from public.pluggy_card_entries e where e.user_id=owner_id
              and e.purchase_id=p.id and e.merchant=merchant_key))
          order by p.created_at desc,p.id limit 1;
      end if;
      insert into public.card_purchases(user_id,credit_card_id,description,total_amount,installments,purchase_date,category_id)
        values(owner_id,local_id,movement.description,expected,movement.installments,original,learned)
        returning id into target;
      outcome := 'import';
      if movement."totalAmount" is null and movement.installments>1 then why := 'estimated'; end if;
      affected := true;
    end if;

    insert into public.pluggy_card_entries(user_id,item_id,account_id,credit_card_id,external_id,provider_id,
      date,reported_on,description,merchant,amount,total_amount,installments,installment,status,
      decision,purchase_id,reason,notify,updated_at)
    values(owner_id,p_item,p_account,local_id,movement."externalId",movement."providerId",original,movement.date,
      movement.description,merchant_key,movement.amount,movement."totalAmount",movement.installments,
      movement.installment,movement.status,outcome,target,why,
      coalesce(fresh,false) and movement.installment=1,p_synced);
  end loop;
  -- Uma autorização pode sumir ou ser cancelada. Sem comprovação de estorno
  -- não removemos uma compra que o usuário já pode ter editado.
  update public.pluggy_card_entries e set reason='changed',updated_at=p_synced
    where e.user_id=owner_id and e.account_id=p_account and e.item_id=p_item
      and e.credit_card_id=local_id and e.status='PENDING' and e.decision in ('import','link')
      and e.reason is distinct from 'changed' and e.reported_on between today-29 and today
      and not exists (
        select from jsonb_to_recordset(p_entries) as m("externalId" text,"providerId" text,installment int)
        where e.external_id=m."externalId" or (e.provider_id=m."providerId" and e.installment=m.installment)
      );
  if affected then perform public.refresh_card_invoices(local_id); end if;
  return card_status;
end;
$$;

create or replace function public.review_pluggy_card(
  p_item text, p_entry uuid, p_version timestamptz, p_action text, p_target uuid,
  p_category uuid, p_total numeric, p_count int
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  entry public.pluggy_card_entries%rowtype;
  chosen uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,7));
  select e.* into entry from public.pluggy_card_entries e
    join public.pluggy_card_accounts a using(user_id,item_id,account_id,credit_card_id)
    where e.id=p_entry and e.user_id=owner_id and e.item_id=p_item and a.status='ok'
      and e.updated_at=p_version for update of e;
  if not found or (p_action='restore' and entry.decision is distinct from 'ignore')
      or (p_action<>'restore' and entry.decision is not null) then
    raise exception 'stale_entry';
  end if;
  if p_action='link' then
    select id into chosen from public.card_purchases p
      where p.user_id=owner_id and p.id=p_target and p.credit_card_id=entry.credit_card_id for key share;
    if chosen is null then raise exception 'invalid_target'; end if;
  elsif p_action='import' then
    if entry.installment<>1 or p_total is null or p_total<p_count*0.01 or p_total<>round(p_total,2)
        or p_count is null or p_count not between 1 and 48
        or (entry.reason not in ('uncertain','baseline','changed') and entry.installments<>p_count)
        or (abs(p_total-entry.amount*p_count)>p_count*0.01 and p_total<>entry.amount
            and p_total is distinct from entry.total_amount)
        or (p_category is not null and not exists(select from public.categories
          where id=p_category and user_id=owner_id and kind in ('both','expense'))) then
      raise exception 'invalid_purchase';
    end if;
    perform 1 from public.credit_cards where user_id=owner_id and id=entry.credit_card_id for update;
    insert into public.card_purchases(user_id,credit_card_id,description,total_amount,installments,purchase_date,category_id)
      values(owner_id,entry.credit_card_id,entry.description,p_total,p_count,entry.date,p_category)
      returning id into chosen;
    perform public.refresh_card_invoices(entry.credit_card_id);
  elsif p_action is null or p_action not in ('ignore','restore') then
    raise exception 'invalid_action';
  end if;
  update public.pluggy_card_entries set purchase_id=chosen,updated_at=clock_timestamp(),
    decision=nullif(p_action,'restore'),notify=false
    where user_id=owner_id and id=entry.id;
end;
$$;

revoke all on function public.card_due(date,int,int,boolean,int),
  public.refresh_card_invoices(uuid,boolean),
  public.save_pluggy_card(text,text,uuid,timestamptz,timestamptz,jsonb),
  public.review_pluggy_card(text,uuid,timestamptz,text,uuid,uuid,numeric,int) from public,anon;
grant execute on function public.card_due(date,int,int,boolean,int),
  public.refresh_card_invoices(uuid,boolean),
  public.save_pluggy_card(text,text,uuid,timestamptz,timestamptz,jsonb),
  public.review_pluggy_card(text,uuid,timestamptz,text,uuid,uuid,numeric,int) to authenticated;
notify pgrst, 'reload schema';
