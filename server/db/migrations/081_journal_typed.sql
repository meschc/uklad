-- Журнал действий показывает коды, набранные руками вместо скана (Кирилл
-- 01.01.2027): `typed` в теле операции стола. Остальное — как в 044.
CREATE OR REPLACE FUNCTION auth.warehouse_journal(
  p_warehouse text, p_before timestamptz, p_since timestamptz, p_staff text,
  p_steps text[], p_product text, p_place text, p_errors boolean, p_limit integer)
RETURNS TABLE (
  id uuid, at timestamptz, received_at timestamptz, staff_ref text, device_ref text, device_name text,
  kind text, step text, counted boolean, status text, reason text, refs jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = auth, uklad, pg_temp AS $$
  SELECT o.id, coalesce(o.happened_at, o.received_at), o.received_at, o.staff_ref,
         d.device_ref, d.name, o.kind, o.step, o.counted, o.status, o.reason,
         jsonb_strip_nulls(jsonb_build_object(
           'type', o.body->>'type',
           'productId', o.body->>'productId',
           'toteId', o.body->>'toteId',
           'boxId', o.body->>'boxId',
           'palletId', o.body->>'palletId',
           'orderId', o.body->>'orderId',
           'outboundCode', o.body->>'outboundCode',
           'sortCode', o.body->>'sortCode',
           -- Код маркировки — без криптохвоста: до разделителя GS и не
           -- длиннее 64 символов. Хвост журналу не нужен, а наружу не уходит.
           'code', left(split_part(o.body->>'code', chr(29), 1), 64),
           'cell', o.body->'cell',
           'qty', o.body->'qty',
           'dispute', o.body->'dispute'->>'kind',
           'resolution', o.body->>'resolution',
           'pickId', o.body->>'pickId',
           -- Переход между процессами (миграция 042): куда и кто разрешил.
           'station', o.body->>'station',
           'approvedBy', o.body->>'approvedBy',
           -- Набрано руками вместо скана: список строк, уже без бейджей.
           'typed', o.body->'typed'
         ))
  FROM uklad.desk_ops o
  JOIN auth.desk_sessions d ON d.id = o.desk_id AND d.org_id = o.org_id
  WHERE uklad.current_org() IS NOT NULL
    AND o.org_id = uklad.current_org()
    AND o.warehouse_ref = p_warehouse
    -- Граница страницы включительно: две операции в одну миллисекунду не
    -- теряются между страницами, повтор кабинет отсеивает по id.
    AND (p_before IS NULL OR coalesce(o.happened_at, o.received_at) <= p_before)
    AND (p_since IS NULL OR coalesce(o.happened_at, o.received_at) >= p_since)
    AND (p_staff IS NULL OR o.staff_ref = p_staff)
    AND (p_steps IS NULL OR o.step = ANY (p_steps))
    AND (NOT coalesce(p_errors, false) OR o.status = 'flagged'
         OR o.body ? 'dispute' OR o.body->>'type' IN ('pack_error', 'pack_reject')
         -- Отмена скана сборки (миграция 043) — тоже ошибка сборщика.
         OR o.kind = 'pick_undo')
    AND (p_product IS NULL OR o.body->>'productId' = p_product
         OR o.body->'lines' @> jsonb_build_array(jsonb_build_object('productId', p_product)))
    AND (p_place IS NULL OR p_place IN (o.body->>'toteId', o.body->>'boxId',
                                        o.body->>'palletId', o.body->>'outboundCode',
                                        o.body->>'outboundId', o.body->>'sortCode'))
  ORDER BY 2 DESC, 1 DESC
  LIMIT least(greatest(coalesce(p_limit, 100), 1), 500)
$$;
