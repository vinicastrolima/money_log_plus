-- Usa o cluster temporário e os dois usuários de test-pluggy-db.sh.
do $$
declare
  uid uuid := '00000000-0000-0000-0000-000000000001';
  other uuid := '00000000-0000-0000-0000-000000000002';
  local_id uuid; other_id uuid; manual uuid; purchase uuid; cat uuid; bill uuid;
  first_sync timestamptz := '2096-01-23 14:00Z';
  version_at timestamptz;
  reviewed uuid;
  incoming jsonb := '[
    {"externalId":"history","date":"2096-01-21","description":"Histórico","merchant":"Loja","amount":910,"installments":1,"installment":1,"status":"POSTED","uncertain":false},
    {"externalId":"single","date":"2096-01-23","description":"Loja A","merchant":"Loja","amount":13.90,"totalAmount":13.90,"installments":1,"installment":1,"status":"PENDING","providerId":"bank1","uncertain":false},
    {"externalId":"plan","date":"2096-01-23","description":"Loja B","merchant":"Eletronicos","amount":33.33,"totalAmount":100,"installments":3,"installment":1,"status":"PENDING","uncertain":false},
    {"externalId":"manual","date":"2096-01-23","description":"Loja X","merchant":"X","amount":105,"installments":4,"installment":1,"status":"PENDING","uncertain":false},
    {"externalId":"manual2","date":"2096-01-23","description":"Loja Y","merchant":"Y","amount":105,"installments":1,"installment":1,"status":"POSTED","uncertain":false},
    {"externalId":"later","date":"2096-01-23","description":"Compra antiga","merchant":"L","amount":55,"installments":3,"installment":2,"status":"PENDING","uncertain":false},
    {"externalId":"sub","date":"2096-01-23","description":"STREAM","merchant":"STREAM","amount":19.90,"installments":1,"installment":1,"status":"POSTED","uncertain":false},
    {"externalId":"bad","date":"2096-01-23","description":"Indefinida","merchant":"Loja","amount":9,"installments":1,"installment":1,"status":"PENDING","uncertain":true}
  ]';
begin
  assert not has_table_privilege('anon','pluggy_card_entries','select');
  assert not has_function_privilege('anon','public.refresh_card_invoices(uuid,boolean)','execute');
  assert public.card_due('2096-01-03',10,3,false,0)='2096-01-10';
  assert public.card_due('2096-01-04',10,3,false,0)='2096-02-10';
  assert public.card_due('2096-01-29',3,28,false,0)='2096-03-03';
  assert public.card_due('2096-02-29',3,28,true,0)='2096-03-03';
  assert public.card_due('2096-01-28',31,26,false,0)='2096-02-29';
  perform set_config('request.jwt.claim.sub',other::text,true);
  insert into credit_cards(user_id,name,due_day) values(other,'C6 Bank',10) returning id into other_id;
  perform set_config('request.jwt.claim.sub',uid::text,true);
  assert save_pluggy_card('item','card',null,null,first_sync-interval '2 hours',incoming)='unmapped';
  insert into credit_cards(user_id,name,due_day,closing_day) values(uid,'C6 Bank',10,3) returning id into local_id;
  select id into strict cat from categories where user_id=uid and kind in ('expense','both') limit 1;
  insert into card_purchases(user_id,credit_card_id,description,total_amount,installments,purchase_date)
    values(uid,local_id,'Compra manual',420.01,4,'2096-01-21') returning id into manual;
  insert into card_subscriptions(user_id,credit_card_id,description,amount,start_date)
    values(uid,local_id,'Streaming',19.90,'2096-01-16');
  insert into card_invoice_prepayments(user_id,credit_card_id,invoice_due_date,amount)
    values(uid,local_id,'2096-02-10',10);
  insert into transactions(user_id,credit_card_id,date,amount,direction,description,status)
    values(uid,local_id,'2096-02-10',115,'out','C6 Bank','pendente') returning id into bill;
  insert into transactions(user_id,credit_card_id,date,amount,direction,description,status)
    values(uid,local_id,'2096-03-08',102,'out','Paga','concluido');
  assert save_pluggy_card('item','card',null,null,first_sync,incoming)='ok';
  perform save_pluggy_card('item','card',null,null,first_sync+interval '15 minutes',incoming);
  assert (select count(*)=8 from pluggy_card_entries);
  assert (select count(*)=3 from card_purchases),'duplicação ou compra ausente';
  assert exists(select from pluggy_card_entries where external_id='history' and reason='baseline' and not notify);
  assert exists(select from pluggy_card_entries where external_id='sub' and reason='subscription');
  assert exists(select from pluggy_card_entries where external_id='bad' and reason='uncertain');
  assert exists(select from pluggy_card_entries where external_id='later' and decision is null and not notify);
  assert (select count(*)=2 from pluggy_card_entries where reason='duplicate');
  assert exists(select from card_purchases where total_amount=100 and installments=3);
  assert exists(select from transactions where id=bill and amount=162.13),'assinatura, parcela e antecipação';
  assert exists(select from transactions where date='2096-03-08' and status='concluido' and amount=102);
  assert exists(select from transactions where date='2096-04-10' and amount=158.24),'últimos centavos';
  assert (select count(*)=36 from transactions where credit_card_id=local_id),'faturas repetidas';
  select purchase_id into strict purchase from pluggy_card_entries where external_id='single';
  update card_purchases set category_id=cat,description='Meu nome para a loja' where id=purchase;
  incoming := jsonb_set(jsonb_set(incoming,'{1,status}','"POSTED"'),'{1,externalId}','"new-key"');
  perform save_pluggy_card('item','card',null,null,first_sync+interval '30 minutes',incoming);
  assert exists(select from pluggy_card_entries where purchase_id=purchase and status='POSTED');
  assert (select count(*)=8 from pluggy_card_entries),'autorização virou outra compra';
  assert exists(select from card_purchases where id=purchase and description='Meu nome para a loja');
  select id,updated_at into strict reviewed,version_at from pluggy_card_entries where external_id='manual';
  perform review_pluggy_card('item',reviewed,version_at,'link',manual,null,null,null);
  assert exists(select from card_purchases where id=manual and total_amount=420.01 and description='Compra manual');
  begin
    perform review_pluggy_card('item',reviewed,version_at,'import',null,null,420,4);
    assert false,'revisão repetida';
  exception when raise_exception then assert sqlerrm='stale_entry'; end;
  select id,updated_at into strict reviewed,version_at from pluggy_card_entries where external_id='later';
  begin
    perform review_pluggy_card('item',reviewed,version_at,'import',null,null,165,3);
    assert false,'plano duplicado pela segunda parcela';
  exception when raise_exception then assert sqlerrm='invalid_purchase'; end;
  select id,updated_at into strict reviewed,version_at from pluggy_card_entries where external_id='bad';
  perform review_pluggy_card('item',reviewed,version_at,'ignore',null,null,null,null);
  select updated_at into version_at from pluggy_card_entries where id=reviewed;
  perform review_pluggy_card('item',reviewed,version_at,'restore',null,null,null,null);
  select updated_at into version_at from pluggy_card_entries where id=reviewed;
  perform review_pluggy_card('item',reviewed,version_at,'import',null,cat,18,2);
  assert (select count(*)=4 from card_purchases);
  assert exists(select from transactions where id=bill and amount=171.13);
  incoming := incoming || '[
    {"externalId":"learn","date":"2096-01-24","description":"Outra compra","merchant":" LOJA ","amount":18.37,"installments":1,"installment":1,"status":"PENDING","uncertain":false},
    {"externalId":"estimate","date":"2096-01-24","description":"Sem total","merchant":"Mercado","amount":19.01,"installments":2,"installment":1,"status":"POSTED","uncertain":false}
  ]'::jsonb;
  perform save_pluggy_card('item','card',null,null,first_sync+interval '1 day',incoming);
  assert exists(select from card_purchases where total_amount=18.37 and category_id=cat);
  assert exists(select from card_purchases where total_amount=38.02 and installments=2);
  perform save_pluggy_card('item','card',null,null,first_sync,'[]');
  assert exists(select from pluggy_card_accounts where synced_at=first_sync+interval '1 day');
  delete from card_purchases where id=purchase;
  perform save_pluggy_card('item','card',null,null,first_sync+interval '2 days',incoming);
  assert not exists(select from card_purchases where total_amount=13.90);
  assert exists(select from pluggy_card_entries where external_id='single' and decision='import' and purchase_id is null);
  perform save_pluggy_card('item','card',null,null,first_sync+interval '3 days',incoming - 8);
  assert exists(select from pluggy_card_entries where external_id='learn' and reason='changed'
    and decision='import' and purchase_id is not null),'autorização ausente sem aviso';
  insert into card_purchases(user_id,credit_card_id,description,total_amount,installments,purchase_date)
    values(uid,local_id,'Quatro vezes',100.03,4,'2095-10-24');
  perform save_pluggy_card('item','card',null,null,first_sync+interval '1 month','[
    {"externalId":"residue","date":"2096-02-23","description":"Última","merchant":"M","amount":25.03,"installments":1,"installment":1,"status":"POSTED","uncertain":false},
    {"externalId":"plan-2","date":"2096-02-23","purchaseDate":"2096-01-23","description":"Loja B 2/3","merchant":"Eletronicos","amount":33.33,"installments":3,"installment":2,"status":"POSTED","uncertain":false}
  ]');
  assert exists(select from pluggy_card_entries where external_id='residue' and reason='duplicate');
  assert exists(select from pluggy_card_entries where external_id='plan-2' and decision='link'
    and purchase_id=(select purchase_id from pluggy_card_entries where external_id='plan'));
  assert not exists(select from card_purchases where total_amount in (25.03,99.99));
  insert into credit_cards(user_id,name,due_day,closing_day)
    values(uid,'Outro cartão',28,30) returning id into purchase;
  insert into card_purchases(user_id,credit_card_id,description,total_amount,installments,purchase_date)
    values(uid,purchase,'Fevereiro',120,2,'2097-01-17');
  perform refresh_card_invoices(purchase);
  perform refresh_card_invoices(purchase);
  assert (select count(*)=2 from transactions where credit_card_id=purchase),'mês curto duplicado';
  begin
    perform save_pluggy_card('item','card',null,null,first_sync+interval '2 months','[
      {"externalId":"z1","date":"2096-03-23","description":"Primeira","merchant":"Z","amount":417.15,"installments":1,"installment":1,"status":"POSTED","uncertain":false},
      {"externalId":"z2","date":"2096-03-23","description":"Inválida","merchant":"Z","amount":0,"installments":1,"installment":1,"status":"POSTED","uncertain":false}
    ]');
    assert false,'lote inválido';
  exception when check_violation then null; end;
  assert not exists(select from card_purchases where total_amount=417.15),'rollback parcial';
  assert not exists(select from pluggy_card_entries where external_id='z1');
  perform set_config('request.jwt.claim.sub',other::text,true);
  assert not exists(select from pluggy_card_entries);
  assert not exists(select from pluggy_card_accounts);
  begin
    perform review_pluggy_card('item',reviewed,version_at,'ignore',null,null,null,null);
    assert false,'revisão alheia';
  exception when raise_exception then assert sqlerrm='stale_entry'; end;
  begin
    perform refresh_card_invoices(local_id);
    assert false,'fatura alheia';
  exception when no_data_found then null; end;
end;
$$;
