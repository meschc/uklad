-- Компания без владельца. Договор заключён с владельцем: он удалил аккаунт —
-- через 30 дней компания стирается вместе с ним, даже если остался начальник
-- склада (078 держала её живой, и стереть её по письму было некому). Владелец
-- может отменить удаление, а передать компанию — через поддержку до срока.
--
-- Склад при этом работает, поэтому начальники узнают заранее: письмо сразу, за
-- 7 дней и за день (`auth.leaving_due`, шлёт рассылка, `notify.js`) и плашка в
-- кабинете с датой (`auth.company_leaves`).

-- Что последним сказали этому человеку: срок удаления компании и шаг (1 —
-- назначено, 2 — неделя, 3 — день). Отменили и назначили снова — срок другой,
-- письма начинаются сначала. Строкой аккаунта, а не таблицей: одна почта —
-- одна компания.
ALTER TABLE auth.accounts
  ADD COLUMN leaving_noticed_for timestamptz,
  ADD COLUMN leaving_noticed_step smallint;

CREATE POLICY notifier_read ON uklad.roles FOR SELECT TO uklad_owner USING (auth.notifier_on());

-- Когда компания сотрётся; NULL — не собирается. Срок есть, только если
-- удаление назначили все живые владельцы: останется один — останется и она.
-- Внутренняя: зовут функции ниже, под флагом `app.notifier`.
CREATE FUNCTION auth.org_leaves_at(p_org uuid) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = auth, uklad, pg_temp AS $$
  SELECT CASE WHEN count(*) = count(a.delete_requested_at)
              THEN max(a.delete_requested_at) + interval '30 days' END
  FROM uklad.members m
  JOIN uklad.roles r ON r.org_id = m.org_id AND r.id = m.role_id
  JOIN auth.accounts a ON a.id = m.account_id AND a.disabled_at IS NULL
  WHERE m.org_id = p_org AND m.deleted_at IS NULL AND m.status <> 'disabled'
    AND 'org.manage' = ANY (r.permissions)
$$;

-- Начальники склада (не владельцы), чья компания уходит: кто, куда и когда.
CREATE FUNCTION auth.leaving_managers()
RETURNS TABLE (account_id uuid, email text, leaves_at timestamptz)
LANGUAGE sql STABLE SET search_path = auth, uklad, pg_temp AS $$
  SELECT a.id, a.email, min(o.at)
  FROM (
    SELECT DISTINCT m.org_id FROM auth.accounts x
    JOIN uklad.members m ON m.account_id = x.id AND m.deleted_at IS NULL
    WHERE x.delete_requested_at IS NOT NULL AND x.disabled_at IS NULL
  ) q
  CROSS JOIN LATERAL (SELECT auth.org_leaves_at(q.org_id) AS at) o
  JOIN uklad.members m ON m.org_id = q.org_id AND m.deleted_at IS NULL AND m.status <> 'disabled'
  JOIN uklad.roles r ON r.org_id = m.org_id AND r.id = m.role_id
    AND 'staff.manage' = ANY (r.permissions) AND NOT 'org.manage' = ANY (r.permissions)
  JOIN auth.accounts a ON a.id = m.account_id AND a.disabled_at IS NULL
    AND a.email_verified_at IS NOT NULL
  WHERE o.at IS NOT NULL
  GROUP BY a.id, a.email
$$;

-- Кому пора написать. Опоздали с шагом (сервер лежал) — уходит только
-- последний, а не все подряд.
CREATE FUNCTION auth.leaving_due(p_limit integer)
RETURNS TABLE (account_id uuid, email text, leaves_at timestamptz, step smallint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
BEGIN
  PERFORM set_config('app.notifier', 'on', true);
  RETURN QUERY
  SELECT l.account_id, l.email, l.leaves_at, s.step
  FROM auth.leaving_managers() l
  JOIN auth.accounts a ON a.id = l.account_id
  CROSS JOIN LATERAL (SELECT (CASE WHEN l.leaves_at <= now() + interval '1 day' THEN 3
                                   WHEN l.leaves_at <= now() + interval '7 days' THEN 2
                                   ELSE 1 END)::smallint AS step) s
  WHERE l.leaves_at > now()
    AND (a.leaving_noticed_for IS DISTINCT FROM l.leaves_at OR a.leaving_noticed_step < s.step)
  ORDER BY l.leaves_at
  LIMIT p_limit;
  PERFORM set_config('app.notifier', '', true);
END $$;

CREATE FUNCTION auth.leaving_noticed(p_account uuid, p_leaves_at timestamptz, p_step smallint)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = auth, pg_temp AS $$
  UPDATE auth.accounts SET leaving_noticed_for = p_leaves_at, leaving_noticed_step = p_step
  WHERE id = p_account
$$;

-- Плашка в кабинете: когда сотрут компанию вошедшего начальника склада.
CREATE FUNCTION auth.company_leaves(p_token bytea) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE v_at timestamptz;
BEGIN
  PERFORM set_config('app.notifier', 'on', true);
  SELECT l.leaves_at INTO v_at FROM auth.leaving_managers() l
  WHERE l.account_id = auth.session_account(p_token);
  PERFORM set_config('app.notifier', '', true);
  RETURN v_at;
END $$;

-- Счета (база админки): каким из этих компаний их больше не выставлять —
-- стёртым, закрытым и тем, чей владелец назначил удаление.
CREATE FUNCTION auth.leaving_orgs(p_orgs uuid[]) RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
BEGIN
  PERFORM set_config('app.notifier', 'on', true);
  RETURN QUERY
  SELECT x FROM unnest(p_orgs) x LEFT JOIN uklad.orgs o ON o.id = x
  WHERE o.id IS NULL OR o.deleted_at IS NOT NULL OR auth.org_leaves_at(x) IS NOT NULL;
  PERFORM set_config('app.notifier', '', true);
END $$;

-- ── Обезличивание (078) ─────────────────────────────────────────────────────
-- Изменилось одно: ушедшего владельца начальник склада не заменяет.
CREATE OR REPLACE FUNCTION auth.purge_deleted() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE v_account uuid;
DECLARE v_org uuid;
DECLARE v_member uuid;
DECLARE v_live boolean;
DECLARE v_owner boolean;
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
        SELECT 'org.manage' = ANY (r.permissions) INTO v_owner
        FROM uklad.members m JOIN uklad.roles r ON r.org_id = m.org_id AND r.id = m.role_id
        WHERE m.org_id = v_org AND m.id = v_member;
        DELETE FROM auth.telegram_links WHERE org_id = v_org AND member_id = v_member;
        DELETE FROM auth.telegram_codes WHERE org_id = v_org AND member_id = v_member;
        UPDATE uklad.members
        SET deleted_at = coalesce(deleted_at, now()), status = 'disabled',
            display_name = NULL, photo_url = NULL
        WHERE id = v_member;
        -- Ушёл последний владелец — компания закрывается, даже если начальник
        -- склада остался. Старое правило (не осталось ни одного руководителя)
        -- держит компанию, у которой владельца не было и раньше.
        IF v_live AND NOT EXISTS (
          SELECT 1 FROM uklad.members m
          JOIN uklad.roles r ON r.org_id = m.org_id AND r.id = m.role_id
          JOIN auth.accounts a ON a.id = m.account_id
          WHERE m.org_id = v_org AND m.deleted_at IS NULL AND m.status <> 'disabled'
            AND a.disabled_at IS NULL
            AND (CASE WHEN coalesce(v_owner, false) THEN 'org.manage' ELSE 'staff.manage' END)
                = ANY (r.permissions)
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

REVOKE EXECUTE ON FUNCTION
  auth.org_leaves_at(uuid),
  auth.leaving_managers(),
  auth.leaving_due(integer),
  auth.leaving_noticed(uuid, timestamptz, smallint),
  auth.company_leaves(bytea),
  auth.leaving_orgs(uuid[])
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  auth.leaving_due(integer),
  auth.leaving_noticed(uuid, timestamptz, smallint)
TO uklad_notifier;
GRANT EXECUTE ON FUNCTION auth.company_leaves(bytea), auth.leaving_orgs(uuid[]) TO uklad_app;
