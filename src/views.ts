import type { UserLinks } from "./connections";

export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

const STYLE = `
:root{--bg:#fafaf7;--fg:#1c1b19;--muted:#66655f;--card:#fff;--line:#e6e4dd;--accent:#2f5d50;--on-accent:#fff;--warn:#9a4a12}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#f0eee8;--muted:#a3a198;--card:#1f1f1d;--line:#34332f;--accent:#7fb3a3;--on-accent:#10201b;--warn:#f0a868}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;-webkit-text-size-adjust:100%;overflow-wrap:anywhere}
main{max-width:760px;margin:0 auto;padding:calc(16px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right)) calc(64px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left))}
main.app{padding-bottom:calc(88px + env(safe-area-inset-bottom))}
h1{font-size:1.6rem;margin:.2em 0}h2{font-size:1.1rem;margin:1.6em 0 .6em}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:12px 0}
.card>:first-child{margin-top:0}.card>:last-child{margin-bottom:0}.card p{margin:8px 0}
.muted{color:var(--muted)}
.btn{display:inline-block;flex:none;white-space:nowrap;min-height:44px;background:var(--accent);color:var(--on-accent);border:1px solid var(--accent);border-radius:8px;padding:9px 16px;text-decoration:none;font:inherit;cursor:pointer}
.btn.ghost{background:transparent;color:var(--fg);border-color:var(--line)}.btn:disabled{opacity:.6}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.field{display:block;width:100%;min-width:0;padding:10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font:inherit}
.pill{font-size:.75rem;border-radius:99px;padding:2px 8px;border:1px solid var(--line);color:var(--muted)}
.pill.alta{color:var(--warn);border-color:currentColor;font-weight:600}
.row{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:8px 0}
header{display:flex;justify-content:space-between;align-items:center;gap:12px}
summary{padding:12px 0;cursor:pointer}
a{color:var(--accent)}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.tabs{position:fixed;inset:auto 0 0;display:flex;justify-content:center;background:var(--card);border-top:1px solid var(--line);padding-bottom:env(safe-area-inset-bottom)}
.tabs button{flex:1;max-width:190px;min-height:56px;border:0;background:none;color:var(--muted);font:inherit;font-size:.8rem;cursor:pointer}
.tabs button[aria-current]{color:var(--accent);font-weight:600;box-shadow:inset 0 2px var(--accent)}
.tabs svg{display:block;margin:0 auto 2px;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#badge{display:inline-block;min-width:18px;border-radius:9px;background:var(--accent);color:var(--on-accent);font-size:.7rem;line-height:18px;padding:0 5px}
.msg{white-space:pre-wrap;margin:8px 0;padding:10px 14px;border-radius:14px;border:1px solid var(--line);background:var(--card);max-width:88%;width:fit-content}
.msg.me{margin-left:auto;background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
#chat{position:sticky;bottom:calc(57px + env(safe-area-inset-bottom));display:flex;gap:8px;padding:10px 0;background:var(--bg)}
`;

export function page(title: string, body: string, app = false): Response {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(title)}</title>
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="icon" href="/icon-192.png">
<meta name="apple-mobile-web-app-title" content="GALAU">
<meta name="theme-color" content="#fafaf7" media="(prefers-color-scheme:light)"><meta name="theme-color" content="#161615" media="(prefers-color-scheme:dark)">
<style>${STYLE}</style></head><body><main${app ? ' class="app"' : ""}>${body}</main></body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store", // contiene datos privados
      "Content-Security-Policy": "frame-ancestors 'none'", // nadie puede incrustar los botones de aprobar
    },
  });
}

/** Solo se muestra en un iPhone que aún no tiene la app en la pantalla de inicio. */
const INSTALL = `<div class="card" id="install" hidden><strong>Instala GALAU en tu iPhone</strong>
<p>Pulsa <strong>Compartir</strong> en Safari y elige <strong>Añadir a pantalla de inicio</strong>. Después abre GALAU desde el icono y entra con tu cuenta ahí.</p>
<button class="btn ghost" type="button">Ahora no</button></div>
<script>(()=>{const c=document.getElementById('install');let no;try{no=localStorage.getItem('galau_noinstall')}catch{}
if(/iPhone|iPod/.test(navigator.userAgent)&&!navigator.standalone&&!no)c.hidden=false;
c.querySelector('button').onclick=()=>{c.hidden=true;try{localStorage.setItem('galau_noinstall','1')}catch{}}})()</script>`;

export function landing(microsoft: boolean): Response {
  return page(
    "GALAU",
    `<h1>GALAU</h1>
<p class="muted">Tu asistente de correo y agenda. Piloto privado.</p>
${INSTALL}
<div class="card">
  <p>Conecta tu correo y tu calendario${microsoft ? " de Google o de Outlook" : " de Google"}. GALAU te dice qué importa, te propone respuestas y busca hueco para tus reuniones. <strong>Nada se envía sin que tú lo apruebes.</strong></p>
  <p class="muted">Los borradores los genera una inteligencia artificial.</p>
  <div class="actions"><a class="btn" href="/auth/login">Conectar con Google</a>
  ${microsoft ? '<a class="btn ghost" href="/auth/microsoft/login">Conectar con Outlook</a>' : ""}</div>
</div>
<p class="muted"><a href="/privacy">Privacidad</a></p>`
  );
}

export function privacy(): Response {
  return page(
    "Privacidad · GALAU",
    `<h1>Privacidad</h1>
<h2>Qué leemos</h2>
<p>Con tu permiso, el remitente, el asunto y un extracto de tus correos recientes o de los que pidas buscar, y los eventos de tu calendario, en las cuentas de Google o Microsoft que conectes. Si conectas Zoom, solo lo usamos para crear las reuniones que apruebes.</p>
<h2>Para qué</h2>
<p>Clasificar la prioridad de tus correos, resumirlos, proponer borradores y buscar huecos de reunión. Un modelo de IA (Claude, de Anthropic) procesa el texto para ello.</p>
<h2>Qué no hacemos</h2>
<p>No enviamos correos ni creamos reuniones sin tu aprobación expresa. No vendemos tus datos. No usamos tus correos para entrenar modelos.</p>
<h2>Cómo borrar tus datos</h2>
<p>Desde el panel, el botón «Borrar mis datos y desconectar» elimina todo lo guardado. También puedes revocar el acceso desde tu cuenta de Google, Microsoft o Zoom.</p>
<h2>Piloto</h2>
<p>Esto es una prueba con pocos usuarios. Puede fallar y los permisos de Google caducan cada 7 días: tendrás que volver a conectar.</p>
<p><a href="/">Volver</a></p>`
  );
}

export interface TriageRow {
  sender: string | null;
  subject: string | null;
  summary: string | null;
  action?: string | null;
  priority: string | null;
  needs_reply: number;
  account: string;
}

export interface EventRow {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  attendees: string;
  video: string;
  account: string;
}

/** "lunes, 4 de enero, 10:00–11:00"; si termina otro día, muestra ambas fechas. */
function when(start: string, end: string): string {
  const a = new Date(start), b = new Date(end);
  if (isNaN(+a) || isNaN(+b)) return `${start} – ${end}`;
  const f = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleString("es-ES", { timeZone: "Europe/Madrid", ...o });
  const day = (d: Date) => f(d, { weekday: "long", day: "numeric", month: "long" });
  const hour = (d: Date) => f(d, { hour: "2-digit", minute: "2-digit" });
  return day(a) === day(b) ? `${day(a)}, ${hour(a)}–${hour(b)}` : `${day(a)}, ${hour(a)} – ${day(b)}, ${hour(b)}`;
}

export interface DraftRow {
  id: string;
  to_addr: string;
  subject: string;
  body: string;
  account: string;
}

const ACCOUNT: Record<string, string> = { google: "Google", microsoft: "Outlook" };
const VIDEO: Record<string, string> = { meet: "con Google Meet", teams: "con Microsoft Teams", zoom: "con Zoom", ninguna: "sin videollamada" };

export interface DashboardData {
  user: { email: string; name: string | null };
  items: TriageRow[];
  drafts: DraftRow[];
  events: EventRow[];
  links: UserLinks;
  available: { microsoft: boolean; zoom: boolean };
  notice: string | null;
  error: string | null;
}

function connectionsCard(l: UserLinks, available: { microsoft: boolean; zoom: boolean }): string {
  const linked = (name: string, provider: "microsoft" | "zoom", on: boolean, detail: string, ready: boolean) => `
<div class="row"><span><strong>${name}</strong> <span class="muted">${esc(on ? detail : ready ? "sin conectar" : "próximamente")}</span></span>
${on ? `<form method="post" action="/connections/disconnect"><input type="hidden" name="provider" value="${provider}"><button class="btn ghost">Desconectar</button></form>` : ready ? `<form method="post" action="/connections/${provider}"><button class="btn">Conectar</button></form>` : ""}</div>`;
  const input = (id: string, label: string, value: string | null, ph: string) => `
<label for="${id}" style="display:block;margin-top:8px">${label}</label>
<input id="${id}" name="${id}" type="url" value="${esc(value ?? "")}" placeholder="${ph}" class="field">`;
  return `<div class="card">
<div style="margin:8px 0"><strong>Google</strong> <span class="muted">${l.google ? "conectado" : "sin conectar"}</span></div>
${linked("Outlook", "microsoft", !!l.microsoft, l.microsoft ?? "", available.microsoft)}
${linked("Zoom", "zoom", l.zoom, "conectado", available.zoom)}
<form method="post" action="/settings/links"><p class="muted">Enlaces fijos: pega tu sala personal y GALAU la usará en las reuniones. Cualquiera que tenga el enlace puede intentar entrar, así que activa la sala de espera.</p>
${input("zoom", "Sala de Zoom", l.zoomLink, "https://zoom.us/j/…")}
${input("teams", "Reunión de Teams", l.teamsLink, "https://teams.live.com/meet/…")}
<div class="actions"><button class="btn ghost">Guardar enlaces</button></div></form></div>`;
}

export function dashboard({ user, items, drafts, events, links, available, notice, error }: DashboardData): Response {
  const order: Record<string, number> = { alta: 0, media: 1, baja: 2, ignorar: 3 };
  const rank = (i: TriageRow) => order[i.priority ?? "media"] ?? 1;
  const sorted = [...items].sort((a, b) => rank(a) - rank(b));
  const mail = (i: TriageRow) => `<div class="card"><div><span class="pill ${i.priority === "alta" ? "alta" : ""}">${esc(i.priority)}</span>${i.needs_reply ? ' <span class="pill">responder</span>' : ""} <span class="pill">${esc(ACCOUNT[i.account])}</span></div>
<p><strong>${esc((i.sender ?? "").replace(/\s*<[^>]*>\s*$/, "").replace(/^"|"$/g, "") || i.sender)}</strong><br>${esc(i.subject)}</p>
<p class="muted">${esc(i.summary)}</p>${i.action ? `<p><strong>Sugerencia:</strong> ${esc(i.action)}</p>` : ""}</div>`;
  const top = sorted.filter((i) => rank(i) < 2);
  const rest = sorted.filter((i) => rank(i) >= 2);
  const mails = items.length
    ? `${top.map(mail).join("") || '<div class="card muted">Nada importante por ahora.</div>'}${rest.length ? `<details><summary>Menos importantes (${rest.length})</summary>${rest.map(mail).join("")}</details>` : ""}`
    : `<div class="card muted">Aún no hay correos analizados. Pulsa «Revisar correos» en la pestaña Hoy o espera a la próxima revisión automática (cada 30 minutos).</div>`;

  const eventRows = events
    .map(
      (e) => `<div class="card"><p class="muted">Reunión propuesta</p><strong>${esc(e.title)}</strong><br>${esc(when(e.start_at, e.end_at))} <span class="muted">(hora de Madrid)</span>
<p class="muted">Invitados: ${esc(e.attendees || "ninguno")} · ${esc(VIDEO[e.video])} · calendario de ${esc(ACCOUNT[e.account])}</p>
<form method="post" action="/events/create"><input type="hidden" name="id" value="${esc(e.id)}"><div class="actions">
<button class="btn" onclick="return confirm('¿Crear el evento y enviar la invitación a los asistentes?')">Aprobar y crear</button>
<button class="btn ghost" formaction="/events/discard">Descartar</button></div></form></div>`
    )
    .join("");
  const draftRows = drafts
    .map(
      (d) => `<div class="card"><p class="muted">Borrador escrito por IA · desde ${esc(ACCOUNT[d.account])}</p><strong>Para: ${esc(d.to_addr)}</strong><br>${esc(d.subject)}
<form method="post" action="/drafts/send"><input type="hidden" name="id" value="${esc(d.id)}">
<textarea name="body" id="d-${esc(d.id)}" aria-label="Texto del correo" rows="6" class="field" style="margin-top:8px">${esc(d.body)}</textarea><div class="actions">
<button class="btn" onclick="return confirm('¿Enviar este correo?')">Aprobar y enviar</button>
<button class="btn ghost" formaction="/drafts/discard">Descartar</button></div></form></div>`
    )
    .join("");
  const pending = drafts.length + events.length;
  const high = items.filter((i) => i.priority === "alta").length;
  const reply = items.filter((i) => i.needs_reply).length;
  const banner = `${error ? `<div class="card" role="alert"><strong>Algo no ha funcionado.</strong> ${esc(error)}</div>` : ""}${notice ? `<div class="card" role="status">${esc(notice)}</div>` : ""}`;
  const tab = (id: string, label: string, icon: string, extra = "") => `<button type="button" data-tab="${id}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${label}${extra}</button>`;

  return page(
    "GALAU",
    `${INSTALL}<div id="banner">${banner}</div>
<section id="hoy"><h1>Hoy</h1>
<div class="card"><p>${items.length ? `<strong>${high}</strong> de prioridad alta y <strong>${reply}</strong> por responder, de los últimos ${items.length} correos analizados.` : "Todavía no he revisado tu correo."}</p>
<form method="post" action="/triage/run" onsubmit="const b=this.querySelector('button');b.textContent='Revisando… (unos 20 s)';b.disabled=true"><button class="btn">Revisar correos</button></form></div>
<h2>Pendiente de tu aprobación</h2><div id="pending" data-n="${pending}">${eventRows}${draftRows}${pending ? "" : '<div class="card muted">Nada pendiente. Pídele a GALAU en el chat que escriba un correo o agende una reunión.</div>'}</div></section>
<section id="chatear"><h1>Chat</h1><div id="log" aria-live="polite"><p class="muted">Prueba con «¿qué debería responder primero?», «¿qué tengo mañana?» o «agenda una reunión el lunes a las 10».</p></div>
<form id="chat"><input id="msg" class="field" autocomplete="off" enterkeyhint="send" aria-label="Mensaje" placeholder="Pregúntale a GALAU"><button class="btn">Enviar</button></form></section>
<section id="correos"><h1>Correos</h1>${mails}</section>
<section id="ajustes"><h1>Ajustes</h1>
<div class="card row"><span>${esc(user.email.startsWith("microsoft:") ? links.microsoft : user.email)}</span><form method="post" action="/auth/logout" data-exit><button class="btn ghost">Salir</button></form></div>
<h2>Conexiones</h2>${connectionsCard(links, available)}
<h2>Tus datos</h2>
<form method="post" action="/account/delete" data-exit onsubmit="return confirm('Se borrarán todos tus datos. ¿Seguro?')">
<button class="btn ghost">Borrar mis datos y desconectar</button></form><p><a href="/privacy">Privacidad</a></p></section>
<nav class="tabs" aria-label="Secciones">
${tab("hoy", "Hoy", '<path d="M4 12l5 5L20 6"/>', ` <span id="badge"${pending ? "" : " hidden"}>${pending}</span>`)}
${tab("chatear", "Chat", '<path d="M4 5h16v11H9l-5 4z"/>')}
${tab("correos", "Correos", '<path d="M3 6h18v12H3zM3 7l9 7 9-7"/>')}
${tab("ajustes", "Ajustes", '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>')}
</nav>
<script>
const $=id=>document.getElementById(id),tabs=[...document.querySelectorAll('[data-tab]')];
const store={get(k){try{return sessionStorage.getItem(k)}catch{return null}},set(k,v){try{sessionStorage.setItem(k,v)}catch{}}};
function show(id,save=true){tabs.forEach(b=>{const on=b.dataset.tab===id;$(b.dataset.tab).hidden=!on;on?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current')});if(save)store.set('tab',id);scrollTo(0,id==='chatear'?document.body.scrollHeight:0)}
tabs.forEach(b=>b.onclick=()=>{$('banner').hidden=true;show(b.dataset.tab)});
if(location.search)history.replaceState(null,'','/dashboard');
document.querySelectorAll('[data-exit]').forEach(f=>f.addEventListener('submit',e=>{if(!e.defaultPrevented)try{sessionStorage.clear()}catch{}}));
let hist=[];try{hist=JSON.parse(store.get('chat')||'[]')}catch{}
function add(me,t){const d=document.createElement('div');d.className=me?'msg me':'msg';d.textContent=t;$('log').append(d);scrollTo(0,document.body.scrollHeight);return d}
hist.forEach(h=>add(h.role==='user',h.text));
show(tabs.some(b=>b.dataset.tab===store.get('tab'))?store.get('tab'):'hoy');
// Trae lo que GALAU acaba de proponer, sin perder el chat ni los borradores a medio editar
async function refresh(){const r=await fetch('/dashboard');if(!r.ok||r.redirected)return;const n=new DOMParser().parseFromString(await r.text(),'text/html').getElementById('pending');if(!n)return;
document.querySelectorAll('#pending textarea').forEach(t=>{const x=n.querySelector('#'+CSS.escape(t.id));if(x)x.textContent=t.value});
$('pending').replaceWith(document.adoptNode(n));$('badge').textContent=n.dataset.n;$('badge').hidden=n.dataset.n==='0'}
$('chat').addEventListener('submit',async e=>{e.preventDefault();const m=$('msg').value.trim(),b=e.target.querySelector('button');if(!m||b.disabled)return;$('msg').value='';b.disabled=true;add(true,m);const w=add(false,'Pensando…');
try{const r=await fetch('/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:m,history:hist})});if(r.redirected){location.href='/';return}
const j=await r.json();w.textContent=j.reply;hist.push({role:'user',text:m},{role:'assistant',text:j.reply});hist=hist.slice(-20);store.set('chat',JSON.stringify(hist));await refresh().catch(()=>{})}
catch{w.textContent='No hay conexión. Vuelve a intentarlo.'}b.disabled=false;scrollTo(0,document.body.scrollHeight)});
// La app instalada no tiene botón de recargar: se actualiza al volver tras 5 minutos
let left=0;document.addEventListener('visibilitychange',()=>{if(document.hidden){left=Date.now();return}
const editing=$('msg').value||[...document.querySelectorAll('textarea,input[type=url]')].some(t=>t.value!==t.defaultValue);
if(left&&Date.now()-left>3e5&&!editing&&!$('chat').querySelector('button').disabled)location.replace('/dashboard')});
</script>`,
    true
  );
}
