// Клиент прогона на staging: те же запросы, что шлют кабинет и стол.
// Кука — своя банка на каждую «вкладку» (руководитель, стол), Origin —
// адрес сервера, компания — заголовком `X-Uklad-Org`, как в `api.ts`.

/** Одна «вкладка»: свои куки, своя компания. */
function session(base) {
  const jar = new Map();
  let org = null;
  async function call(path, body) {
    const res = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Origin: base,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
        ...(org ? { "X-Uklad-Org": org } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const at = pair.indexOf("=");
      const [k, v] = [pair.slice(0, at), pair.slice(at + 1)];
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    return { status: res.status, json: await res.json().catch(() => null) };
  }
  return {
    call,
    useOrg: (id) => void (org = id),
    get org() {
      return org;
    },
  };
}

/** Вход руководителя паролем и выбор единственной (или названной) компании. */
export async function login(base, email, password, orgName) {
  const s = session(base);
  const r = await s.call("/api/auth/login", { email, password });
  if (r.status !== 200) throw new Error(`вход: ${r.status} ${JSON.stringify(r.json)}`);
  const me = await s.call("/api/auth/me");
  const orgs = me.json?.orgs ?? [];
  const pick = orgName ? orgs.find((o) => o.name === orgName || o.id === orgName) : orgs[0];
  if (!pick) throw new Error(`компания не найдена: ${orgName ?? "(первая)"}`);
  s.useOrg(pick.id);
  return s;
}

export async function snapshot(s) {
  const r = await s.call("/api/cabinet/snapshot");
  if (r.status !== 200) throw new Error(`снимок: ${r.status}`);
  return r.json.snapshot; // { version, data } или null
}

/**
 * Дописать мир сценария в кабинет: списки — прежние плюс новые по id,
 * остальное — из мира. Целиком не заменяем: сервер справедливо примет
 * исчезновение половины заявок за сбой (`records_mass_delete`).
 */
export async function saveCabinet(s, world) {
  const cur = await snapshot(s);
  const data = { ...(cur?.data ?? {}) };
  for (const [k, v] of Object.entries(world)) {
    if (!Array.isArray(v) || !Array.isArray(data[k])) {
      data[k] = v;
      continue;
    }
    const ids = new Set(v.map((x) => x?.id));
    data[k] = [...data[k].filter((x) => !ids.has(x?.id)), ...v];
  }
  // Товар новой тары откуда-то пришёл: без ввода остатка сервер запись не
  // примет (`server/api/src/cabinet/stockBalance.js`).
  const had = new Set((cur?.data?.boxes ?? []).map((b) => b.id));
  const opening = (world.boxes ?? [])
    .filter((b) => !had.has(b.id))
    .flatMap((b) =>
      b.lines.map((l, i) => ({
        id: `open-${b.id}-${i}`,
        ...l,
        boxId: b.id,
        timestamp: Date.now(),
        opening: true,
      })),
    );
  data.receivingEvents = [...(data.receivingEvents ?? []), ...opening];
  const r = await s.call("/api/cabinet/snapshot", { version: cur?.version ?? 0, format: 8, data });
  if (r.status !== 200) throw new Error(`запись кабинета: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.version;
}

/**
 * Стол на устройстве `deviceRef`. Вход руководителя в этой «вкладке» гаснет
 * (как в браузере), поэтому стол — своя вкладка из той же банки.
 */
export async function bindDesk(s, deviceRef) {
  const r = await s.call("/api/cabinet/desks", { deviceRef, name: `Прогон ${deviceRef}` });
  if (r.status !== 200) throw new Error(`стол: ${r.status} ${JSON.stringify(r.json)}`);
  return s;
}

export const badge = async (s, staffRef) =>
  (await s.call("/api/cabinet/badges/issue", { staffRef })).json?.code;

export const atDesk = (desk, code) => desk.call("/api/cabinet/badges/check", { code });

export const ops = async (desk, list) => (await desk.call("/api/desk/ops", { ops: list })).json;
