-- Após GoTrue e supabase/schema.sql, como postgres. Reaplicar depois de
-- migrações que recriem as funções do Auth ou alterem o schema da aplicação.
begin;

-- PostgREST usa request.jwt.claims. A versão inicial do GoTrue lê a chave
-- legada e precisa continuar dona da função para aplicar suas migrações.
create or replace function auth.uid() returns uuid
language sql stable security invoker set search_path = '' as $$
  select nullif(coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
    current_setting('request.jwt.claim.sub', true)
  ), '')::uuid
$$;
revoke all on all tables in schema auth from public, anon, authenticated, authenticator;
revoke all on all functions in schema auth from public, anon, authenticated, authenticator;
grant usage on schema auth to anon, authenticated, money_log_internal;
grant execute on function auth.uid() to anon, authenticated, money_log_internal;

-- O PostgREST expõe apenas public. O login authenticator assume anon ou
-- authenticated por requisição e não herda as permissões destes papéis.
revoke all on all tables in schema public from public, anon, authenticated, authenticator;
revoke all on all sequences in schema public from public, anon, authenticated, authenticator;
revoke all on all functions in schema public from public, anon, authenticated, authenticator;
grant select, insert, update, delete on public.categories, public.transactions,
  public.recurrence_rules, public.credit_cards, public.card_purchases,
  public.card_subscriptions, public.card_invoice_prepayments to authenticated;
grant select, insert, update on public.settings, public.assistant_conversations,
  public.pluggy_accounts, public.pluggy_entries to authenticated;
grant select, insert on public.assistant_messages to authenticated;
grant select on public.assistant_memories to authenticated;
grant execute on function public.consume_financial_assistant_quota(),
  public.upsert_assistant_memories(jsonb), public.purge_assistant_memory(),
  public.save_pluggy_statement(text,text,numeric,timestamptz,timestamptz,jsonb),
  public.review_pluggy_entry(uuid,timestamptz,text,uuid,text,uuid) to authenticated;

-- A migração de cartão é instalada no deploy --c6, após o preparo inicial.
do $$
begin
  if to_regclass('public.pluggy_card_entries') is not null then
    grant select,insert,update on public.pluggy_card_accounts,public.pluggy_card_entries to authenticated;
    grant execute on function public.card_due(date,int,int,boolean,int),
      public.refresh_card_invoices(uuid,boolean),
      public.save_pluggy_card(text,text,uuid,timestamptz,timestamptz,jsonb),
      public.review_pluggy_card(text,uuid,timestamptz,text,uuid,uuid,numeric,int) to authenticated;
  end if;
end;
$$;

-- As funções SECURITY DEFINER usam um papel sem login, sem BYPASSRLS e
-- sem membros. As funções da Pluggy continuam SECURITY INVOKER.
alter function public.consume_financial_assistant_quota() owner to money_log_internal;
alter function public.upsert_assistant_memories(jsonb) owner to money_log_internal;
alter function public.purge_assistant_memory() owner to money_log_internal;
grant select, insert, update, delete on public.assistant_memories to money_log_internal;
grant select, delete on public.assistant_conversations to money_log_internal;
grant select, insert, delete on public.financial_assistant_requests to money_log_internal;
drop policy if exists internal_quota on public.financial_assistant_requests;
create policy internal_quota on public.financial_assistant_requests to money_log_internal
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- O cadastro ocorre sem JWT. Limitar o gatilho existente aos campos usados
-- para confirmar o e-mail e criar as configurações e categorias iniciais.
alter function public.handle_new_user() owner to money_log_internal;
alter function public.handle_new_user() set search_path = '';
grant execute on function public.handle_new_user() to supabase_auth_admin;
grant select (id, email_confirmed_at), update (email_confirmed_at, updated_at)
  on auth.users to money_log_internal;
grant insert on public.settings, public.categories to money_log_internal;
-- O ON CONFLICT (user_id) DO NOTHING do gatilho também exige leitura dessa coluna.
grant select (user_id) on public.settings to money_log_internal;
drop policy if exists money_log_signup_read on auth.users;
create policy money_log_signup_read on auth.users for select to money_log_internal using (true);
drop policy if exists money_log_signup_confirm on auth.users;
create policy money_log_signup_confirm on auth.users for update to money_log_internal
  using (true) with check (true);
drop policy if exists internal_settings on public.settings;
create policy internal_settings on public.settings for insert to money_log_internal with check (true);
drop policy if exists internal_settings_key on public.settings;
create policy internal_settings_key on public.settings for select to money_log_internal using (true);
drop policy if exists internal_categories on public.categories;
create policy internal_categories on public.categories for insert to money_log_internal with check (true);

notify pgrst, 'reload schema';
commit;
