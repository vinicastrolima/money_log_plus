#!/usr/bin/env bash
# Requer PostgreSQL local com pgcrypto. Execute como usuário comum.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
bin=$(pg_config --bindir)
tmp=$(mktemp -d /tmp/money-log-pg.XXXXXXXX)

# Nem PGHOSTADDR, PGSERVICE ou credenciais do ambiente chegam ao psql.
test_cluster() {
  env -i PATH="$bin:$PATH" HOME="$tmp" LC_ALL=C PGUSER=postgres \
    PGDATA="$tmp/data" PGHOST="$tmp" "$@"
}
cleanup() {
  if [[ -f "$tmp/data/postmaster.pid" ]]; then
    test_cluster pg_ctl -w -m fast stop >/dev/null || return 1
  fi
  find "$tmp" -depth -delete
}
trap cleanup EXIT
test_cluster initdb -U postgres -E UTF8 --auth-local=trust --auth-host=reject >/dev/null
test_cluster pg_ctl -w -l "$tmp/log" -o "-F -k $tmp -h ''" start >/dev/null
test_cluster psql -X -q -v ON_ERROR_STOP=1 -d postgres <<'SQL'
set client_min_messages = warning;
set plpgsql.check_asserts = on;
create role anon;
create role authenticated;
create role supabase_auth_admin;
create schema auth;
create table auth.users (id uuid primary key, email_confirmed_at timestamptz, updated_at timestamptz);
create function auth.uid() returns uuid language sql stable as
  $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
grant usage on schema auth to authenticated;
\i supabase/schema.sql
\i supabase/migrations/20261223000100_pluggy.sql
\i deploy/vps/pluggy/auto.sql
\i supabase/migrations/20261223000200_pluggy_cards.sql
\i supabase/migrations/20261223000200_pluggy_cards.sql
grant select on categories to authenticated;
grant select, insert, update, delete on card_purchases,card_subscriptions,card_invoice_prepayments to authenticated;
grant select, insert, update, delete on transactions, credit_cards to authenticated;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000001'),
                                  ('00000000-0000-0000-0000-000000000002');
set role authenticated;
do $$
declare
  first_sync timestamptz := '2026-01-10 10:00Z';
  next_sync timestamptz := first_sync + interval '1 hour';
  pix uuid; invoice uuid; skipped uuid; card uuid; bill uuid; other_bill uuid;
  entries jsonb := '[
    {"externalId":"a","date":"2026-01-10","amount":10.25,"direction":"in","description":"Pix","isPix":true},
    {"externalId":"b","date":"2026-01-09","amount":30,"direction":"out","description":"C6","isPix":false},
    {"externalId":"c","date":"2026-01-09","amount":50,"direction":"out","description":"TED","isPix":false}
  ]';
begin
  assert not has_table_privilege('anon', 'pluggy_entries', 'select');
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
  insert into transactions(user_id,date,amount,direction)
    values (auth.uid(),'2026-01-09',30,'out') returning id into other_bill;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
  perform save_pluggy_statement('c6','item',100,null,first_sync,entries);
  select id into strict pix from pluggy_entries where is_pix;
  select id into strict invoice from pluggy_entries where external_id='b';
  select id into strict skipped from pluggy_entries where external_id='c';
  assert not exists (select from transactions), 'importação prematura ou falha de RLS';
  begin
    perform review_pluggy_entry(invoice,first_sync,'link',other_bill);
    assert false, 'vínculo entre usuários';
  exception when raise_exception then assert sqlerrm='invalid_target'; end;
  begin
    update pluggy_entries set transaction_id=other_bill where id=invoice;
    assert false, 'RLS permitiu vínculo direto a uma transação alheia';
  exception when insufficient_privilege then null; end;
  insert into credit_cards(user_id,name,due_day) values (auth.uid(),'Cartão',10) returning id into card;
  insert into transactions(user_id,date,description,amount,direction,credit_card_id)
    values (auth.uid(),'2026-01-10','Fatura',30,'out',card) returning id into bill;
  perform review_pluggy_entry(invoice,first_sync,'link',bill);
  assert (select status='concluido' and description='Fatura' and credit_card_id=card from transactions where id=bill);
  perform review_pluggy_entry(pix,first_sync,'import');
  begin
    perform review_pluggy_entry(pix,first_sync,'import');
    assert false, 'Pix importado duas vezes';
  exception when raise_exception then assert sqlerrm='stale_entry'; end;
  perform review_pluggy_entry(skipped,first_sync,'ignore');
  delete from transactions where id=bill;
  perform save_pluggy_statement('c6','item',90,null,next_sync,entries);
  perform save_pluggy_statement('c6','item',0,null,next_sync,'[]');
  perform save_pluggy_statement('c6','item',0,null,first_sync,'[]');
  assert (select count(*)=3 and bool_and(seen_at=next_sync) from pluggy_entries);
  assert (select decision='link' and transaction_id is null from pluggy_entries where id=invoice);
  assert (select decision='ignore' from pluggy_entries where id=skipped);
  assert (select count(*)=1 from transactions);
  assert (select e.decision='import' and t.amount=10.25 and t.direction='in' and t.status='concluido'
          from pluggy_entries e join transactions t on t.id=e.transaction_id where e.id=pix);
  begin
    perform review_pluggy_entry(skipped,first_sync,'restore');
    assert false, 'revisão de extrato antigo';
  exception when raise_exception then assert sqlerrm='stale_entry'; end;
  perform review_pluggy_entry(skipped,next_sync,'restore');
  assert (select decision is null from pluggy_entries where id=skipped);
  begin
    perform save_pluggy_statement('c6','item',999,null,next_sync+interval '1 hour',
                                   jsonb_set(entries,'{1,amount}','0'));
    assert false, 'lançamento inválido aceito';
  exception when check_violation then null; end;
  assert (select balance=90 and synced_at=next_sync from pluggy_accounts), 'saldo não revertido';
  assert (select bool_and(seen_at=next_sync) from pluggy_entries), 'extrato parcialmente atualizado';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
  assert not exists (select from pluggy_accounts) and not exists (select from pluggy_entries);
  update pluggy_entries set decision='ignore' where id=skipped;
  assert not found, 'edição de extrato alheio';
  begin
    perform review_pluggy_entry(skipped,next_sync,'import');
    assert false, 'importação de lançamento alheio';
  exception when raise_exception then assert sqlerrm='stale_entry'; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
  perform save_pluggy_statement('c6','item',85,null,next_sync+interval '2 hours',entries - 2);
  assert (select count(*)=2 from pluggy_entries join pluggy_accounts using(user_id, account_id)
          where seen_at=synced_at), 'extrato inclui lançamento fora do período';
  begin
    perform review_pluggy_entry(skipped,next_sync,'import');
    assert false, 'importação de item fora do período';
  exception when raise_exception then assert sqlerrm='stale_entry'; end;
end;
$$;
do $$
declare
  entries jsonb := '[
    {"externalId":"d1","date":"2026-02-10","amount":14,"direction":"out","description":"Padaria Centro","isPix":true},
    {"externalId":"d2","date":"2026-02-10","amount":28,"direction":"out","description":"Manual","isPix":true},
    {"externalId":"d3","date":"2026-02-10","amount":54,"direction":"out","description":"Pagamento fatura","isPix":false},
    {"externalId":"d4","date":"2026-02-10","amount":90,"direction":"in","description":"Pix João","isPix":true}
  ]';
  cat uuid;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  select id into strict cat from categories where user_id=auth.uid() and kind in ('expense','both') limit 1;
  insert into transactions(user_id,date,amount,direction) values(auth.uid(),'2026-02-09',28,'out');
  perform save_pluggy_statement('c6','item',0,null,'2026-02-10',entries);
  perform save_pluggy_statement('c6','item',0,null,'2026-02-11',entries);
  assert (select count(*)=1 from transactions where description='Padaria Centro' and type='diaria' and category_id is null and status='concluido');
  assert (select count(*)=1 from transactions where amount=28);
  assert (select count(*)=2 from pluggy_entries where external_id in ('d2','d3') and decision is null);
  assert exists(select from transactions where description='Pix João' and direction='in' and type='prevista');
  update transactions set category_id=cat where description='Padaria Centro';
  entries := entries || '[{"externalId":"d5","date":"2026-02-11","amount":17,"direction":"out","description":"PADARIA  CENTRO","isPix":false}]'::jsonb;
  perform save_pluggy_statement('c6','item',0,null,'2026-02-12',entries);
  assert exists(select from transactions where amount=17 and category_id=cat);
end;
$$;
\i scripts/test-pluggy-cards.sql
SQL
echo 'Pluggy no PostgreSQL local: sincronização, revisão, RLS e rollback OK.'
