-- Полные коды «Честного знака» — шифротекстом (тред «Безопасность продукта»
-- к PR 389: до запуска коды не лежат в базе открытым текстом).
--
-- Полный код с криптохвостом — то, чем маркируют товар: с ним знак можно
-- напечатать на подделку. Сервер шифрует его сам (`deskMarks.js`,
-- AES-256-GCM, ключ выведен из `CONNECTOR_SECRET_KEY` — в окружении, не в
-- базе), шифротекст привязан к компании и коду. Ночная копия базы без ключа
-- кодов не отдаёт. Код идентификации `cis` (GTIN + серийник, без хвоста)
-- остаётся открытым: он напечатан на упаковке, по нему ищется повтор
-- (уникальный индекс 076 не меняется) и посылка.
--
-- Живых пользователей нет: строки 076 (проверки на staging) стираются, а не
-- перешифровываются, иначе открытый код остался бы в старой версии строки
-- до VACUUM и в копиях.
--
-- Удаление компании по 152-ФЗ (`auth.purge_deleted`, 009) теперь стирает и
-- её коды. Роль приложения удалять коды по-прежнему не может: политика на
-- DELETE есть, права на DELETE у `uklad_app` нет — её использует только
-- функция удаления (SECURITY DEFINER, владелец таблицы).

ALTER TABLE uklad.marking_codes NO FORCE ROW LEVEL SECURITY;
DELETE FROM uklad.marking_codes;
ALTER TABLE uklad.marking_codes FORCE ROW LEVEL SECURITY;

ALTER TABLE uklad.marking_codes DROP COLUMN full_code;
-- 12 байт IV + 16 байт метки + JSON-строка кода (до 200 знаков, GS — \u001d).
ALTER TABLE uklad.marking_codes ADD COLUMN full_code_sealed bytea NOT NULL
  CHECK (octet_length(full_code_sealed) BETWEEN 40 AND 1000);

CREATE POLICY marking_codes_purge ON uklad.marking_codes FOR DELETE
  USING (org_id = uklad.current_org());

CREATE OR REPLACE FUNCTION auth.purge_deleted() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE v_account uuid;
DECLARE v_org uuid;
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
      FOR v_org IN SELECT m.org_id FROM uklad.members m WHERE m.account_id = v_account LOOP
        PERFORM set_config('app.org_id', v_org::text, true);
        DELETE FROM auth.telegram_links l USING uklad.members m
        WHERE l.org_id = v_org AND l.member_id = m.id AND m.account_id = v_account;
        DELETE FROM auth.telegram_codes t USING uklad.members m
        WHERE t.org_id = v_org AND t.member_id = m.id AND m.account_id = v_account;
        UPDATE uklad.members
        SET deleted_at = coalesce(deleted_at, now()), status = 'disabled',
            display_name = NULL, photo_url = NULL
        WHERE org_id = v_org AND account_id = v_account;
        IF NOT EXISTS (
          SELECT 1 FROM uklad.members m
          JOIN uklad.roles r ON r.org_id = m.org_id AND r.id = m.role_id
          JOIN auth.accounts a ON a.id = m.account_id
          WHERE m.org_id = v_org AND m.deleted_at IS NULL AND a.disabled_at IS NULL
            AND 'staff.manage' = ANY (r.permissions)
        ) THEN
          UPDATE uklad.members
          SET deleted_at = coalesce(deleted_at, now()), status = 'disabled',
              display_name = NULL, photo_url = NULL
          WHERE org_id = v_org AND account_id IS NULL;
          UPDATE uklad.orgs SET deleted_at = coalesce(deleted_at, now()) WHERE id = v_org;
          DELETE FROM uklad.cabinet_snapshots WHERE org_id = v_org;
          -- Коды ЧЗ компании (076–077) — тоже: компании нет, хранить их незачем.
          DELETE FROM uklad.marking_codes WHERE org_id = v_org;
        END IF;
      END LOOP;
      PERFORM set_config('app.org_id', '', true);
      DELETE FROM auth.email_codes WHERE account_id = v_account;
      DELETE FROM auth.sessions WHERE account_id = v_account;
      -- Сама строка остаётся: заглушка вместо почты и дата `disabled_at`
      -- и есть след того, что и когда обезличено.
      UPDATE auth.accounts
      SET email = 'deleted-' || id || '@deleted.invalid', password_hash = '!',
          email_verified_at = NULL, disabled_at = now()
      WHERE id = v_account;
      PERFORM set_config('app.account_id', '', true);
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'purge_deleted: аккаунт % пропущен: %', v_account, SQLERRM;
    END;
  END LOOP;
  RETURN v_n;
END $$;
