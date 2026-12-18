import { Env } from "./env";
import { deleteAccount, finishLogin, getUser, logout, startLogin } from "./auth";
import { dashboard, landing, privacy, TriageRow } from "./views";

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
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
      const { results } = await env.DB.prepare(
        `SELECT sender, subject, summary, priority, needs_reply FROM triage_items
         WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`
      )
        .bind(user.id)
        .all<TriageRow>();
      return dashboard(user, results);
    }

    if (req.method === "POST" && path === "/account/delete") {
      await deleteAccount(env, user.id);
      return logout(env, req);
    }

    return new Response("No encontrado", { status: 404 });
  },

  // Se ejecuta cada 30 minutos (ver "triggers" en wrangler.jsonc).
  // Pendiente: leer correos nuevos, clasificarlos con Claude y guardar borradores.
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext): Promise<void> {
    // Paso siguiente del plan (domingo 20): triaje de correo.
  },
} satisfies ExportedHandler<Env>;
