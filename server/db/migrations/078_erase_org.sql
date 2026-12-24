-- Удаление компании стирает ВСЕ её данные, а не только снимок кабинета.
--
-- Политика (раздел 9) и оферта (раздел 5): данные склада, включая журнал
-- действий сотрудников, живут 30 дней после прекращения договора и удаляются
-- без возможности восстановления. Функция 009 стирала снимок (а его триггеры —
-- строки кабинета, людей, партнёров, склады и подключения), коды ЧЗ (077) и
-- имена участников. Оставались товары, остатки, движения, операции столов,
-- журнал действий, чаты, бейджи, приглашения с почтой, согласие с IP.
--
-- Теперь в два шага, двумя транзакциями (`account.js`, раз в час):
--   1. `auth.purge_deleted()` — как раньше: истёкшие 30 дней обезличивают
--      аккаунт. Компанию без руководителя `auth.close_org` закрывает: люди
--      выключены, сессии, столы и приглашения отозваны, компания стоит в
--      очереди `auth.org_erasures`.
--   2. `auth.erase_closed_orgs()` — стирает компании из очереди. Каждая — своя
--      подтранзакция: стёрта целиком или не тронута вовсе; ошибка остаётся в
--      `last_error`, через час — новая попытка.
-- Шаги порознь, потому что закрытие должно быть видно всем до стирания:
-- иначе запрос живой сессии дописал бы строки в уже стёртую компанию. Между
-- ними не меньше часа.
--
-- Что остаётся и почему:
--   • строка `uklad.orgs` без названия — на неё ссылаются договоры и товары
--     других компаний;
--   • общий с ЖИВОЙ компанией чат по договору — это и её история (правило 009):
--     переписка, договор, обезличенные участники, их роли и склад без названия
--     и адреса. Погаснет вторая сторона — чат стирается с ней;
--   • `auth.org_erasures` — когда и сколько строк стёрто, без личного: политика
--     обещает подтверждать уничтожение выгрузкой из журнала;
--   • счета и карточка плательщика — в базе админки, не здесь: учётные
--     документы хранятся 5 лет (402-ФЗ, ст. 29), договорные данные — 3 года.
--
-- Новая таблица с данными компании обязана попасть в `auth.erase_org`: тест
-- `server/db/test/eraseOrg.test.js` берёт список таблиц из самой базы и падает
-- на той, которой здесь нет.

-- Очередь и она же журнал уничтожения. Приложению не выдаётся.
CREATE TABLE auth.org_erasures (
  org_id      uuid PRIMARY KEY REFERENCES uklad.orgs(id),
  closed_at   timestamptz NOT NULL DEFAULT now(),
  erased_at   timestamptz,
  -- Сколько строк стёрто, по таблицам: { "uklad.products": 120, … }.
  rows_erased jsonb,
  last_error  text
);

-- Внешние ключи без индекса: проверка ссылки на каждую стёртую строку шла бы
-- перебором всей таблицы.
CREATE INDEX messages_reply_to ON uklad.messages (reply_to) WHERE reply_to IS NOT NULL;
CREATE INDEX stock_product ON uklad.stock (org_id, product_id);
CREATE INDEX reservations_stock ON uklad.reservations (org_id, stock_id);

-- ── Доступ к строкам на время стирания ──────────────────────────────────────
-- Таблицы под FORCE RLS: владелец тоже видит только разрешённое. Обычные
-- политики прячут часть строк (товар продавца с закрытым договором, чат, где
-- человек не участник), а у журналов удаления нет вовсе. Политики ниже — только
-- для владельца, под флагом (как `auth.notifier_on`, 007) и только на
-- компанию транзакции. Флаг может поставить любая сессия, поэтому его одного
-- мало: компания должна стоять в очереди, то есть быть закрытой. В политиках
-- функция стоит подзапросом — считается один раз на запрос, а не на строку.
-- Права DELETE у `uklad_app` по-прежнему нет.
CREATE FUNCTION auth.erase_on() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.erase', true), '') = 'on'
     AND EXISTS (SELECT 1 FROM auth.org_erasures e
                 WHERE e.org_id = uklad.current_org() AND e.erased_at IS NULL)
$$;

DROP POLICY marking_codes_purge ON uklad.marking_codes;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products', 'stock', 'stock_log', 'stock_moves', 'desk_ops',
                           'marking_codes', 'audit_events', 'contracts'] LOOP
    EXECUTE format('CREATE POLICY erase_read ON uklad.%I FOR SELECT TO uklad_owner
                    USING ((SELECT auth.erase_on()) AND org_id = uklad.current_org())', t);
    EXECUTE format('CREATE POLICY erase_rows ON uklad.%I FOR DELETE TO uklad_owner
                    USING ((SELECT auth.erase_on()) AND org_id = uklad.current_org())', t);
  END LOOP;
END $$;
-- Договор, где стёртая компания — продавец: удаляется вместе с последним из двоих.
CREATE POLICY erase_seller_rows ON uklad.contracts FOR DELETE TO uklad_owner
  USING ((SELECT auth.erase_on()) AND seller_org_id = uklad.current_org());
-- Чат принадлежит всем компаниям из `org_ids`.
CREATE POLICY erase_rows ON uklad.conversations FOR DELETE TO uklad_owner
  USING ((SELECT auth.erase_on()) AND uklad.current_org() = ANY (org_ids));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['conversation_members', 'messages'] LOOP
    EXECUTE format('CREATE POLICY erase_read ON uklad.%I FOR SELECT TO uklad_owner
      USING ((SELECT auth.erase_on()) AND EXISTS (SELECT 1 FROM uklad.conversations v
        WHERE v.id = conversation_id AND uklad.current_org() = ANY (v.org_ids)))', t);
    EXECUTE format('CREATE POLICY erase_rows ON uklad.%I FOR DELETE TO uklad_owner
      USING ((SELECT auth.erase_on()) AND EXISTS (SELECT 1 FROM uklad.conversations v
        WHERE v.id = conversation_id AND uklad.current_org() = ANY (v.org_ids)))', t);
  END LOOP;
END $$;

-- ── Обезличить аккаунт ──────────────────────────────────────────────────────
-- Строка остаётся: заглушка вместо почты и дата `disabled_at` — след того, что
-- и когда обезличено. Согласие (070) хранит почту и IP и по политике удаляется
-- вместе с учётной записью; `ON DELETE CASCADE` тут не срабатывал.
CREATE FUNCTION auth.forget_account(p_account uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE v_email text;
DECLARE v_stub text := 'deleted-' || p_account || '@deleted.invalid';
BEGIN
  SELECT email INTO v_email FROM auth.accounts WHERE id = p_account FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  DELETE FROM auth.email_codes WHERE account_id = p_account;
  DELETE FROM auth.sessions WHERE account_id = p_account;
  DELETE FROM auth.consents WHERE account_id = p_account;
  DELETE FROM auth.login_failures WHERE email = v_email;
  -- Принятые приглашения в живых компаниях: история остаётся, почта — нет.
  UPDATE auth.invitations SET email = v_stub WHERE email = v_email AND accepted_at IS NOT NULL;
  UPDATE auth.accounts
  SET email = v_stub, password_hash = '!', email_verified_at = NULL,
      disabled_at = coalesce(disabled_at, now())
  WHERE id = p_account;
END $$;

-- ── Закрыть компанию и поставить в очередь ──────────────────────────────────
CREATE FUNCTION auth.close_org(p_org uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE v_was text := current_setting('app.org_id', true);
BEGIN
  PERFORM set_config('app.org_id', p_org::text, true);
  UPDATE uklad.members
  SET deleted_at = coalesce(deleted_at, now()), status = 'disabled',
      display_name = NULL, photo_url = NULL
  WHERE org_id = p_org;
  UPDATE auth.sessions SET revoked_at = now() WHERE org_id = p_org AND revoked_at IS NULL;
  UPDATE auth.badges SET revoked_at = now() WHERE org_id = p_org AND revoked_at IS NULL;
  UPDATE auth.desk_sessions SET revoked_at = now() WHERE org_id = p_org AND revoked_at IS NULL;
  UPDATE auth.invitations SET revoked_at = now()
  WHERE org_id = p_org AND revoked_at IS NULL AND accepted_at IS NULL;
  UPDATE uklad.orgs SET deleted_at = coalesce(deleted_at, now()) WHERE id = p_org;
  INSERT INTO auth.org_erasures (org_id) VALUES (p_org) ON CONFLICT DO NOTHING;
  PERFORM set_config('app.org_id', coalesce(v_was, ''), true);
END $$;

-- ── Стереть одну закрытую компанию ──────────────────────────────────────────
CREATE FUNCTION auth.erase_org(p_org uuid) RETURNS jsonb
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

-- ── Очередь ─────────────────────────────────────────────────────────────────
-- `error` пустой — стёрта. Второй экземпляр сервера уходит ни с чем.
-- Час между закрытием и стиранием: запрос, начатый до закрытия, успевает
-- закончиться, и его строка не останется сиротой в стёртой компании.
CREATE FUNCTION auth.erase_closed_orgs() RETURNS TABLE (org_id uuid, error text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
#variable_conflict use_column
DECLARE v_org uuid;
DECLARE v_error text;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('uklad.erase_closed_orgs')) THEN RETURN; END IF;
  FOR v_org IN SELECT e.org_id FROM auth.org_erasures e
               WHERE e.erased_at IS NULL AND e.closed_at < now() - interval '1 hour'
               ORDER BY e.closed_at LOOP
    v_error := NULL;
    BEGIN
      PERFORM auth.erase_org(v_org);
    EXCEPTION WHEN OTHERS THEN
      v_error := SQLERRM;
      UPDATE auth.org_erasures e SET last_error = v_error WHERE e.org_id = v_org;
    END;
    RETURN QUERY SELECT v_org, v_error;
  END LOOP;
END $$;

-- ── Обезличивание (009, 077) ────────────────────────────────────
-- Изменилось: закрытие компании — через `close_org`, стирание — отдельно;
-- выключенный руководитель больше не считается живым (войти он не может, а
-- компания из-за него не стёрлась бы никогда); уход бывшего сотрудника чужую
-- компанию не закрывает.
CREATE OR REPLACE FUNCTION auth.purge_deleted() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE v_account uuid;
DECLARE v_org uuid;
DECLARE v_member uuid;
DECLARE v_live boolean;
DECLARE v_n integer := 0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('uklad.purge_deleted')) THEN
    RETURN 0;
  END IF;
  FOR v_account IN SELECT id FROM auth.accounts
    WHERE delete_requested_at < now() - interval '30 days' AND disabled_at IS NULL
  LOOP
    BEGIN
      PERFORM 1 FROM auth.accounts
      WHERE id = v_account AND disabled_at IS NULL
        AND delete_requested_at < now() - interval '30 days'
      FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;

      PERFORM set_config('app.account_id', v_account::text, true);
      FOR v_org, v_member, v_live IN
        SELECT m.org_id, m.id, m.deleted_at IS NULL FROM uklad.members m
        WHERE m.account_id = v_account
      LOOP
        PERFORM set_config('app.org_id', v_org::text, true);
        -- Замок на людях компании: приглашённый руководитель, который принимает
        -- приглашение в эту секунду, успевает стать живым до проверки ниже.
        PERFORM 1 FROM uklad.members WHERE org_id = v_org FOR UPDATE;
        DELETE FROM auth.telegram_links WHERE org_id = v_org AND member_id = v_member;
        DELETE FROM auth.telegram_codes WHERE org_id = v_org AND member_id = v_member;
        UPDATE uklad.members
        SET deleted_at = coalesce(deleted_at, now()), status = 'disabled',
            display_name = NULL, photo_url = NULL
        WHERE id = v_member;
        IF v_live AND NOT EXISTS (
          SELECT 1 FROM uklad.members m
          JOIN uklad.roles r ON r.org_id = m.org_id AND r.id = m.role_id
          JOIN auth.accounts a ON a.id = m.account_id
          WHERE m.org_id = v_org AND m.deleted_at IS NULL AND m.status <> 'disabled'
            AND a.disabled_at IS NULL AND 'staff.manage' = ANY (r.permissions)
        ) THEN
          PERFORM auth.close_org(v_org);
        END IF;
      END LOOP;
      PERFORM set_config('app.org_id', '', true);
      PERFORM auth.forget_account(v_account);
      PERFORM set_config('app.account_id', '', true);
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'purge_deleted: аккаунт % пропущен: %', v_account, SQLERRM;
    END;
  END LOOP;
  RETURN v_n;
END $$;

-- Регистрация без подтверждения почты гасит свою компанию (005) — теперь она
-- тоже идёт в очередь: название бывает именем человека. Аккаунт от неё
-- отвязываем: после сброса пароля он подтверждён и живёт дальше, и стирание
-- старой компании не должно унести его с собой.
CREATE OR REPLACE FUNCTION auth.drop_unverified(p_account uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE v_org uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.accounts
                 WHERE id = p_account AND email_verified_at IS NULL) THEN
    RETURN;
  END IF;
  PERFORM set_config('app.account_id', p_account::text, true);
  FOR v_org IN SELECT m.org_id FROM uklad.members m WHERE m.account_id = p_account LOOP
    PERFORM set_config('app.org_id', v_org::text, true);
    UPDATE uklad.members SET deleted_at = coalesce(deleted_at, now()), status = 'disabled'
    WHERE org_id = v_org AND account_id = p_account;
    -- Компания гаснет, только если в ней не осталось живых людей.
    IF NOT EXISTS (SELECT 1 FROM uklad.members m
                   WHERE m.org_id = v_org AND m.deleted_at IS NULL) THEN
      UPDATE uklad.members SET account_id = NULL
      WHERE org_id = v_org AND account_id = p_account;
      PERFORM auth.close_org(v_org);
    END IF;
  END LOOP;
  PERFORM set_config('app.org_id', '', true);
  PERFORM set_config('app.account_id', '', true);
END $$;

REVOKE EXECUTE ON FUNCTION
  auth.erase_on(),
  auth.forget_account(uuid),
  auth.close_org(uuid),
  auth.erase_org(uuid),
  auth.erase_closed_orgs()
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.erase_closed_orgs() TO uklad_app;

-- Компании, погашенные до этой миграции, — в ту же очередь. Кого из их людей
-- гасили сбросом пароля, уже не узнать, поэтому живые аккаунты отвязываем, а
-- не обезличиваем.
ALTER TABLE uklad.orgs NO FORCE ROW LEVEL SECURITY;
DO $$
DECLARE v_org uuid;
BEGIN
  FOR v_org IN SELECT id FROM uklad.orgs WHERE deleted_at IS NOT NULL LOOP
    PERFORM set_config('app.org_id', v_org::text, true);
    UPDATE uklad.members SET account_id = NULL WHERE org_id = v_org;
    PERFORM auth.close_org(v_org);
  END LOOP;
  PERFORM set_config('app.org_id', '', true);
END $$;
ALTER TABLE uklad.orgs FORCE ROW LEVEL SECURITY;
-- Согласия аккаунтов, обезличенных раньше.
DELETE FROM auth.consents c USING auth.accounts a
WHERE a.id = c.account_id AND a.email LIKE 'deleted-%@deleted.invalid';
