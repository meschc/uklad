-- Счёт и акт продавцу (cab-billing, Кирилл 25.12: «до запуска, минимум»).
--
-- Склад выставляет продавцу счёт за закрытый месяц: строки — услуги из отчёта
-- по ценам в момент каждой операции (`src/lib/operations.ts`). Выставленный
-- счёт — неизменная запись: строки, суммы, реквизиты обеих сторон, ставка НДС
-- и подписант замораживаются в `doc` в момент выставления. Правка цены,
-- удаление услуги или товара после этого счёт не трогают — отчёт только
-- показывает, что посчитал бы сейчас.
--
-- Исправление — отменой (с причиной) и новым счётом: номер отменённого не
-- переиспользуется, отменённый остаётся в списке. Оплату отмечает руководитель
-- руками; оплаченный не отменяется. У продавца, склада и месяца — один живой
-- (не отменённый) счёт. Номер — сквозной по компании.
--
-- Маршруты и проверки — `server/api/src/cabinet/sellerInvoices.js`.

CREATE TABLE uklad.seller_invoices (
  org_id uuid NOT NULL REFERENCES uklad.orgs (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  number integer NOT NULL CHECK (number >= 1),
  -- Склад кабинета (id внутри снимка) и продавец (id партнёра склада).
  warehouse_ref text NOT NULL CHECK (length(warehouse_ref) BETWEEN 1 AND 100),
  partner_ref text NOT NULL CHECK (length(partner_ref) BETWEEN 1 AND 100),
  -- Месяц счёта, «2026-11».
  period text NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- Замороженный документ: стороны, строки, суммы, НДС, подписант.
  doc jsonb NOT NULL CHECK (jsonb_typeof(doc) = 'object' AND octet_length(doc::text) <= 200000),
  -- Итого в копейках — то же, что в `doc`, для сверки и сумм без разбора JSON.
  total_kopecks bigint NOT NULL CHECK (total_kopecks > 0),
  issued_by uuid NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  paid_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text CHECK (length(cancel_reason) BETWEEN 1 AND 500),
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, number),
  CHECK ((paid_at IS NULL) = (paid_by IS NULL)),
  CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL)
         AND (cancelled_at IS NULL) = (cancel_reason IS NULL)),
  -- Оплаченный счёт не отменяют: деньги уже пришли, исправление — новым документом.
  CHECK (paid_at IS NULL OR cancelled_at IS NULL)
);

-- Один живой счёт у продавца на складе за месяц: вторая вкладка получит отказ.
CREATE UNIQUE INDEX seller_invoices_live
  ON uklad.seller_invoices (org_id, warehouse_ref, partner_ref, period)
  WHERE cancelled_at IS NULL;
CREATE INDEX seller_invoices_partner
  ON uklad.seller_invoices (org_id, partner_ref, issued_at DESC);

ALTER TABLE uklad.seller_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE uklad.seller_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY seller_invoices_own ON uklad.seller_invoices
  USING (org_id = uklad.current_org()) WITH CHECK (org_id = uklad.current_org());

-- Неизменность: после выставления меняются только отметки оплаты и отмены, и
-- каждая — один раз. Сам документ, номер, стороны и месяц — никогда.
CREATE FUNCTION uklad.seller_invoices_frozen() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.warehouse_ref IS DISTINCT FROM OLD.warehouse_ref
     OR NEW.partner_ref IS DISTINCT FROM OLD.partner_ref
     OR NEW.period IS DISTINCT FROM OLD.period OR NEW.doc IS DISTINCT FROM OLD.doc
     OR NEW.total_kopecks IS DISTINCT FROM OLD.total_kopecks
     OR NEW.issued_by IS DISTINCT FROM OLD.issued_by
     OR NEW.issued_at IS DISTINCT FROM OLD.issued_at THEN
    RAISE EXCEPTION 'счёт продавцу неизменен' USING ERRCODE = 'UK002';
  END IF;
  IF OLD.paid_at IS NOT NULL AND NEW.paid_at IS DISTINCT FROM OLD.paid_at THEN
    RAISE EXCEPTION 'оплата счёта уже отмечена' USING ERRCODE = 'UK002';
  END IF;
  IF OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at THEN
    RAISE EXCEPTION 'счёт уже отменён' USING ERRCODE = 'UK002';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER seller_invoices_frozen BEFORE UPDATE ON uklad.seller_invoices
  FOR EACH ROW EXECUTE FUNCTION uklad.seller_invoices_frozen();

-- Удалять приложению нечего: отменённый счёт остаётся документом.
GRANT SELECT, INSERT, UPDATE ON uklad.seller_invoices TO uklad_app;

-- Стирание компании (078) знает и про счета продавцам.
CREATE OR REPLACE FUNCTION auth.erase_org(p_org uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE
  v_was text := current_setting('app.org_id', true);
  v_was_account text := current_setting('app.account_id', true);
  v_log jsonb := '{}';
  v_n bigint;
  v_t text;
  v_dead uuid[];
  v_accounts uuid[];
  v_account uuid;
BEGIN
  PERFORM set_config('app.org_id', p_org::text, true);
  PERFORM set_config('app.erase', 'on', true);
  -- Замок на компании: дождаться тех, кто ещё дописывает в неё строки.
  PERFORM 1 FROM uklad.orgs WHERE id = p_org AND deleted_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM auth.org_erasures e WHERE e.org_id = p_org) THEN
    RAISE EXCEPTION 'erase_org: компания не закрыта';
  END IF;
  IF EXISTS (SELECT 1 FROM uklad.members WHERE org_id = p_org AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'erase_org: в компании есть живые люди';
  END IF;

  SELECT coalesce(array_agg(DISTINCT m.account_id), '{}') INTO v_accounts
  FROM uklad.members m WHERE m.org_id = p_org AND m.account_id IS NOT NULL;

  -- Чаты, где живых сторон не осталось. Общий с живой компанией — остаётся.
  SELECT coalesce(array_agg(v.id), '{}') INTO v_dead FROM uklad.conversations v
  WHERE p_org = ANY (v.org_ids) AND NOT EXISTS (
    SELECT 1 FROM unnest(v.org_ids) o
    WHERE o <> p_org AND NOT EXISTS (SELECT 1 FROM auth.org_erasures e WHERE e.org_id = o));

  DELETE FROM auth.chat_notified WHERE org_id = p_org OR conversation_id = ANY (v_dead);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('auth.chat_notified', v_n);
  DELETE FROM uklad.messages WHERE conversation_id = ANY (v_dead);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('uklad.messages', v_n);
  DELETE FROM uklad.conversation_members WHERE conversation_id = ANY (v_dead);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('uklad.conversation_members', v_n);
  DELETE FROM uklad.conversations WHERE id = ANY (v_dead);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('uklad.conversations', v_n);
  DELETE FROM uklad.contracts k
  WHERE (k.org_id = p_org OR (k.seller_org_id = p_org
         AND EXISTS (SELECT 1 FROM auth.org_erasures e WHERE e.org_id = k.org_id)))
    AND NOT EXISTS (SELECT 1 FROM uklad.conversations v WHERE v.contract_id = k.id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('uklad.contracts', v_n);

  -- Всё, что целиком принадлежит компании. Порядок — от ссылающихся к тем, на
  -- кого ссылаются.
  FOREACH v_t IN ARRAY ARRAY[
    'uklad.stock_moves', 'uklad.desk_ops', 'uklad.marking_codes', 'uklad.desk_switch_requests',
    'uklad.receiving_answers', 'uklad.storage_days', 'uklad.audit_events',
    'uklad.seller_invoices',
    'auth.sessions', 'auth.badges', 'auth.desk_sessions', 'auth.invitations',
    'auth.telegram_codes', 'auth.telegram_links',
    'uklad.desk_badges', 'uklad.desk_staff_roles',
    'uklad.reservations', 'uklad.stock', 'uklad.products', 'uklad.stock_log',
    'uklad.connector_accounts', 'uklad.cabinet_records', 'uklad.cabinet_slots',
    'uklad.staff', 'uklad.partners'
  ] LOOP
    EXECUTE format('DELETE FROM %s WHERE org_id = $1', v_t) USING p_org;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_log := v_log || jsonb_build_object(v_t, v_n);
  END LOOP;

  -- Склад из договора, оставшегося ради общего чата, — без названия и адреса.
  UPDATE uklad.warehouses w
  SET name = 'Удалённый склад', address = NULL, card = NULL,
      deleted_at = coalesce(w.deleted_at, now())
  WHERE w.org_id = p_org AND EXISTS (
    SELECT 1 FROM uklad.contracts k WHERE k.org_id = w.org_id AND k.warehouse_id = w.id);
  DELETE FROM uklad.warehouses w WHERE w.org_id = p_org AND NOT EXISTS (
    SELECT 1 FROM uklad.contracts k WHERE k.org_id = w.org_id AND k.warehouse_id = w.id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('uklad.warehouses', v_n);
  -- После складов: триггеры снимка сами стирают склады, а ссылок уже нет.
  DELETE FROM uklad.cabinet_snapshots WHERE org_id = p_org;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('uklad.cabinet_snapshots', v_n);

  -- Участники и роли: остаются только авторы и участники общего чата, без имён.
  DELETE FROM uklad.members m WHERE m.org_id = p_org
    AND NOT EXISTS (SELECT 1 FROM uklad.messages x
                    WHERE x.org_id = p_org AND x.author_member_id = m.id)
    AND NOT EXISTS (SELECT 1 FROM uklad.conversation_members x
                    WHERE x.org_id = p_org AND x.member_id = m.id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('uklad.members', v_n);
  UPDATE uklad.members
  SET account_id = NULL, warehouse_ref = NULL, staff_ref = NULL, partner_ref = NULL
  WHERE org_id = p_org;
  DELETE FROM uklad.roles r WHERE r.org_id = p_org AND NOT EXISTS (
    SELECT 1 FROM uklad.members m WHERE m.org_id = p_org AND m.role_id = r.id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_log := v_log || jsonb_build_object('uklad.roles', v_n);
  UPDATE uklad.orgs SET name = 'Удалённая компания' WHERE id = p_org;

  -- Аккаунты людей компании, которым больше некуда входить: почта хранилась
  -- ради этой компании и мешала бы человеку зарегистрироваться заново. Кто
  -- состоит в другой компании или приглашён в неё, того не трогаем.
  FOREACH v_account IN ARRAY v_accounts LOOP
    PERFORM set_config('app.account_id', v_account::text, true);
    IF NOT EXISTS (SELECT 1 FROM uklad.members m
                   WHERE m.account_id = v_account AND m.deleted_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM auth.accounts a
                       JOIN auth.invitations i ON i.email = a.email
                       WHERE a.id = v_account AND i.accepted_at IS NULL
                         AND i.revoked_at IS NULL AND i.expires_at > now()) THEN
      PERFORM auth.forget_account(v_account);
    END IF;
  END LOOP;

  UPDATE auth.org_erasures SET erased_at = now(), rows_erased = v_log, last_error = NULL
  WHERE org_id = p_org;
  PERFORM set_config('app.erase', '', true);
  PERFORM set_config('app.account_id', coalesce(v_was_account, ''), true);
  PERFORM set_config('app.org_id', coalesce(v_was, ''), true);
  RETURN v_log;
END $$;
