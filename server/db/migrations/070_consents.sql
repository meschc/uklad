-- Согласие на обработку персональных данных хранится (152-ФЗ, ст. 9 ч. 3:
-- доказать согласие обязан оператор). До этого сервер при регистрации и
-- принятии приглашения проверял только `consent === true` и ничего не писал:
-- на вопрос «когда и на какой текст этот человек согласился» ответить было
-- нечем.
--
-- Строка — один факт «человек поставил галочку»: кто (аккаунт и почта в тот
-- момент — почту потом можно сменить, 066), когда, на какую редакцию
-- документов, с какого адреса и браузера, при каком действии. Пишется в той
-- же транзакции, что создаёт аккаунт: нет строки — нет и аккаунта.
--
-- Только дописывается. Приложению таблица не видна вовсе, а функция умеет
-- одно — добавить строку: ни поправить дату, ни стереть согласие задним
-- числом серверный код не может.
--
-- Строки уходят вместе с аккаунтом (уборка неподтверждённых, 005): данных
-- больше нет — доказывать нечего, а почта и адрес без аккаунта лишние.

CREATE TABLE auth.consents (
  id         uuid PRIMARY KEY DEFAULT uklad.uuid_v7(),
  account_id uuid NOT NULL REFERENCES auth.accounts (id) ON DELETE CASCADE,
  email      text NOT NULL CHECK (email = lower(email) AND position('@' IN email) > 1),
  -- Что человек делал, когда согласился: завёл компанию или принял
  -- приглашение в чужую.
  purpose    text NOT NULL CHECK (purpose IN ('register', 'invite')),
  -- Редакция «Согласия» и «Политики» датой, как в правовом разделе сайта
  -- (`LEGAL_UPDATED`), — по ней находится ровно тот текст из архива редакций.
  edition    text NOT NULL CHECK (edition ~ '^\d{4}-\d{2}-\d{2}$'),
  ip         text NOT NULL CHECK (length(ip) <= 64),
  user_agent text NOT NULL CHECK (length(user_agent) <= 400),
  given_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consents_account ON auth.consents (account_id, given_at);

-- Записать согласие. Почту берёт из аккаунта, а не от сервера: строка не
-- может назвать человека чужим адресом. Отключённому аккаунту — отказ.
CREATE FUNCTION auth.note_consent(p_account uuid, p_purpose text, p_edition text,
                                  p_ip text, p_agent text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
DECLARE v_email text; v_id uuid;
BEGIN
  SELECT a.email INTO v_email FROM auth.accounts a
  WHERE a.id = p_account AND a.disabled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'consent: no account'; END IF;
  INSERT INTO auth.consents (account_id, email, purpose, edition, ip, user_agent)
  VALUES (p_account, v_email, p_purpose, p_edition,
          left(coalesce(p_ip, ''), 64), left(coalesce(p_agent, ''), 400))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

REVOKE ALL ON auth.consents FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION auth.note_consent(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.note_consent(uuid, text, text, text, text) TO uklad_app;
