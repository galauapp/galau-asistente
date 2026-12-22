// Prueba de extremo a extremo con los servicios externos simulados: npm test
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const out = await build({ entryPoints: ["src/index.ts"], bundle: true, format: "esm", write: false, target: "es2022" });
const calls = [];
const cfg = { teamsAllowed: true, msId: "ms-1", msEmail: "ana@empresa.com", failEvent: false, gmailCount: 3, claude: null, googleDown: false };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
let rot = 0;

async function outbound(req) {
  const u = new URL(req.url);
  const text = req.method === "GET" ? "" : await req.text();
  calls.push({ method: req.method, url: u, body: text, headers: Object.fromEntries(req.headers) });
  const p = u.host + u.pathname;
  if (p === "oauth2.googleapis.com/token") return cfg.googleDown ? json({ error: "invalid_grant" }, 400) : json({ access_token: "g", refresh_token: "gr", scope: "x" });
  if (p === "openidconnect.googleapis.com/v1/userinfo") return json({ email: "gab@gmail.com", name: "Gab" });
  if (p === "login.microsoftonline.com/common/oauth2/v2.0/token") return json({ access_token: "m", refresh_token: `mr${++rot}` });
  if (p === "zoom.us/oauth/token") return json({ access_token: "z", refresh_token: `zr${++rot}` });
  if (p === "api.zoom.us/v2/users/me/meetings") return json({ join_url: "https://us05web.zoom.us/j/999" }, 201);
  if (u.host === "gmail.googleapis.com") {
    if (u.pathname.endsWith("/send")) return json({ id: "s" });
    if (u.pathname.endsWith("/messages")) return json({ messages: Array.from({ length: cfg.gmailCount }, (_, i) => ({ id: `g${i}`, threadId: `t${i}` })) });
    const id = u.pathname.split("/").pop();
    return json({ id, threadId: "t" + id.slice(1), snippet: "hola", payload: { headers: [{ name: "From", value: "Juan <juan@x.com>" }, { name: "Subject", value: "Presupuesto" }] } });
  }
  if (p.startsWith("www.googleapis.com/calendar/v3/freeBusy")) return json({ calendars: { primary: { busy: [{ start: "a", end: "b" }] } } });
  if (p.includes("www.googleapis.com/calendar/v3/calendars/primary/events")) {
    if (req.method === "POST") return cfg.failEvent ? json({}, 500) : json({ htmlLink: "https://cal/g", hangoutLink: "https://meet.google.com/abc" });
    return json({ items: [] });
  }
  if (u.host === "graph.microsoft.com") {
    if (u.pathname === "/v1.0/me") return json({ id: cfg.msId, mail: cfg.msEmail, displayName: "Ana" });
    if (u.pathname.endsWith("/sendMail")) return new Response(null, { status: 202 });
    if (u.pathname.endsWith("/messages")) return json({ value: [{ id: "AAMk_1", conversationId: "c", subject: "Contrato", bodyPreview: "x", from: { emailAddress: { name: "Eva", address: "eva@y.com" } } }] });
    if (u.pathname.endsWith("/calendarView")) return json({ value: [
      { subject: "Ocupado", start: { dateTime: "2027-01-04T10:00:00.0000000" }, end: { dateTime: "2027-01-04T11:00:00.0000000" }, showAs: "busy" },
      { subject: "Libre", start: { dateTime: "2027-01-04T12:00:00.0000000" }, end: { dateTime: "2027-01-04T13:00:00.0000000" }, showAs: "free" }] });
    if (u.pathname.endsWith("/me/calendar")) return json({ allowedOnlineMeetingProviders: [cfg.teamsAllowed ? "teamsForBusiness" : "skypeForConsumer"] });
    if (u.pathname.endsWith("/me/events")) return json({ webLink: "https://outlook/e", onlineMeeting: cfg.teamsAllowed ? { joinUrl: "https://teams.microsoft.com/l/1" } : null }, 201);
  }
  if (u.host === "api.anthropic.com") {
    const b = JSON.parse(text);
    if (b.tools) return json(cfg.claude(b));
    const n = (b.messages[0].content.match(/<correo /g) ?? []).length;
    return json({ content: [{ type: "text", text: JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: String(i + 1), priority: "alta", summary: "s", action: "a", needs_reply: true, draft: "Vale" }))) }] });
  }
  throw new Error("sin simular: " + req.url);
}

const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true, script: out.outputFiles[0].text, compatibilityDate: "2026-12-01", d1Databases: ["DB"], outboundService: outbound,
  bindings: { GOOGLE_CLIENT_ID: "gid\n", GOOGLE_CLIENT_SECRET: "gs", ENCRYPTION_KEY: "x".repeat(40), ANTHROPIC_API_KEY: "k", MICROSOFT_CLIENT_ID: "mid", MICROSOFT_CLIENT_SECRET: "ms", ZOOM_CLIENT_ID: "zid", ZOOM_CLIENT_SECRET: "zs" },
}));
const db = await mf.getD1Database("DB");
const sql = readFileSync("schema.sql", "utf8").replace(/--.*$/gm, "");
for (const s of sql.split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();
// Estado de producción antes de este cambio
await db.prepare("ALTER TABLE triage_items ADD COLUMN action TEXT").run();
await db.prepare("CREATE TABLE events_pending (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL, attendees TEXT NOT NULL, description TEXT, meet INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'pending', link TEXT, created_at INTEGER NOT NULL)").run();
await db.prepare("INSERT INTO users VALUES ('u1','gab@gmail.com','Gab',1)").run();
await db.prepare("INSERT INTO events_pending VALUES ('old','u1','Antiguo','2027-01-04T10:00:00+01:00','2027-01-04T11:00:00+01:00','',NULL,1,'pending',NULL,1)").run();

const O = "https://galau.test";
function client() {
  const jar = {};
  const go = async (path, init = {}) => {
    const r = await mf.dispatchFetch(O + path, { redirect: "manual", ...init, headers: { ...(init.headers ?? {}), cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ") } });
    const c = r.headers.get("set-cookie");
    if (c) { const [k, v] = c.split(";")[0].split("="); jar[k] = v; }
    return r;
  };
  const post = (path, o = {}) => go(path, { method: "POST", body: new URLSearchParams(o).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });
  const oauth = async (start, cb) => go(`${cb}?code=c&state=${new URL(start.headers.get("location")).searchParams.get("state")}`);
  return { jar, go, post, oauth };
}
const loc = (r) => decodeURIComponent(r.headers.get("location") ?? "");
const one = (q, ...a) => db.prepare(q).bind(...a).first();
const last = (s) => calls.filter((c) => c.url.href.includes(s)).at(-1);
const tests = [];
const t = (n, f) => tests.push([n, f]);

const g = client();
t("login de Google conserva el usuario y migra", async () => {
  const s = await g.go("/auth/login");
  assert.match(s.headers.get("location"), /client_id=gid&/);
  assert.equal(loc(await g.oauth(s, "/auth/callback")), "/dashboard");
  assert.equal((await one("SELECT COUNT(*) n FROM users")).n, 1);
  const html = await (await g.go("/dashboard")).text();
  assert.match(html, /Antiguo/); assert.match(html, /con Google Meet · calendario de Google/); assert.match(html, /Conexiones/);
  assert.match(html, /10:00–11:00/); assert.match(html, /manifest\.webmanifest/);
});
t("el estado OAuth exige el mismo navegador y proveedor", async () => {
  const a = client(), b = client();
  const s = await a.go("/auth/login");
  assert.equal((await b.oauth(s, "/auth/callback")).status, 400);
  const s2 = await a.go("/auth/login");
  assert.equal((await a.oauth(s2, "/auth/microsoft/callback")).status, 400);
});
t("conectar Outlook y Zoom, con tokens cifrados", async () => {
  assert.equal(loc(await g.oauth(await g.post("/connections/microsoft"), "/auth/microsoft/callback")), "/dashboard?linked=1");
  assert.equal(loc(await g.oauth(await g.post("/connections/zoom"), "/auth/zoom/callback")), "/dashboard?linked=1");
  assert.match(last("zoom.us/oauth/token").headers.authorization, /^Basic /);
  const { results } = await db.prepare("SELECT * FROM connections").all();
  assert.equal(results.length, 2);
  for (const r of results) assert.doesNotMatch(r.refresh_token_enc, /^[mz]r/);
  assert.match(await (await g.go("/dashboard")).text(), /ana@empresa\.com/);
});
t("triaje de ambas cuentas sin duplicados", async () => {
  assert.equal(loc(await g.post("/triage/run")), O + "/dashboard?ok=4");
  assert.equal(loc(await g.post("/triage/run")), O + "/dashboard?ok=0");
  assert.equal((await one("SELECT account FROM triage_items WHERE gmail_message_id='AAMk_1'")).account, "microsoft");
});
t("los borradores salen por su cuenta y una sola vez", async () => {
  const m = await one("SELECT id FROM drafts WHERE account='microsoft'");
  const before = calls.filter((c) => c.url.href.includes("sendMail")).length;
  const rs = await Promise.all([g.post("/drafts/send", { id: m.id, body: "Editado" }), g.post("/drafts/send", { id: m.id, body: "Editado" })]);
  assert.equal(rs.filter((r) => loc(r).endsWith("sent=1")).length, 1);
  assert.equal(calls.filter((c) => c.url.href.includes("sendMail")).length, before + 1);
  const b = JSON.parse(last("sendMail").body);
  assert.equal(b.message.toRecipients[0].emailAddress.address, "eva@y.com"); assert.equal(b.message.body.content, "Editado");
  const d = await one("SELECT id FROM drafts WHERE account='google' AND status='pending'");
  await g.post("/drafts/send", { id: d.id });
  assert.match(last("messages/send").body, /threadId/);
});
const say = async (input, name = "proponer_evento") => {
  let result;
  cfg.claude = (b) => {
    const l = b.messages.at(-1);
    if (Array.isArray(l.content)) { result = JSON.parse(l.content[0].content); return { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }; }
    return { stop_reason: "tool_use", content: [{ type: "tool_use", id: "1", name, input }] };
  };
  await g.go("/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "hola" }) });
  return result;
};
const ev = (videollamada, extra = {}) => ({ titulo: "R", inicio: "2027-01-04T16:00:00+01:00", fin: "2027-01-04T16:30:00+01:00", invitados: "l@x.com", videollamada, ...extra });
const newest = () => one("SELECT * FROM events_pending WHERE status='pending' AND id<>'old' ORDER BY rowid DESC LIMIT 1");
const approve = async () => { const e = await newest(); const r = await g.post("/events/create", { id: e.id }); return [loc(r), await one("SELECT * FROM events_pending WHERE id=?", e.id)]; };
t("evento antiguo sigue creándose con Meet", async () => {
  assert.match(loc(await g.post("/events/create", { id: "old" })), /created=1/);
  assert.match(last("calendars/primary/events").body, /hangoutsMeet/);
});
t("Teams de empresa: evento en Outlook, en UTC", async () => {
  assert.equal((await say(ev("teams"))).calendario, "microsoft");
  const [l, e] = await approve();
  assert.match(l, /created=1/); assert.equal(e.link, "https://teams.microsoft.com/l/1");
  const b = JSON.parse(last("/me/events").body);
  assert.equal(b.start.dateTime, "2027-01-04T15:00:00"); assert.equal(b.onlineMeetingProvider, "teamsForBusiness");
});
t("Teams personal: explica y no crea nada; con enlace fijo funciona", async () => {
  cfg.teamsAllowed = false;
  await say(ev("teams"));
  const n = calls.filter((c) => c.method === "POST" && c.url.pathname.endsWith("/me/events")).length;
  const [l, e] = await approve();
  assert.match(l, /cuentas de empresa/); assert.equal(e.status, "pending");
  assert.equal(calls.filter((c) => c.method === "POST" && c.url.pathname.endsWith("/me/events")).length, n);
  await g.post("/settings/links", { zoom: "", teams: "https://teams.live.com/meet/123" });
  const [l2, e2] = await approve();
  assert.match(l2, /created=1/); assert.equal(e2.link, "https://teams.live.com/meet/123");
});
t("Zoom: si falla el calendario, el reintento reutiliza la reunión", async () => {
  await say(ev("zoom"));
  cfg.failEvent = true;
  const [l] = await approve();
  assert.match(l, /err=/);
  cfg.failEvent = false;
  const [l2, e] = await approve();
  assert.match(l2, /created=1/); assert.equal(e.link, "https://us05web.zoom.us/j/999");
  assert.equal(calls.filter((c) => c.url.host === "api.zoom.us").length, 1);
  assert.equal(JSON.parse(last("api.zoom.us").body).duration, 30);
  assert.match(last("calendars/primary/events").body, /us05web/);
});
t("huecos: une calendarios y avisa si una cuenta falla", async () => {
  const i = { desde: "2027-01-04T08:00:00+01:00", hasta: "2027-01-04T18:00:00+01:00" };
  let r = await say(i, "ver_ocupado");
  assert.deepEqual(r.find((x) => x.cuenta === "microsoft").resultados, [{ start: "2027-01-04T10:00:00Z", end: "2027-01-04T11:00:00Z" }]);
  cfg.googleDown = true;
  r = await say(i, "ver_ocupado");
  assert.match(r.find((x) => x.cuenta === "google").error, /NO SE PUDO/);
  cfg.googleDown = false;
});
t("enlaces fijos falsos se rechazan", async () => {
  for (const zoom of ["https://zoom.us.malo.com/j/1", "javascript:alert(1)", "http://zoom.us/j/1", "https://zoom.us@malo.com/"]) assert.match(loc(await g.post("/settings/links", { zoom, teams: "" })), /no es válido/);
});
t("login con Microsoft no entra en la cuenta de otro por el correo", async () => {
  cfg.msId = "ms-2"; cfg.msEmail = "gab@gmail.com";
  const x = client();
  assert.equal(loc(await x.oauth(await x.go("/auth/microsoft/login"), "/auth/microsoft/callback")), "/dashboard");
  assert.equal((await one("SELECT COUNT(*) n FROM users")).n, 2);
  assert.doesNotMatch(await (await x.go("/dashboard")).text(), /Presupuesto/);
  assert.match(loc(await x.post("/connections/disconnect", { provider: "microsoft" })), /forma de entrar/);
  assert.equal((await g.oauth(await g.post("/connections/microsoft"), "/auth/microsoft/callback")).status, 409);
  const again = client();
  await again.oauth(await again.go("/auth/microsoft/login"), "/auth/microsoft/callback");
  assert.equal((await one("SELECT COUNT(*) n FROM users")).n, 2);
  await x.post("/account/delete");
  assert.equal((await one("SELECT COUNT(*) n FROM connections WHERE subject='ms-2'")).n, 0);
});
t("el cron respeta 50 peticiones", async () => {
  for (let i = 0; i < 8; i++) {
    await db.prepare("INSERT INTO users VALUES (?,?,'',1)").bind("c" + i, `c${i}@x.com`).run();
    await db.prepare("INSERT INTO google_tokens SELECT ?, refresh_token_enc, scopes, 1 FROM google_tokens WHERE user_id='u1'").bind("c" + i).run();
  }
  cfg.gmailCount = 30;
  const n = calls.length;
  const w = await mf.getWorker();
  assert.equal((await w.scheduled({ cron: "*/30 * * * *", scheduledTime: new Date() })).outcome, "ok");
  await new Promise((r) => setTimeout(r, 500));
  const used = calls.length - n;
  console.log("       peticiones del cron:", used);
  assert.ok(used > 20 && used <= 50, `usadas ${used}`);
});

// Uso real en un navegador con tamaño de iPhone (se omite si no hay Playwright)
let pw = null;
try { pw = (await import("node:module")).createRequire(import.meta.url)("playwright"); } catch {}
if (pw) t("panel en iPhone: pestañas, chat y propuesta sin recargar", async () => {
  cfg.googleDown = false; cfg.gmailCount = 3;
  const b = await pw.chromium.launch();
  const ctx = await b.newContext({ ...pw.devices["iPhone 14"] });
  const errors = [];
  await ctx.route("**/*", async (route) => {
    const q = route.request(), u = new URL(q.url());
    if (u.origin !== O) return route.abort();
    if (/\.(png|webmanifest)$/.test(u.pathname)) return route.fulfill({ body: readFileSync("public" + u.pathname) });
    const r = await g.go(u.pathname + u.search, { method: q.method(), body: q.postData() ?? undefined, headers: q.postData() ? { "content-type": q.headers()["content-type"] } : {} });
    if (r.status >= 300 && r.status < 400) return route.fulfill({ status: 200, contentType: "text/html", body: `<script>location.replace(${JSON.stringify(new URL(r.headers.get("location"), O).href)})</script>` });
    return route.fulfill({ status: r.status, contentType: r.headers.get("content-type"), body: await r.text() });
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => d.accept());
  const shot = async (n) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${n}.png` });
  await page.goto(O + "/"); await shot("0-inicio");
  await page.goto(O + "/dashboard");
  assert.ok(await page.locator("#install").isVisible()); await page.getByText("Ahora no").click();
  const n0 = Number(await page.locator("#badge").textContent());
  await shot("1-hoy");
  await page.locator("#pending textarea").first().fill("Texto a medias");
  await page.getByRole("button", { name: "Chat" }).click();
  cfg.claude = (x) => Array.isArray(x.messages.at(-1).content) ? { stop_reason: "end_turn", content: [{ type: "text", text: "He preparado la reunión. Apruébala en la pestaña Hoy." }] } : { stop_reason: "tool_use", content: [{ type: "tool_use", id: "1", name: "proponer_evento", input: ev("meet", { titulo: "Café con Laura" }) }] };
  await page.locator("#msg").fill("agenda un café"); await page.locator("#chat button").click();
  await page.getByText("He preparado la reunión").waitFor();
  await page.waitForFunction((n) => Number(document.getElementById("badge").textContent) === n + 1, n0);
  await shot("2-chat");
  await page.getByRole("button", { name: "Hoy" }).click();
  assert.equal(await page.locator("#pending textarea").first().inputValue(), "Texto a medias");
  await shot("3-propuesta");
  await page.locator("#pending .card", { hasText: "Café con Laura" }).getByText("Aprobar y crear").click();
  await page.getByText("Evento creado en tu calendario").waitFor();
  for (const [name, f] of [["Correos", "4-correos"], ["Ajustes", "5-ajustes"], ["Chat", "6-chat"]]) {
    await page.getByRole("button", { name, exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, name + " se desborda");
    assert.equal(await page.getByText("Evento creado en tu calendario").isVisible(), false);
    assert.deepEqual(await page.locator(".btn:visible").evaluateAll((x) => x.filter((b) => b.offsetHeight > 50).map((b) => b.textContent)), []);
    await shot(f);
  }
  assert.ok(await page.getByText("He preparado la reunión").isVisible());
  await page.emulateMedia({ colorScheme: "dark" }); await page.getByRole("button", { name: "Hoy" }).click(); await shot("7-oscuro");
  assert.deepEqual(errors, []);
  await b.close();
});

let bad = 0;
for (const [n, f] of tests) {
  try { await f(); console.log("ok   ", n); } catch (e) { bad++; console.log("FALLO", n, "\n     ", e.message); }
}
await mf.dispose();
process.exit(bad ? 1 : 0);
