-- Modelo usado por import.py. Executar somente em banco novo, após GoTrue e schema.sql.
\set ON_ERROR_STOP on
\set VERBOSITY terse
\set ECHO none
begin;
set local search_path = pg_catalog, pg_temp;
set local lock_timeout = '10s';
set local time zone 'UTC';
set local row_security = off;
set local log_min_error_statement = 'panic';
set local log_error_verbosity = 'terse';
create temporary table backup_input (encoded text not null) on commit drop;
copy pg_temp.backup_input (encoded) from stdin;
-- PAYLOAD
\.

do $import$
declare
  -- Ordem de inserção pelas chaves estrangeiras. Nenhum DDL do arquivo é executado.
  expected constant text[] := array[
    'auth.users', 'auth.identities', 'public.categories', 'public.settings',
    'public.credit_cards', 'public.recurrence_rules', 'public.transactions',
    'public.card_purchases', 'public.card_invoice_prepayments', 'public.card_subscriptions',
    'public.financial_assistant_requests', 'public.assistant_conversations',
    'public.assistant_messages', 'public.assistant_memories'
  ];
  doc jsonb;
  name text;
  tbl regclass;
  occupied boolean;
  input_rows jsonb;
  source_columns text[];
  writable text;
  compared text;
  matches boolean;
  next_id bigint;
begin
  select convert_from(decode(encoded, 'base64'), 'UTF8')::jsonb into strict doc
  from pg_temp.backup_input;
  if not ((doc->'data') ?& expected) or (doc->'data') - expected <> '{}'::jsonb then
    raise exception 'Conjunto de tabelas incompatível com este importador';
  end if;

  -- Sem escritas concorrentes entre a inspeção do destino e o commit.
  foreach name in array expected || array['public.pluggy_accounts','public.pluggy_entries'] loop
    tbl := name::regclass;
    execute format('lock table %s in access exclusive mode', tbl);
    execute format('select exists(select from %s)', tbl) into occupied;
    if occupied then raise exception 'Destino não está vazio em %', name; end if;
  end loop;

  if not exists (select from pg_trigger where tgrelid='auth.users'::regclass
    and tgname='on_auth_user_created' and tgenabled='O') then
    raise exception 'O gatilho de cadastro está ausente ou desativado';
  end if;
  alter table auth.users disable trigger on_auth_user_created;
  foreach name in array expected loop
    tbl := name::regclass;
    input_rows := doc->'data'->name;
    select array_agg(c->>'column_name') into source_columns
    from jsonb_array_elements(doc->'columns') c
    where (c->>'table_schema') || '.' || (c->>'table_name') = name;

    -- GoTrue calcula confirmed_at e email. Compare também essas colunas, mas
    -- deixe o próprio banco gerá-las. Colunas novas no alvo usam os defaults.
    select string_agg(quote_ident(attname), ',') filter (where attgenerated = ''),
           string_agg(quote_ident(attname), ','), count(*) = cardinality(source_columns)
    into writable, compared, matches
    from pg_attribute
    where attrelid = tbl and attnum > 0 and not attisdropped and attname::text = any(source_columns);
    if matches is not true or writable is null then
      raise exception 'Colunas de origem incompatíveis em %', name;
    end if;
    begin
      execute format(
        'insert into %1$s (%2$s) overriding system value
         select %2$s from jsonb_populate_recordset(null::%1$s, $1)', tbl, writable
      ) using input_rows;
      -- Contagem e diferença de multiconjuntos validam todos os campos do backup.
      execute format(
        'select (select count(*) from %1$s) = jsonb_array_length($1) and not exists (
           select value from jsonb_array_elements($1)
           except all
           select to_jsonb(r) from (select %2$s from %1$s) r
         )', tbl, compared
      ) into matches using input_rows;
    exception when others then
      raise exception 'Erro ao importar % (SQLSTATE %)', name, sqlstate;
    end;
    if matches is not true then raise exception 'Divergência em %', name; end if;
  end loop;
  alter table auth.users enable trigger on_auth_user_created;

  -- RESTART participa do rollback. Preserve também IDs já usados e removidos.
  select greatest(coalesce(max(id), 0), coalesce((doc#>>'{sequences,0,last_value}')::bigint, 0)) + 1
    into next_id from public.financial_assistant_requests;
  execute format('alter sequence %s restart with %s',
    pg_get_serial_sequence('public.financial_assistant_requests','id')::regclass, next_id);
end;
$import$;
commit;
