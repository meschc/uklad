-- Коды «Честного знака», принятые на приёмке (`deskMarks.js`, Кирилл 05.12:
-- «на приёмке честный знак тоже сканировать надо и добавлять в базу сразу»).
--
-- Одна строка — одна штука товара с отметкой «Нужен Честный знак». Код
-- принимается компанией один раз: та же штука второй раз не придёт, а
-- повтор кода — подделка или ошибка скана. Отменённый скан приёмки
-- (`recv_undo`) освобождает свои коды: строка остаётся с `released_at` —
-- удалять роль приложения не может, и след «код принимали и отменили» нужен.
--
-- Полный код с криптохвостом — то, чем маркируют товар: читает его только
-- серверный код (передача площадке), кабинету и продавцу маршрута нет.
-- `org_id` без каскада — как у журналов: удаление компании по 152-ФЗ
-- должно будет удалить и эти строки.
CREATE TABLE uklad.marking_codes (
  id uuid PRIMARY KEY DEFAULT uklad.uuid_v7(),
  org_id uuid NOT NULL REFERENCES uklad.orgs (id),
  -- Код идентификации: 01 + GTIN + 21 + серийник, без криптохвоста.
  cis text NOT NULL CHECK (cis ~ '^01[0-9]{14}21[!-~]{1,20}$'),
  -- Полная строка с разделителями GS — для передачи площадке.
  full_code text NOT NULL CHECK (length(full_code) BETWEEN 20 AND 200),
  -- Скан приёмки (`receivingEvents[].id`), товар и тара — id кабинета.
  event_ref text NOT NULL CHECK (length(event_ref) BETWEEN 1 AND 100),
  product_ref text NOT NULL CHECK (length(product_ref) BETWEEN 1 AND 100),
  box_ref text NOT NULL CHECK (length(box_ref) BETWEEN 1 AND 100),
  -- Кто принял: сотрудник за столом по данным сервера, и сам стол.
  staff_ref text CHECK (length(staff_ref) BETWEEN 1 AND 100),
  desk_id uuid REFERENCES auth.desk_sessions (id),
  warehouse_ref text CHECK (length(warehouse_ref) BETWEEN 1 AND 200),
  received_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Скан отменён: код свободен, его можно принять заново.
  released_at timestamptz
);
-- Занят код один раз — среди неосвобождённых.
CREATE UNIQUE INDEX marking_codes_cis ON uklad.marking_codes (org_id, cis)
  WHERE released_at IS NULL;
CREATE INDEX marking_codes_event ON uklad.marking_codes (org_id, event_ref);
CREATE INDEX marking_codes_product ON uklad.marking_codes (org_id, product_ref);

ALTER TABLE uklad.marking_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE uklad.marking_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY marking_codes_read ON uklad.marking_codes FOR SELECT
  USING (org_id = uklad.current_org());
CREATE POLICY marking_codes_write ON uklad.marking_codes FOR INSERT
  WITH CHECK (org_id = uklad.current_org());
CREATE POLICY marking_codes_release ON uklad.marking_codes FOR UPDATE
  USING (org_id = uklad.current_org()) WITH CHECK (org_id = uklad.current_org());

-- Править код нельзя: только принять или освободить отменой скана.
GRANT SELECT, INSERT ON uklad.marking_codes TO uklad_app;
GRANT UPDATE (released_at) ON uklad.marking_codes TO uklad_app;
