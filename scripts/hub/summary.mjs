/**
 * Сводка для терминала хаба: что в работе, что ждёт Кирилла, чем кончилась
 * последняя сессия. Чистая функция от файлов карты — её и проверяет тест.
 */

/** Тексты карты пишут разные сессии: управляющие символы терминалу не отдаём. */
const clean = (s) =>
  String(s ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .trim();

const cut = (s, max = 96) => {
  const t = clean(s);
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

const block = (title, items, max = 8) => {
  if (!items.length) return [];
  const rest = items.length - max;
  return [
    "",
    title,
    ...items.slice(0, max).map((i) => `  • ${cut(i)}`),
    ...(rest > 0 ? [`  … и ещё ${rest}, все — в хабе`] : []),
  ];
};

export function summary({ version, commit, stale, nodes, checkpoints }) {
  const by = (status) =>
    nodes
      .filter((n) => n.status === status)
      .sort((a, b) => clean(b.updated).localeCompare(clean(a.updated)))
      .map((n) => n.title);
  const left = nodes.filter(
    (n) => n.launch === "before" && n.status && n.status !== "done" && n.id !== "launch",
  ).length;
  const last = [...checkpoints].sort((a, b) => b.id.localeCompare(a.id))[0];
  return [
    `Уклад ${clean(version)} · последняя правка: ${cut(commit)}`,
    ...stale.map((s) => `! Не обновилась папка ${s}: нет сети или в ней есть свои правки`),
    `До запуска осталось: ${left} · проверить: ${by("check").length}`,
    ...block("Ждёт тебя", [...by("question"), ...by("blocked")]),
    ...block("В работе", by("now")),
    ...(last
      ? [
          "",
          `Последняя сессия (${clean(last.date)}): ${cut(last.session ?? last.id)}`,
          `  ${cut(last.summary, 160)}`,
          ...block("Дальше", last.next ?? [], 5),
          ...block("Вопросы к тебе", last.questions ?? [], 5),
        ]
      : []),
  ].join("\n");
}
