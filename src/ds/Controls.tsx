import { useState } from "react";
import { Pencil, Printer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePicker, DateRangePicker } from "@/components/ui/date-picker";
import { toIso, type DateRange } from "@/components/ui/dates";
import { Field, FormError } from "@/components/ui/field";
import { FloatingAction } from "@/components/ui/floating-action";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { TimeInput } from "@/components/ui/time-input";
import { Item, Part, Row, Stage } from "./parts";

function Buttons() {
  const [float, setFloat] = useState(false);
  return (
    <Item
      id="button"
      code="ui/button"
      text="На экране одна синяя кнопка, главная. Остальные тихие. Цвет задаёт роль: красный — удалить, жёлтый — брак, зелёный — принять."
    >
      <Stage className="gap-y-5">
        <Row label="Сплошные">
          <Button>Принять</Button>
          <Button variant="warning">Брак</Button>
          <Button variant="destructive">Удалить</Button>
        </Row>
        <Row label="Тихие">
          <Button variant="outline">Изменить</Button>
          <Button variant="secondary">Отложить</Button>
          <Button variant="ghost">Отмена</Button>
          <Button variant="link">Подробнее</Button>
        </Row>
        <Row label="Тихие с ролью">
          <Button variant="outline" tone="destructive">
            Отозвать
          </Button>
          <Button variant="outline" tone="success">
            Сошлось
          </Button>
          <Button variant="outline" tone="warning">
            Проверить
          </Button>
        </Row>
        <Row label="С иконкой">
          <Button variant="outline">
            <Printer /> Печать
          </Button>
          <Button variant="ghost" size="icon" aria-label="Изменить">
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-sm" tone="destructive" aria-label="Удалить">
            <Trash2 />
          </Button>
        </Row>
        <Row label="Недоступна">
          <Button disabled>Принять</Button>
          <Button variant="outline" disabled>
            Изменить
          </Button>
        </Row>
        <div className="flex w-full flex-wrap items-center gap-3 rounded-lg bg-primary p-4">
          <Button variant="inverse">На синем</Button>
          <Button variant="inverse-outline">Вторая на синем</Button>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 md:hidden">
          <Button variant="outline" onClick={() => setFloat(!float)}>
            {float ? "Убрать плавающую кнопку" : "Плавающая кнопка"}
          </Button>
        </div>
        {float && (
          <FloatingAction icon={<Printer />} label="Печать" onClick={() => setFloat(false)} />
        )}
      </Stage>
    </Item>
  );
}

function Fields() {
  const [name, setName] = useState("Склад на Южной");
  const [inn, setInn] = useState("77012");
  const badInn = !/^(\d{10}|\d{12})$/.test(inn);
  return (
    <Item
      id="field"
      code="ui/field, ui/input"
      text="Ошибка стоит под своим полем и говорит, что исправить. Отказ всей формы — у кнопки отправки, форма остаётся открытой."
    >
      <Stage className="items-start">
        <div className="grid w-full gap-5 sm:grid-cols-2">
          <Field label="Название" hint="Так склад увидят сотрудники">
            <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="ИНН" error={badInn && "В ИНН 10 или 12 цифр"}>
            <Input
              inputMode="numeric"
              value={inn}
              maxLength={12}
              onChange={(e) => setInn(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <Field label="Номер склада">
            <Input value="U-104" disabled readOnly />
          </Field>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ds-comment">Комментарий</Label>
            <Input id="ds-comment" placeholder="Необязательно" maxLength={200} />
          </div>
        </div>
        <FormError>Не сохранилось: нет связи с сервером. Повторите через минуту.</FormError>
      </Stage>
    </Item>
  );
}

function Dates() {
  const [day, setDay] = useState(() => toIso(new Date()));
  const [range, setRange] = useState<DateRange>();
  const [time, setTime] = useState(13 * 60);
  return (
    <Item
      id="dates"
      code="ui/date-picker, ui/time-input"
      text="Свой календарь, неделя с понедельника. Время набирают цифрами: 1300 станет 13:00."
    >
      <Stage>
        <DatePicker aria-label="День" lang="ru" value={day} onChange={setDay} className="w-44" />
        <DateRangePicker
          aria-label="Период"
          lang="ru"
          placeholder="Период"
          value={range}
          onChange={setRange}
          className="w-60"
        />
        <TimeInput
          ariaLabel="Время"
          value={time}
          onChange={setTime}
          invalidText="Часы до 23, минуты до 59"
        />
      </Stage>
    </Item>
  );
}

export function Controls() {
  const [tab, setTab] = useState("work");
  const [scheme, setScheme] = useState("fbs");
  return (
    <Part id="controls" lead="Всё, на что нажимают и куда вводят. Это не картинки: попробуйте.">
      <Buttons />
      <Item
        id="segmented"
        code="ui/segmented"
        text="Единственный вид вкладок и отбора из двух–пяти вариантов. Больше вариантов — список."
      >
        <Stage>
          <Segmented
            ariaLabel="Раздел"
            size="md"
            value={tab}
            onChange={setTab}
            options={[
              { value: "work", label: "В работе" },
              { value: "done", label: "Готово" },
              { value: "all", label: "Все" },
            ]}
          />
        </Stage>
      </Item>
      <Fields />
      <Item
        id="select"
        code="ui/select"
        text="Один список на весь Уклад вместо системного. Открывается с клавиатуры, закрывается по Escape."
      >
        <Stage>
          <Select
            aria-label="Схема отгрузки"
            value={scheme}
            onChange={(e) => setScheme(e.target.value)}
            className="w-60"
          >
            <option value="fbs">FBS, заказы со склада</option>
            <option value="fbo">FBO, поставка площадке</option>
            <option value="dbs">DBS, доставка продавцом</option>
          </Select>
        </Stage>
      </Item>
      <Dates />
    </Part>
  );
}
