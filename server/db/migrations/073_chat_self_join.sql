-- Сам себя в диалог — только первым от своей компании (сквозной тест ролей
-- 28.11, `server/api/test/roleMatrix.pg.test.mjs`).
--
-- Было (006): человек с правом чата мог вписать себя в любой открытый
-- диалог своей компании и прочитать всю историю. Так старший смены первого
-- склада читал переписку владельца с начальником второго склада: список
-- «можно войти» показывал ему названия всех диалогов компании, вход —
-- переписку. Это противоречит «руководитель — только свой склад» (Кирилл
-- 22.11).
--
-- Стало: себя добавляет только тот, от чьей компании в диалоге ещё никого
-- нет — заводящий диалог (первый участник) и первый человек продавца в
-- диалоге по договору, который завёл склад. Дальше людей добавляет тот,
-- кто уже в диалоге, как раньше.

CREATE FUNCTION uklad.chat_org_absent(conv uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM uklad.conversation_members cm
    WHERE cm.conversation_id = conv AND cm.org_id = uklad.current_org()
      AND cm.left_at IS NULL)
$$;

DROP POLICY conversation_members_insert ON uklad.conversation_members;
CREATE POLICY conversation_members_insert ON uklad.conversation_members FOR INSERT WITH CHECK (
  org_id = uklad.current_org() AND uklad.can_chat()
  AND uklad.chat_open(conversation_id)
  AND EXISTS (SELECT 1 FROM uklad.conversations v
              WHERE v.id = conversation_id AND uklad.current_org() = ANY (v.org_ids))
  AND ((member_id = uklad.current_member() AND uklad.chat_org_absent(conversation_id))
       OR uklad.chat_joined(conversation_id)));
