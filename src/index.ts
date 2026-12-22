import { Env, microsoftReady, SECRET_NAMES, zoomReady } from "./env";
import { Account, createApproved, errorText, PendingEvent, sendFrom } from "./accounts";
import { deleteAccount, finishOAuth, getUser, logout, startOAuth } from "./auth";
import { chat } from "./chat";
import { checkRoomLink, getLinks } from "./connections";
import { ensureSchema } from "./schema";
import { runAll, runTriage } from "./triage";
import { dashboard, DraftRow, EventRow, landing, privacy, TriageRow } from "./views";

// Quita espacios o saltos de línea que se cuelan al pegar secretos en Cloudflare.
function clean(env: Env): Env {
  const e = { ...env };
  for (const k of SECRET_NAMES) if (typeof e[k] === "string") e[k] = e[k]!.trim();
  return e;
}

export default {
  async fetch(req: Request, rawEnv: Env): Promise<Response> {
    const env = clean(rawEnv);
    const url = new URL(req.url);
    const path = url.pathname;
    const get = req.method === "GET";
    const post = req.method === "POST";
    const back = (q = "") => Response.redirect(`${url.origin}/dashboard${q}`, 303);
    const fail = (e: unknown) => back(`?err=${encodeURIComponent(errorText(e).slice(0, 400))}`);

    if (get && path === "/") return landing(microsoftReady(env));
    if (get && path === "/privacy") return privacy();
    if (get && path === "/health") return new Response("ok");

    await ensureSchema(env);

    if (get && path === "/auth/login") return startOAuth(env, url, "google", null);
    if (get && path === "/auth/microsoft/login") return startOAuth(env, url, "microsoft", null);
    if (get && path === "/auth/callback") return finishOAuth(env, req, url, "google");
    if (get && path === "/auth/microsoft/callback") return finishOAuth(env, req, url, "microsoft");
    if (get && path === "/auth/zoom/callback") return finishOAuth(env, req, url, "zoom");
    if (post && path === "/auth/logout") return logout(env, req);

    const user = await getUser(env, req);
    if (!user) return Response.redirect(`${url.origin}/`, 302);

    if (get && path === "/dashboard") {
      const [items, drafts, events] = await env.DB.batch([
        env.DB.prepare(
          `SELECT sender, subject, summary, action, priority, needs_reply, account FROM triage_items WHERE user_id = ? ORDER BY created_at DESC LIMIT 40`
        ).bind(user.id),
        env.DB.prepare(
          `SELECT id, to_addr, subject, body, account FROM drafts WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 20`
        ).bind(user.id),
        env.DB.prepare(
          `SELECT id, title, start_at, end_at, attendees, account, COALESCE(video, CASE meet WHEN 1 THEN 'meet' ELSE 'ninguna' END) AS video
           FROM events_pending WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 10`
        ).bind(user.id),
      ]);
      const q = url.searchParams;
      const notice = q.has("sent")
        ? "Correo enviado."
        : q.has("created")
          ? "Evento creado en tu calendario. Los invitados recibirán la invitación."
          : q.has("linked")
            ? "Cuenta conectada."
            : q.has("saved")
              ? "Cambios guardados."
              : q.has("ok")
                ? `Revisión terminada: ${Number(q.get("ok")) || 0} correos nuevos analizados.`
                : null;
      return dashboard({
        user,
        items: items.results as unknown as TriageRow[],
        drafts: drafts.results as unknown as DraftRow[],
        events: events.results as unknown as EventRow[],
        links: await getLinks(env, user.id),
        available: { microsoft: microsoftReady(env), zoom: zoomReady(env) },
        notice,
        error: q.get("err"),
      });
    }

    if (post && path === "/connections/microsoft") return startOAuth(env, url, "microsoft", user.id);
    if (post && path === "/connections/zoom") return startOAuth(env, url, "zoom", user.id);

    if (post && path === "/connections/disconnect") {
      const provider = String((await req.formData()).get("provider") ?? "");
      // Quien entró con Microsoft no puede quitarla: perdería el acceso a su cuenta
      if (provider === "microsoft" && user.email.startsWith("microsoft:")) return fail("Outlook es tu forma de entrar. Para quitarla usa Borrar mis datos.");
      await env.DB.prepare("DELETE FROM connections WHERE user_id = ? AND provider = ?").bind(user.id, provider).run();
      return back("?saved=1");
    }

    if (post && path === "/settings/links") {
      const f = await req.formData();
      const zoom = checkRoomLink("zoom", String(f.get("zoom") ?? ""));
      const teams = checkRoomLink("teams", String(f.get("teams") ?? ""));
      if (zoom === null || teams === null) return fail("enlace_no_valido");
      await env.DB.prepare(
        `INSERT INTO user_settings (user_id, zoom_link, teams_link) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET zoom_link = excluded.zoom_link, teams_link = excluded.teams_link`
      )
        .bind(user.id, zoom || null, teams || null)
        .run();
      return back("?saved=1");
    }

    if (post && path === "/chat") {
      if (!(req.headers.get("content-type") ?? "").includes("application/json")) return new Response("Bad request", { status: 400 });
      try {
        const b = (await req.json()) as { message?: string; history?: { role: string; text: string }[] };
        return Response.json({ reply: await chat(env, user.id, b.history ?? [], b.message ?? "") });
      } catch (e) {
        return Response.json({ reply: `Error: ${errorText(e)}` });
      }
    }

    if (post && (path === "/drafts/send" || path === "/drafts/discard")) {
      const f = await req.formData();
      const id = String(f.get("id") ?? "");
      const next = path === "/drafts/send" ? "approved" : "discarded";
      // Se reserva de forma atómica: un doble clic no envía dos veces
      const d = await env.DB.prepare(
        `UPDATE drafts SET status = ? WHERE id = ? AND user_id = ? AND status = 'pending' RETURNING to_addr, subject, body, account, triage_item_id`
      )
        .bind(next, id, user.id)
        .first<{ to_addr: string; subject: string; body: string; account: Account; triage_item_id: string | null }>();
      if (!d) return fail("ya_procesado");
      if (next === "discarded") return back();
      const body = String(f.get("body") ?? d.body).slice(0, 4000); // puede haberlo editado
      try {
        const t = d.triage_item_id
          ? await env.DB.prepare("SELECT gmail_thread_id FROM triage_items WHERE id = ?").bind(d.triage_item_id).first<{ gmail_thread_id: string }>()
          : null;
        await sendFrom(env, user.id, d.account, d.to_addr, d.subject, body, t?.gmail_thread_id ?? null);
      } catch (e) {
        await env.DB.prepare("UPDATE drafts SET status = 'pending', body = ? WHERE id = ?").bind(body, id).run();
        return fail(e);
      }
      await env.DB.prepare("UPDATE drafts SET status = 'sent', body = ?, sent_at = ? WHERE id = ?").bind(body, Math.floor(Date.now() / 1000), id).run();
      return back("?sent=1");
    }

    if (post && (path === "/events/create" || path === "/events/discard")) {
      const id = String((await req.formData()).get("id") ?? "");
      const next = path === "/events/create" ? "creating" : "discarded";
      const ev = await env.DB.prepare(
        `UPDATE events_pending SET status = ? WHERE id = ? AND user_id = ? AND status = 'pending'
         RETURNING id, title, start_at, end_at, attendees, description, account, video_link,
           COALESCE(video, CASE meet WHEN 1 THEN 'meet' ELSE 'ninguna' END) AS video`
      )
        .bind(next, id, user.id)
        .first<PendingEvent>();
      if (!ev) return fail("ya_procesado");
      if (next === "discarded") return back();
      let link: string;
      try {
        link = await createApproved(env, user.id, ev);
      } catch (e) {
        await env.DB.prepare("UPDATE events_pending SET status = 'pending' WHERE id = ?").bind(id).run();
        return fail(e);
      }
      await env.DB.prepare("UPDATE events_pending SET status = 'created', link = ? WHERE id = ?").bind(link, id).run();
      return back("?created=1");
    }

    if (post && path === "/triage/run") {
      try {
        const r = await runTriage(env, user.id);
        return back(`?ok=${r.analizados}${r.avisos.length ? `&err=${encodeURIComponent(r.avisos.join(" ").slice(0, 400))}` : ""}`);
      } catch (e) {
        return fail(e);
      }
    }

    if (post && path === "/account/delete") {
      await deleteAccount(env, user.id);
      return logout(env, req);
    }

    return new Response("No encontrado", { status: 404 });
  },

  // Cada 30 minutos (ver "triggers" en wrangler.jsonc)
  async scheduled(_event: ScheduledController, rawEnv: Env, ctx: ExecutionContext): Promise<void> {
    const env = clean(rawEnv);
    ctx.waitUntil(ensureSchema(env).then(() => runAll(env)));
  },
} satisfies ExportedHandler<Env>;
