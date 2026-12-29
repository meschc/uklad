import { UkladAppTile, UkladLockup } from "@/components/brand/UkladLockup";
import { UkladIcon, UkladWordmark } from "@/components/brand/UkladLogo";
import { Item, Part, Rules, Stage } from "./parts";

export function Brand() {
  return (
    <Part id="brand" lead="«Четыре места»: четыре плитки под наклоном и звезда между ними.">
      <Item
        id="logo"
        code="brand/UkladLogo"
        text="Знак и слово под одним наклоном. На синем и на фото — белый целиком. Цвет знака #2563EB не меняется с темой."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Stage className="min-h-36 justify-center">
            <UkladWordmark label="Уклад" className="h-12" />
          </Stage>
          <div className="flex min-h-36 items-center justify-center rounded-xl bg-primary">
            <UkladWordmark label="Уклад, белый" tone="white" className="h-12" />
          </div>
        </div>
      </Item>
      <Item
        id="icon"
        code="brand/UkladLockup"
        text="Один знак без слова — белый на градиенте «Свет снизу», в форме iOS. Мельче 24 px и на печати — без градиента."
      >
        <Stage className="gap-x-8 gap-y-6">
          <UkladAppTile className="size-24" />
          <UkladAppTile className="size-14" />
          <UkladAppTile />
          <UkladLockup />
          <UkladIcon label="Знак Уклада" className="h-6" />
        </Stage>
      </Item>
    </Part>
  );
}

export function RulesPart() {
  return (
    <Part id="rules" lead="Коротко о том, что держит экраны одинаковыми.">
      <Item id="rules-look" text="Проверяем каждый новый экран по этому списку.">
        <Rules
          items={[
            [
              "Одна главная кнопка",
              "Синяя заливка только у неё. Активное и наведение — лёгкий синий тон с тонкой обводкой.",
            ],
            ["Жёлтый по делу", "Только то, что требует действия. Жёлтым по белому не пишем."],
            [
              "Текст без полутонов",
              "Два цвета: основной и второстепенный. Контраст в обеих темах не ниже 4,5 : 1.",
            ],
            ["Ноль и прочерк", "Ноль — посчитали, и пусто. Прочерк — ещё не считали или цены нет."],
            ["Отказ объясняет", "Рядом с «нельзя» всегда сказано, почему и что сделать."],
          ]}
        />
      </Item>
      <Item id="rules-risk" text="Чем труднее вернуть назад, тем строже переспрашиваем.">
        <Rules
          items={[
            ["Безопасное", "Сразу: открыть, напечатать, отфильтровать."],
            ["Можно вернуть", "Сразу, в уведомлении восемь секунд кнопка «Отменить»."],
            ["Меняет учёт", "Панель справа: что изменится и кого коснётся."],
            ["Не вернуть", "Панель справа, подтверждение вводом названия, только руководитель."],
          ]}
        />
      </Item>
      <Item
        id="rules-phone"
        text="Телефон — не уменьшенный компьютер: сначала решаем, что на нём нужно."
      >
        <Rules
          items={[
            ["Под палец", "Кнопки и поля не ниже 44 px. Действие видно без наведения."],
            ["Во всю строку", "Элемент шире половины строки занимает её целиком."],
            [
              "Карточка, а не столбик",
              "Главное крупно, остальное мельче. Пары «подпись — значение» подряд не ставим.",
            ],
            ["Снизу", "Короткие окна и меню выезжают снизу, к большому пальцу."],
          ]}
        />
      </Item>
    </Part>
  );
}
