-- Рассылка о непрочитанном больше не получает ни имени автора, ни текста
-- сообщения (Кирилл 28.11: «уходят все данные из Уклада без имён и
-- текстов»). С #337 их не печатает `notify.js`; здесь их перестаёт отдавать
-- и база, чтобы никакая будущая правка рассыльщика не вернула их в Телеграм
-- (он за рубежом — трансграничная передача) или в письмо. Переписка
-- поверх RLS по-прежнему читается только здесь — теперь лишь числом.
--
-- Тип результата меняется, поэтому функция пересоздаётся, права — заново,
-- как в 007.

DROP FUNCTION auth.chat_due(text, interval, interval, integer);

CREATE FUNCTION auth.chat_due(p_channel text, p_min_age interval, p_quiet interval, p_limit integer)
RETURNS TABLE (
  org_id uuid, member_id uuid, conversation_id uuid, target text,
  title text, unread integer, upto timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
BEGIN
  PERFORM set_config('app.notifier', 'on', true);
  RETURN QUERY
  SELECT cm.org_id, cm.member_id, cm.conversation_id,
         CASE p_channel WHEN 'telegram' THEN tl.chat_id::text ELSE a.email END,
         c.title, agg.n, agg.upto
  FROM uklad.conversation_members cm
  JOIN uklad.members m ON m.org_id = cm.org_id AND m.id = cm.member_id
    AND m.deleted_at IS NULL AND m.status IN ('active', 'sleeping')
  JOIN uklad.conversations c ON c.id = cm.conversation_id AND c.deleted_at IS NULL
  LEFT JOIN auth.telegram_links tl ON p_channel = 'telegram'
    AND tl.member_id = cm.member_id AND tl.revoked_at IS NULL
  LEFT JOIN auth.accounts a ON p_channel = 'email'
    AND a.id = m.account_id AND a.disabled_at IS NULL AND a.email_verified_at IS NOT NULL
  LEFT JOIN auth.chat_notified n ON n.member_id = cm.member_id
    AND n.conversation_id = cm.conversation_id AND n.channel = p_channel
  CROSS JOIN LATERAL (
    SELECT count(*)::integer AS n, max(x.created_at) AS upto
    FROM uklad.messages x
    WHERE x.conversation_id = cm.conversation_id AND x.deleted_at IS NULL
      AND x.author_member_id <> cm.member_id
      AND x.created_at >= cm.joined_at
      AND x.created_at > coalesce(cm.last_read_at, '-infinity')
      AND x.created_at > coalesce(n.notified_upto, '-infinity')
      AND x.created_at <= now() - p_min_age
  ) agg
  WHERE cm.left_at IS NULL AND NOT cm.muted AND agg.n > 0
    AND (CASE p_channel WHEN 'telegram' THEN tl.chat_id IS NOT NULL ELSE a.email IS NOT NULL END)
    AND NOT EXISTS (
      SELECT 1 FROM auth.chat_notified q
      WHERE q.member_id = cm.member_id AND q.channel = p_channel
        AND q.notified_at > now() - p_quiet
    )
  ORDER BY agg.upto
  LIMIT p_limit;
  PERFORM set_config('app.notifier', '', true);
END $$;

REVOKE EXECUTE ON FUNCTION auth.chat_due(text, interval, interval, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.chat_due(text, interval, interval, integer) TO uklad_notifier;
