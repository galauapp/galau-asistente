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
  priority: string | null;
  needs_reply: number;
}

export function dashboard(user: { email: string; name: string | null }, items: TriageRow[]): Response {
  const rows = items.length
    ? items
        .map(
          (i) => `<div class="card"><span class="pill">${esc(i.priority)}</span>
<strong> ${esc(i.sender)}</strong> · ${esc(i.subject)}
<p class="muted">${esc(i.summary)}</p></div>`
        )
        .join("")
    : `<div class="card muted">Aún no hay correos analizados. La primera revisión llega en los próximos 30 minutos.</div>`;
  return page(
    "Panel · GALAU",
    `<header><div><h1>Panel</h1><span class="muted">${esc(user.email)}</span></div>
<form method="post" action="/auth/logout"><button class="btn ghost">Salir</button></form></header>
<h2>Prioridades</h2>${rows}
<h2>Tus datos</h2>
<form method="post" action="/account/delete" onsubmit="return confirm('Se borrarán todos tus datos. ¿Seguro?')">
<button class="btn ghost">Borrar mis datos y desconectar</button></form>`
  );
}
