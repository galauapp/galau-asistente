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

export function landing(): Response {
  return page(
    "GALAU",
    `<h1>GALAU</h1>
<p class="muted">Tu asistente de correo y agenda. Piloto privado.</p>
<div class="card">
  <p>Conecta tu Gmail y tu Google Calendar. GALAU te dice qué importa, te propone respuestas y busca hueco para tus reuniones. <strong>Nada se envía sin que tú lo apruebes.</strong></p>
  <p class="muted">Los borradores los genera una inteligencia artificial.</p>
  <a class="btn" href="/auth/login">Conectar con Google</a>
</div>
<p class="muted"><a href="/privacy">Privacidad</a></p>`
  );
}

export function privacy(): Response {
  return page(
    "Privacidad · GALAU",
    `<h1>Privacidad</h1>
<h2>Qué leemos</h2>
<p>Con tu permiso, el asunto, remitente y contenido de tus correos recientes y tu calendario (solo ocupado/libre y los eventos que creamos).</p>
<h2>Para qué</h2>
<p>Clasificar la prioridad de tus correos, resumirlos, proponer borradores y buscar huecos de reunión. Un modelo de IA (Claude, de Anthropic) procesa el texto para ello.</p>
<h2>Qué no hacemos</h2>
<p>No enviamos correos sin tu aprobación expresa. No vendemos tus datos. No usamos tus correos para entrenar modelos.</p>
<h2>Cómo borrar tus datos</h2>
<p>Desde el panel, el botón «Borrar mis datos y desconectar» elimina todo lo guardado. También puedes revocar el acceso en tu cuenta de Google.</p>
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
}

export interface EventRow {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  attendees: string;
  meet: number;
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
}

export function dashboard(
  user: { email: string; name: string | null },
  items: TriageRow[],
  drafts: DraftRow[] = [],
  ok: string | null = null,
  err: string | null = null,
  sent = false,
  events: EventRow[] = [],
  created = false
): Response {
  const order: Record<string, number> = { alta: 0, media: 1, baja: 2, ignorar: 3 };
  const sorted = [...items].sort((a, b) => (order[a.priority ?? "media"] ?? 1) - (order[b.priority ?? "media"] ?? 1));
  const count = (p: string) => items.filter((i) => i.priority === p).length;
  const rows = sorted.length
    ? sorted
        .map(
          (i) => `<div class="card"><span class="pill">${esc(i.priority)}</span>${i.needs_reply ? ' <span class="pill">responder</span>' : ""}
<strong> ${esc(i.sender)}</strong> · ${esc(i.subject)}
<p class="muted">${esc(i.summary)}</p>${i.action ? `<p><strong>Sugerencia:</strong> ${esc(i.action)}</p>` : ""}</div>`
        )
        .join("")
    : `<div class="card muted">Aún no hay correos analizados. Pulsa "Revisar ahora" o espera a la próxima revisión automática (cada 30 minutos).</div>`;
  const draftRows = drafts.length
    ? drafts
        .map(
          (d) => `<div class="card"><strong>Para: ${esc(d.to_addr)}</strong><br>${esc(d.subject)}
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
<p class="muted">Invitados: ${esc(e.attendees || "ninguno")} · ${e.meet ? "con enlace de Google Meet" : "sin videollamada"}</p>
<form method="post" action="/events/create"><input type="hidden" name="id" value="${esc(e.id)}">
<button class="btn" onclick="return confirm('¿Crear el evento y enviar la invitación a los asistentes?')">Aprobar y crear</button>
<button class="btn ghost" formaction="/events/discard">Descartar</button></form></div>`
        )
        .join("")
    : `<div class="card muted">No hay eventos pendientes. Pídele a GALAU en el chat que agende una reunión.</div>`;
  const banner = err
    ? `<div class="card">No se pudo revisar: ${esc(err)}. Si dice token_caducado, sal y vuelve a entrar con Google (en modo prueba la conexión caduca cada 7 días).</div>`
    : created
      ? `<div class="card">Evento creado en tu calendario. Los invitados recibirán la invitación de Google.</div>`
      : sent
      ? `<div class="card">Correo enviado.</div>`
      : ok !== null
      ? `<div class="card">Revisión terminada: ${esc(ok)} correos nuevos analizados.</div>`
      : "";
  return page(
    "Panel · GALAU",
    `<header><div><h1>Panel</h1><span class="muted">${esc(user.email)}</span></div>
<form method="post" action="/auth/logout"><button class="btn ghost">Salir</button></form></header>
${banner}
<div class="card"><strong>Resumen:</strong> ${items.length} correos analizados · ${count("alta")} de prioridad alta · ${items.filter((i) => i.needs_reply).length} esperan tu respuesta · ${count("ignorar")} para ignorar.</div>
<form method="post" action="/triage/run" onsubmit="this.querySelector('button').textContent='Revisando… (puede tardar 20 s)'"><button class="btn">Revisar los últimos 30 correos</button></form>
<h2>Pregúntale a GALAU</h2>
<div class="card"><div id="log" style="max-height:320px;overflow:auto"></div>
<form id="chat" style="display:flex;gap:8px;margin-top:8px"><input id="msg" autocomplete="off" placeholder="Ej: ¿qué debería responder primero? ¿Qué tengo mañana en el calendario?" style="flex:1;padding:10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font:inherit"><button class="btn">Enviar</button></form></div>
<script>
const hist=[];const log=document.getElementById('log');
function add(who,t){const d=document.createElement('p');d.style.whiteSpace='pre-wrap';d.innerHTML='<strong></strong> <span></span>';d.children[0].textContent=who+':';d.children[1].textContent=t;log.appendChild(d);log.scrollTop=log.scrollHeight;return d}
document.getElementById('chat').addEventListener('submit',async e=>{e.preventDefault();const i=document.getElementById('msg');const m=i.value.trim();if(!m)return;i.value='';add('Tú',m);const w=add('GALAU','pensando…');
try{const r=await fetch('/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:m,history:hist})});const j=await r.json();w.children[1].textContent=j.reply;hist.push({role:'user',text:m},{role:'assistant',text:j.reply})}catch(x){w.children[1].textContent='Error de conexión'}});
</script>
<h2>Prioridades</h2>${rows}
<h2>Borradores pendientes de tu aprobación</h2>${draftRows}
<h2>Eventos pendientes de tu aprobación</h2>${eventRows}
<h2>Tus datos</h2>
<form method="post" action="/account/delete" onsubmit="return confirm('Se borrarán todos tus datos. ¿Seguro?')">
<button class="btn ghost">Borrar mis datos y desconectar</button></form>`
  );
}
