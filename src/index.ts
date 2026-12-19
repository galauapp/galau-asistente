import { Env } from "./env";
import { deleteAccount, finishLogin, getUser, logout, startLogin } from "./auth";
import { runAll, runTriage, ensureSchema } from "./triage";
import { chat } from "./chat";
import { createEvent, getAccessToken, sendMail } from "./google";
import { dashboard, DraftRow, EventRow, landing, privacy, TriageRow } from "./views";

// Quita espacios o saltos de línea que se cuelan al pegar secretos en Cloudflare.
function clean(env: Env): Env {
  const e = { ...env } as Env;
  for (const k of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ENCRYPTION_KEY", "ANTHROPIC_API_KEY"] as const) {
    if (typeof e[k] === "string") (e as any)[k] = (e[k] as string).trim();
  }
  return e;
}

export default {
  async fetch(req: Request, rawEnv: Env): Promise<Response> {
    const env = clean(rawEnv);
    const url = new URL(req.url);
    const path = url.pathname;

    if (req.method === "GET" && path === "/") return landing();
    if (req.method === "GET" && path === "/privacy") return privacy();
    if (req.method === "GET" && path === "/health") return new Response("ok");

    if (req.method === "GET" && path === "/auth/login") return startLogin(env, url);
    if (req.method === "GET" && path === "/auth/callback") return finishLogin(env, url);
    if (req.method === "POST" && path === "/auth/logout") return logout(env, req);

    const user = await getUser(env, req);
    if (!user) return Response.redirect(`${url.origin}/`, 302);

    if (req.method === "GET" && path === "/dashboard") {
      await ensureSchema(env);
      const { results } = await env.DB.prepare(
        `SELECT sender, subject, summary, action, priority, needs_reply FROM triage_items
         WHERE user_id = ? ORDER BY created_at DESC LIMIT 40`
      )
        .bind(user.id)
        .all<TriageRow>();
      const drafts = await env.DB.prepare(
        `SELECT id, to_addr, subject, body FROM drafts WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 20`
      )
        .bind(user.id)
        .all<DraftRow>();
      const events = await env.DB.prepare(
        `SELECT id, title, start_at, end_at, attendees, meet FROM events_pending WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 10`
      )
        .bind(user.id)
        .all<EventRow>();
      return dashboard(user, results, drafts.results, url.searchParams.get("ok"), url.searchParams.get("err"), url.searchParams.get("sent") === "1", events.results, url.searchParams.get("created") === "1");
    }

    if (req.method === "POST" && path === "/chat") {
      if (!(req.headers.get("content-type") ?? "").includes("application/json")) return new Response("Bad request", { status: 400 });
      try {
        await ensureSchema(env);
        const b = (await req.json()) as { message?: string; history?: { role: string; text: string }[] };
        const reply = await chat(env, user.id, b.history ?? [], b.message ?? "");
        return Response.json({ reply });
      } catch (e) {
        const m = String(e).replace("Error: ", "");
        return Response.json({ reply: m === "token_caducado" ? "Tu conexión con Google caducó. Sal y vuelve a entrar con Google." : `Error: ${m}` });
      }
    }

    if (req.method === "POST" && (path === "/drafts/send" || path === "/drafts/discard")) {
      const f = await req.formData();
      const id = String(f.get("id") ?? "");
      const d = await env.DB.prepare(
        `SELECT d.id, d.to_addr, d.subject, d.body, t.gmail_thread_id FROM drafts d LEFT JOIN triage_items t ON t.id = d.triage_item_id
         WHERE d.id = ? AND d.user_id = ? AND d.status = 'pending'`
      )
        .bind(id, user.id)
        .first<{ id: string; to_addr: string; subject: string; body: string; gmail_thread_id: string | null }>();
      if (!d) return Response.redirect(`${url.origin}/dashboard?err=borrador_no_encontrado`, 303);
      if (path === "/drafts/discard") {
        await env.DB.prepare("UPDATE drafts SET status = 'discarded' WHERE id = ?").bind(id).run();
        return Response.redirect(`${url.origin}/dashboard`, 303);
      }
      // El usuario pulsó Enviar: puede haber editado el texto antes.
      const body = String(f.get("body") ?? d.body).slice(0, 4000);
      try {
        const token = await getAccessToken(env, user.id);
        await sendMail(token, d.to_addr, d.subject, body, d.gmail_thread_id);
        await env.DB.prepare("UPDATE drafts SET status = 'sent', body = ?, sent_at = ? WHERE id = ?")
          .bind(body, Math.floor(Date.now() / 1000), id)
          .run();
      } catch (e) {
        return Response.redirect(`${url.origin}/dashboard?err=${encodeURIComponent(String(e).replace("Error: ", ""))}`, 303);
      }
      return Response.redirect(`${url.origin}/dashboard?sent=1`, 303);
    }

    if (req.method === "POST" && (path === "/events/create" || path === "/events/discard")) {
      const f = await req.formData();
      const id = String(f.get("id") ?? "");
      const ev = await env.DB.prepare(
        `SELECT id, title, start_at, end_at, attendees, description, meet FROM events_pending WHERE id = ? AND user_id = ? AND status = 'pending'`
      )
        .bind(id, user.id)
        .first<{ id: string; title: string; start_at: string; end_at: string; attendees: string; description: string | null; meet: number }>();
      if (!ev) return Response.redirect(`${url.origin}/dashboard?err=evento_no_encontrado`, 303);
      if (path === "/events/discard") {
        await env.DB.prepare("UPDATE events_pending SET status = 'discarded' WHERE id = ?").bind(id).run();
        return Response.redirect(`${url.origin}/dashboard`, 303);
      }
      try {
        const token = await getAccessToken(env, user.id);
        const r = await createEvent(token, {
          title: ev.title,
          start: ev.start_at,
          end: ev.end_at,
          attendees: ev.attendees ? ev.attendees.split(",") : [],
          description: ev.description ?? undefined,
          meet: ev.meet === 1,
        });
        await env.DB.prepare("UPDATE events_pending SET status = 'created', link = ? WHERE id = ?")
          .bind(r.meetLink ?? r.htmlLink, id)
          .run();
      } catch (e) {
        return Response.redirect(`${url.origin}/dashboard?err=${encodeURIComponent(String(e).replace("Error: ", ""))}`, 303);
      }
      return Response.redirect(`${url.origin}/dashboard?created=1`, 303);
    }

    if (req.method === "POST" && path === "/triage/run") {
      let msg = "";
      try {
        const r = await runTriage(env, user.id);
        msg = `?ok=${r.analizados}`;
      } catch (e) {
        msg = `?err=${encodeURIComponent(String(e).replace("Error: ", ""))}`;
      }
      return Response.redirect(`${url.origin}/dashboard${msg}`, 303);
    }

    if (req.method === "POST" && path === "/account/delete") {
      await deleteAccount(env, user.id);
      return logout(env, req);
    }

    return new Response("No encontrado", { status: 404 });
  },

  // Se ejecuta cada 30 minutos (ver "triggers" en wrangler.jsonc).
  // Pendiente: leer correos nuevos, clasificarlos con Claude y guardar borradores.
  async scheduled(_event: ScheduledController, rawEnv: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runAll(clean(rawEnv)));
  },
} satisfies ExportedHandler<Env>;
