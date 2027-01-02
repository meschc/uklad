import fs from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import type { Task } from "./data";
import { CLOSED } from "./marks";

/**
 * «Экспорт» — все данные проекта одним архивом (Кирилл 28.12; Node, грузит
 * `vite.hub.config.ts`). Zip пишем сами: формат на сорок строк, отдельная
 * библиотека ради него не нужна. Файлы, похожие на ключи и пароли, в архив не
 * попадают и названы в «ЧИТАЙ-МЕНЯ».
 */

type Entry = { name: string; body: Buffer };

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(entries: Entry[], now = new Date()): Buffer {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const { name, body } of entries) {
    const file = Buffer.from(name, "utf8");
    const data = deflateRawSync(body);
    // Общая часть обоих заголовков: версия, флаг «имя в UTF-8», сжатие, время, размеры.
    const meta = Buffer.alloc(26);
    meta.writeUInt16LE(20, 0);
    meta.writeUInt16LE(0x0800, 2);
    meta.writeUInt16LE(8, 4);
    meta.writeUInt16LE(time, 6);
    meta.writeUInt16LE(date, 8);
    meta.writeUInt32LE(crc32(body), 10);
    meta.writeUInt32LE(data.length, 14);
    meta.writeUInt32LE(body.length, 18);
    meta.writeUInt16LE(file.length, 22);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), meta, file, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    index.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), meta, tail, file);
    offset += 30 + file.length + data.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

const SECRET_NAME = /(^|\/)(\.[^/]*|[^/]*\.(key|pem|p12|pfx|age|kdbx)|id_(rsa|ed25519)[^/]*)$/i;
const SECRET_TEXT =
  /-----BEGIN [A-Z ]*PRIVATE KEY|AGE-SECRET-KEY-|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_\w{30,}|\bgithub_pat_\w{30,}|\bsk-[\w-]{30,}|\b(?:api[_-]?key|secret|token|password|пароль)["']?\s*[:=]\s*["']?(?=[\w+/-]*\d)[\w+/-]{24,}/i;

/** Файлы папки для архива; похожее на секрет — в `skipped`. */
function collect(root: string, as: string, skipped: string[], out: Entry[] = []): Entry[] {
  if (!fs.existsSync(root)) return out;
  for (const f of fs.readdirSync(root, { withFileTypes: true })) {
    if (f.name === ".git" || f.name === ".DS_Store" || f.name === "node_modules") continue;
    const from = path.join(root, f.name);
    const name = `${as}/${f.name}`;
    if (f.isDirectory()) collect(from, name, skipped, out);
    else if (f.isFile()) {
      const body = fs.readFileSync(from);
      if (SECRET_NAME.test(name) || SECRET_TEXT.test(body.toString("utf8"))) skipped.push(name);
      else out.push({ name, body });
    }
  }
  return out;
}

function tasksMd(tasks: Task[], marks: ({ id: string } & Record<string, string>)[]) {
  const lines = ["# Задачи", ""];
  for (const t of [...tasks].sort((a, b) => (a.order ?? 99) - (b.order ?? 99))) {
    const done = marks.find((m) => m.id === t.id);
    lines.push(
      `## ${t.title}${done?.[CLOSED] ? " (закрыта)" : ""}`,
      "",
      ...(t.note ? [t.note, ""] : []),
    );
    for (const s of t.steps) {
      lines.push(`- [${done?.[s.id] ? "x" : " "}] **${s.title}**${s.d ? ` ${s.d}` : ""}`);
      if (s.href) lines.push(`  ${s.href}`);
      if (s.copy) lines.push("", ...s.copy.split("\n").map((l) => `  > ${l}`), "");
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function buildArchive(src: {
  repo: string;
  hub: string;
  mapMd: string;
  texts: unknown;
  tasks: Task[];
  marks: ({ id: string } & Record<string, string>)[];
}): Buffer {
  const skipped: string[] = [];
  const text = (name: string, body: string) => ({ name, body: Buffer.from(body, "utf8") });
  const files = [
    ...collect(path.join(src.hub, "files"), "документы", skipped),
    ...collect(path.join(src.hub, "trash"), "корзина", skipped),
    ...collect(path.join(src.hub, "memory"), "память", skipped),
    ...collect(path.join(src.hub, "map"), "данные карты", skipped),
    ...collect(path.join(src.repo, "docs"), "документы репозитория", skipped),
    ...collect(path.join(src.repo, "server/db/migrations"), "база", skipped),
  ];
  const readme = `# Уклад, выгрузка ${new Date().toLocaleDateString("ru")}

Внутри финансы и юридические документы: не пересылай архив целиком и не выкладывай.

- карта.md — карта продукта, что осталось до запуска, таблицы и список документов
- задачи.md — твои задачи с шагами и отметками
- документы, корзина, память — закрытые документы хаба
- документы репозитория — docs из открытого репозитория
- база — миграции: какие таблицы есть и как менялись (данных складов здесь нет)
- тексты.json — строки интерфейса на русском и английском
- данные карты — то же, что карта.md, в исходных файлах

${skipped.length ? `Не вошло, похоже на ключи или пароли:\n${skipped.map((s) => `- ${s}`).join("\n")}` : "Файлов, похожих на ключи и пароли, не нашлось."}
`;
  return zip([
    text("ЧИТАЙ-МЕНЯ.md", readme),
    text("карта.md", src.mapMd),
    text("задачи.md", tasksMd(src.tasks, src.marks)),
    text("тексты.json", JSON.stringify(src.texts, null, 2)),
    ...files,
  ]);
}
