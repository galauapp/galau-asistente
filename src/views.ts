import type { UserLinks } from "./connections";

export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

const STYLE = `
:root{--bg:#fafaf7;--fg:#1c1b19;--muted:#6b6a66;--card:#fff;--line:#e6e4dd;--accent:#2f5d50}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#f0eee8;--muted:#9a9890;--card:#1f1f1d;--line:#34332f;--accent:#7fb3a3}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:1.6rem;margin:.2em 0}h2{font-size:1.1rem;margin:1.6em 0 .6em}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:12px 0}
.muted{color:var(--muted)}.btn{display:inline-block;background:var(--accent);color:#fff;border:0;border-radius:8px;padding:10px 16px;text-decoration:none;font:inherit;cursor:pointer}
.btn.ghost{background:transparent;color:var(--fg);border:1px solid var(--line)}
.pill{font-size:.75rem;border-radius:99px;padding:2px 8px;border:1px solid var(--line)}
header{display:flex;justify-content:space-between;align-items:center;gap:12px}
a{color:var(--accent)}
`;

export function page(title: string, body: string): Response {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export function landing(microsoft: boolean): Response {
  return page(
    "GALAU",
    `<h1>GALAU</h1>
<p class="muted">Tu asistente de correo y agenda. Piloto privado.</p>
<div class="card">
  <p>Conecta tu correo y tu calendario${microsoft ? " de Google o de Outlook" : " de Google"}. GALAU te dice qué importa, te propone respuestas y busca hueco para tus reuniones. <strong>Nada se envía sin que tú lo apruebes.</strong></p>
  <p class="muted">Los borradores los genera una inteligencia artificial.</p>
  <a class="btn" href="/auth/login">Conectar con Google</a>
  ${microsoft ? '<a class="btn ghost" href="/auth/microsoft/login">Conectar con Outlook</a>' : ""}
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

function fmt(iso: string): string {
  const d = new Date(iso);
  return isNaN(+d) ? iso : d.toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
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
<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:8px 0"><span><strong>${name}</strong> <span class="muted">${esc(on ? detail : ready ? "sin conectar" : "próximamente")}</span></span>
${on ? `<form method="post" action="/connections/disconnect"><input type="hidden" name="provider" value="${provider}"><button class="btn ghost">Desconectar</button></form>` : ready ? `<form method="post" action="/connections/${provider}"><button class="btn">Conectar</button></form>` : ""}</div>`;
  const input = (id: string, label: string, value: string | null, ph: string) => `
<label for="${id}" style="display:block;margin-top:8px">${label}</label>
<input id="${id}" name="${id}" type="url" value="${esc(value ?? "")}" placeholder="${ph}" style="width:100%;padding:10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font:inherit">`;
  return `<div class="card">
<div style="margin:8px 0"><strong>Google</strong> <span class="muted">${l.google ? "conectado" : "sin conectar"}</span></div>
${linked("Outlook", "microsoft", !!l.microsoft, l.microsoft ?? "", available.microsoft)}
${linked("Zoom", "zoom", l.zoom, "conectado", available.zoom)}
<form method="post" action="/settings/links"><p class="muted">Enlaces fijos: pega tu sala personal y GALAU la usará en las reuniones. Cualquiera que tenga el enlace puede intentar entrar, así que activa la sala de espera.</p>
${input("zoom", "Sala de Zoom", l.zoomLink, "https://zoom.us/j/…")}
${input("teams", "Reunión de Teams", l.teamsLink, "https://teams.live.com/meet/…")}
<button class="btn ghost" style="margin-top:12px">Guardar enlaces</button></form></div>`;
}

export function dashboard({ user, items, drafts, events, links, available, notice, error }: DashboardData): Response {
  const order: Record<string, number> = { alta: 0, media: 1, baja: 2, ignorar: 3 };
  const sorted = [...items].sort((a, b) => (order[a.priority ?? "media"] ?? 1) - (order[b.priority ?? "media"] ?? 1));
  const count = (p: string) => items.filter((i) => i.priority === p).length;
  const rows = sorted.length
    ? sorted
        .map(
          (i) => `<div class="card"><span class="pill">${esc(i.priority)}</span>${i.needs_reply ? ' <span class="pill">responder</span>' : ""}
<span class="pill">${esc(ACCOUNT[i.account])}</span><strong> ${esc(i.sender)}</strong> · ${esc(i.subject)}
<p class="muted">${esc(i.summary)}</p>${i.action ? `<p><strong>Sugerencia:</strong> ${esc(i.action)}</p>` : ""}</div>`
        )
        .join("")
    : `<div class="card muted">Aún no hay correos analizados. Pulsa "Revisar los últimos 30 correos" o espera a la próxima revisión automática (cada 30 minutos).</div>`;
  const draftRows = drafts.length
    ? drafts
        .map(
          (d) => `<div class="card"><strong>Para: ${esc(d.to_addr)}</strong><br>${esc(d.subject)} <span class="muted">· desde ${esc(ACCOUNT[d.account])}</span>
<form method="post" action="/drafts/send"><input type="hidden" name="id" value="${esc(d.id)}">
<textarea name="body" rows="7" style="width:100%;margin:8px 0;padding:10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font:inherit">${esc(d.body)}</textarea>
<button class="btn" onclick="return confirm('¿Enviar este correo?')">Aprobar y enviar</button>
<button class="btn ghost" formaction="/drafts/discard">Descartar</button></form>
<p class="muted">Borrador propuesto por IA. Puedes editarlo; no se envía nada sin que pulses el botón.</p></div>`
        )
        .join("")
    : `<div class="card muted">No hay borradores pendientes.</div>`;
  const eventRows = events.length
    ? events
        .map(
          (e) => `<div class="card"><strong>${esc(e.title)}</strong><br>${esc(fmt(e.start_at))} → ${esc(fmt(e.end_at))} (hora de Madrid)
<p class="muted">Invitados: ${esc(e.attendees || "ninguno")} · ${esc(VIDEO[e.video])} · calendario de ${esc(ACCOUNT[e.account])}</p>
<form method="post" action="/events/create"><input type="hidden" name="id" value="${esc(e.id)}">
<button class="btn" onclick="return confirm('¿Crear el evento y enviar la invitación a los asistentes?')">Aprobar y crear</button>
<button class="btn ghost" formaction="/events/discard">Descartar</button></form></div>`
        )
        .join("")
    : `<div class="card muted">No hay eventos pendientes. Pídele a GALAU en el chat que agende una reunión.</div>`;
  const banner = `${error ? `<div class="card" role="alert"><strong>Algo no ha funcionado.</strong> ${esc(error)}</div>` : ""}${notice ? `<div class="card" role="status">${esc(notice)}</div>` : ""}`;
  return page(
    "Panel · GALAU",
    `<header><div><h1>Panel</h1><span class="muted">${esc(user.email.startsWith("microsoft:") ? links.microsoft : user.email)}</span></div>
<form method="post" action="/auth/logout"><button class="btn ghost">Salir</button></form></header>
${banner}
<div class="card"><strong>Resumen:</strong> ${items.length} correos analizados · ${count("alta")} de prioridad alta · ${items.filter((i) => i.needs_reply).length} esperan tu respuesta · ${count("ignorar")} para ignorar.</div>
<form method="post" action="/triage/run" onsubmit="this.querySelector('button').textContent='Revisando… (puede tardar 20 s)'"><button class="btn">Revisar los últimos 30 correos</button></form>
<h2>Pregúntale a GALAU</h2>
<div class="card"><div id="log" style="max-height:320px;overflow:auto"></div>
<form id="chat" style="display:flex;gap:8px;margin-top:8px"><input id="msg" autocomplete="off" placeholder="Ej: ¿qué debería responder primero? ¿Qué tengo mañana en el calendario?" style="flex:1;min-width:0;padding:10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font:inherit"><button class="btn">Enviar</button></form></div>
<script>
const hist=[];const log=document.getElementById('log');
function add(who,t){const d=document.createElement('p');d.style.whiteSpace='pre-wrap';d.innerHTML='<strong></strong> <span></span>';d.children[0].textContent=who+':';d.children[1].textContent=t;log.appendChild(d);log.scrollTop=log.scrollHeight;return d}
document.getElementById('chat').addEventListener('submit',async e=>{e.preventDefault();const i=document.getElementById('msg');const m=i.value.trim();if(!m)return;i.value='';add('Tú',m);const w=add('GALAU','pensando…');
try{const r=await fetch('/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:m,history:hist})});const j=await r.json();w.children[1].textContent=j.reply;hist.push({role:'user',text:m},{role:'assistant',text:j.reply})}catch(x){w.children[1].textContent='Error de conexión'}});
</script>
<h2>Prioridades</h2>${rows}
<h2>Borradores pendientes de tu aprobación</h2>${draftRows}
<h2>Eventos pendientes de tu aprobación</h2>${eventRows}
<h2>Conexiones</h2>${connectionsCard(links, available)}
<h2>Tus datos</h2>
<form method="post" action="/account/delete" onsubmit="return confirm('Se borrarán todos tus datos. ¿Seguro?')">
<button class="btn ghost">Borrar mis datos y desconectar</button></form>`
  );
}
