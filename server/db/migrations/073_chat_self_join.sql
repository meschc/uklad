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
-- Стало: себя добавляет только тот, от чьей компании в диалоге нет ни
-- одного живого участника (вышедшие и удалённые люди не в счёт — иначе
-- уволенный единственный участник закрыл бы диалог компании навсегда):
--   · если строк от компании не было никогда — любой с чатом: заводящий
--     диалог и первый человек продавца в диалоге по договору;
--   · если были, но все ушли — только владелец (`org.manage`): история там
--     чужая, и старший смены не должен читать её, просто дождавшись, пока
--     все выйдут (разбор «Безопасности продукта» 28.11).
-- Дальше людей добавляет тот, кто уже в диалоге, как раньше.

CREATE FUNCTION uklad.chat_self_join(conv uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (
      SELECT 1 FROM uklad.conversation_members cm
      JOIN uklad.members m ON m.org_id = cm.org_id AND m.id = cm.member_id
      WHERE cm.conversation_id = conv AND cm.org_id = uklad.current_org()
        AND cm.left_at IS NULL AND m.deleted_at IS NULL
        AND m.status IN ('active', 'sleeping'))
    AND (
      NOT EXISTS (
        SELECT 1 FROM uklad.conversation_members cm
        WHERE cm.conversation_id = conv AND cm.org_id = uklad.current_org())
      OR EXISTS (
        SELECT 1 FROM uklad.members m JOIN uklad.roles r ON r.org_id = m.org_id AND r.id = m.role_id
        WHERE m.org_id = uklad.current_org() AND m.id = uklad.current_member()
          AND 'org.manage' = ANY (r.permissions)))
$$;

DROP POLICY conversation_members_insert ON uklad.conversation_members;
CREATE POLICY conversation_members_insert ON uklad.conversation_members FOR INSERT WITH CHECK (
  org_id = uklad.current_org() AND uklad.can_chat()
  AND uklad.chat_open(conversation_id)
  AND EXISTS (SELECT 1 FROM uklad.conversations v
              WHERE v.id = conversation_id AND uklad.current_org() = ANY (v.org_ids))
  AND ((member_id = uklad.current_member() AND uklad.chat_self_join(conversation_id))
       OR uklad.chat_joined(conversation_id)));
