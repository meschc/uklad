/**
 * Рассылка о непрочитанном: Телеграм и письмо (миграция 007).
 *
 * Кабинет узнаёт о сообщении сам (Centrifugo и уведомление браузера). Эта
 * рассылка — для того, кто от кабинета отошёл:
 *   - Телеграм: сообщение пролежало непрочитанным минуту — одно уведомление
 *     на диалог, сколько бы сообщений ни пришло за проход;
 *   - письмо: непрочитанное лежит час — одно письмо обо всех диалогах сразу,
 *     и следующее не раньше чем через шесть часов. Только на подтверждённую
 *     почту: на чужой адрес, вписанный при регистрации, писать нельзя.
 *
 * Кому и о чём — решает `auth.chat_due`, отметку «сказали» ставит
 * `auth.chat_noticed` только после удачной отправки: упал Телеграм или почта
 * — следующий проход попробует снова. Исключение — заблокированный бот: туда
 * больше не шлём и привязку снимаем.
 *
 * Подключение — под ролью `uklad_notifier` (init.sql), а не приложения: у
 * приложения функций рассылки нет вовсе.
 *
 * Ни имени автора, ни текста сообщения наружу не уходит (Кирилл 28.11:
 * «уходят все данные из Уклада без имён и текстов»). Телеграм за рубежом:
 * имя и текст в нём — трансграничная передача (ст. 12 152-ФЗ). Письмо лежит
 * в чужом ящике навсегда, его пересылают и читают с общего адреса, а в
 * переписке склада с продавцом бывают телефоны и адреса покупателей. В
 * Телеграм — только «новое сообщение», в письмо — вид чата и число
 * непрочитанных; названия диалога (его пишет человек, бывает с именем)
 * нет. Текст и имя видны в кабинете; уведомление браузера — на своём
 * экране, его показ текста настраивается в профиле (`notify_preview`).
 */
/* global require, module, setInterval, URL */
/* eslint-disable @typescript-eslint/no-require-imports */
const { companyLeavesLetter } = require("./letters");

const TELEGRAM = { minAge: "1 minute", quiet: "0 seconds", every: 30_000 };
const EMAIL = { minAge: "1 hour", quiet: "6 hours", every: 5 * 60_000 };
const BATCH = 100;
/** В Телеграм — без имени, текста и названия диалога. */
function telegramText(row, appUrl) {
  const more = row.unread > 1 ? ` (непрочитанных: ${row.unread})` : "";
  return `Новое сообщение в Укладе${more}\n\nОткрыть чат: ${appUrl}`;
}

/** В письме — вид чата и сколько непрочитанных: без имени, текста и названия. */
function emailLetter(rows, appUrl) {
  const lines = rows.map((r) => {
    const n = Math.max(1, r.unread ?? 1);
    return `${r.kind === "support" ? "Чат с поддержкой" : "Чат в Укладе"} — непрочитанных: ${n}`;
  });
  return {
    subject:
      rows.length === 1 ? "Непрочитанное сообщение в Укладе" : "Непрочитанные сообщения в Укладе",
    text: [
      "Здравствуйте!",
      "",
      "В чатах кабинета вас ждут сообщения:",
      "",
      lines.join("\n"),
      "",
      `Открыть кабинет: ${appUrl}`,
      "",
      "Письмо приходит, если сообщение не прочитано час, и не чаще раза в шесть часов. Текст сообщений виден только в кабинете.",
    ].join("\n"),
  };
}

function createNotifier({ pool, telegram, mail, appUrl, log }) {
  const due = async (channel, cfg) =>
    (
      await pool.query(
        // Время — строкой: Date в JS теряет микросекунды, и отметка «сказали до»
        // оказалась бы раньше самого сообщения — о нём сказали бы снова.
        `SELECT *, upto::text AS upto_exact FROM auth.chat_due($1, $2::interval, $3::interval, $4)`,
        [channel, cfg.minAge, cfg.quiet, BATCH],
      )
    ).rows;

  const noticed = (channel, r) =>
    pool.query(`SELECT auth.chat_noticed($1, $2, $3, $4, $5)`, [
      channel,
      r.org_id,
      r.member_id,
      r.conversation_id,
      r.upto_exact,
    ]);

  /** Проход по Телеграму. Вернёт, сколько уведомлений ушло. */
  async function tickTelegram() {
    if (!telegram.enabled) return 0;
    let sent = 0;
    for (const r of await due("telegram", TELEGRAM)) {
      const out = await telegram.sendMessage(r.target, telegramText(r, appUrl));
      if (out.blocked) await pool.query(`SELECT auth.telegram_forget($1)`, [r.target]);
      if (out.ok || out.blocked) await noticed("telegram", r);
      if (out.ok) sent++;
    }
    return sent;
  }

  /** Проход по почте: одно письмо на человека обо всех его диалогах. */
  async function tickEmail() {
    if (!mail) return 0;
    const byMember = new Map();
    for (const r of await due("email", EMAIL)) {
      const list = byMember.get(r.member_id) ?? [];
      list.push(r);
      byMember.set(r.member_id, list);
    }
    let sent = 0;
    for (const rows of byMember.values()) {
      try {
        await mail.sendTo({ to: rows[0].target, ...emailLetter(rows, appUrl) });
      } catch (err) {
        log.error("[uklad] письмо о непрочитанном:", err.message);
        continue;
      }
      for (const r of rows) await noticed("email", r);
      sent++;
    }
    return sent;
  }

  /**
   * Владелец удаляет компанию — письма начальникам склада: сразу, за неделю и
   * за день (миграция 079). Не ушло — следующий проход попробует снова.
   */
  async function tickLeaving() {
    if (!mail) return 0;
    const { rows } = await pool.query(
      `SELECT *, leaves_at::text AS leaves_exact FROM auth.leaving_due($1)`,
      [BATCH],
    );
    let sent = 0;
    for (const r of rows) {
      try {
        const letter = companyLeavesLetter(new Date(r.leaves_at), r.step, new URL(appUrl).origin);
        await mail.sendTo({ to: r.email, ...letter });
      } catch (err) {
        log.error("[uklad] письмо об удалении компании:", err.message);
        continue;
      }
      await pool.query(`SELECT auth.leaving_noticed($1, $2, $3::smallint)`, [
        r.account_id,
        r.leaves_exact,
        r.step,
      ]);
      sent++;
    }
    return sent;
  }

  /** Проходы по таймеру. Следующий не начинается, пока не кончился прежний. */
  function start() {
    const every = (fn, ms) => {
      let busy = false;
      setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
          await fn();
        } catch (err) {
          log.error("[uklad] рассылка:", err.message);
        } finally {
          busy = false;
        }
      }, ms).unref();
    };
    every(tickTelegram, TELEGRAM.every);
    every(tickEmail, EMAIL.every);
    every(tickLeaving, EMAIL.every);
    every(() => pool.query(`SELECT auth.chat_purge()`), 86_400_000);
  }

  return { tickTelegram, tickEmail, tickLeaving, start };
}

module.exports = { createNotifier, telegramText, emailLetter };
