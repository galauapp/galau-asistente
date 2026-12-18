import { Env } from "./env";
import { deleteAccount, finishLogin, getUser, logout, startLogin } from "./auth";
import { runAll, runTriage, ensureSchema } from "./triage";
import { chat } from "./chat";
import { dashboard, DraftRow, landing, privacy, TriageRow } from "./views";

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
        `SELECT to_addr, subject, body FROM drafts WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 20`
      )
        .bind(user.id)
        .all<DraftRow>();
      return dashboard(user, results, drafts.results, url.searchParams.get("ok"), url.searchParams.get("err"));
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
