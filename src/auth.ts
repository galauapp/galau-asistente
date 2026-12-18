import { Env, GOOGLE_SCOPES } from "./env";
import { encrypt, randomToken, sha256Hex } from "./crypto";

const SESSION_COOKIE = "galau_session";
const SESSION_TTL_S = 60 * 60 * 24 * 7; // 7 días

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}

function redirectUri(url: URL): string {
  return `${url.origin}/auth/callback`;
}

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("Cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export async function startLogin(env: Env, url: URL): Promise<Response> {
  const state = randomToken(24);
  await env.DB.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(now()).run();
  await env.DB.prepare("INSERT INTO oauth_states (state, expires_at) VALUES (?, ?)")
    .bind(state, now() + 600)
    .run();

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(url),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline", // necesario para recibir refresh token
    prompt: "consent", // fuerza a Google a devolver el refresh token
    state,
  });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
}

export async function finishLogin(env: Env, url: URL): Promise<Response> {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) return new Response("Conexión cancelada.", { status: 400 });
  if (!code || !state) return new Response("Faltan parámetros.", { status: 400 });

  // El estado sirve una sola vez: protege contra CSRF
  const row = await env.DB.prepare("SELECT state FROM oauth_states WHERE state = ? AND expires_at >= ?")
    .bind(state, now())
    .first();
  if (!row) return new Response("Estado no válido o caducado. Vuelve a intentarlo.", { status: 400 });
  await env.DB.prepare("DELETE FROM oauth_states WHERE state = ?").bind(state).run();

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(url),
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return new Response("No se pudo completar el acceso con Google.", { status: 502 });
  const tokens = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    scope: string;
  };

  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!infoRes.ok) return new Response("No se pudo leer tu perfil.", { status: 502 });
  const info = (await infoRes.json()) as { email: string; name?: string };

  // Usuario: se crea la primera vez
  let user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(info.email).first<{ id: string }>();
  if (!user) {
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)")
      .bind(id, info.email, info.name ?? null, now())
      .run();
    user = { id };
  }

  if (tokens.refresh_token) {
    const enc = await encrypt(tokens.refresh_token, env.ENCRYPTION_KEY);
    await env.DB.prepare(
      `INSERT INTO google_tokens (user_id, refresh_token_enc, scopes, connected_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET refresh_token_enc = excluded.refresh_token_enc,
         scopes = excluded.scopes, connected_at = excluded.connected_at`
    )
      .bind(user.id, enc, tokens.scope, now())
      .run();
  }

  const sessionId = randomToken(32);
  await env.DB.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256Hex(sessionId), user.id, now() + SESSION_TTL_S)
    .run();

  return new Response(null, {
    status: 302,
    headers: {
      Location: "/dashboard",
      "Set-Cookie": `${SESSION_COOKIE}=${sessionId}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_S}`,
    },
  });
}

export async function getUser(env: Env, req: Request): Promise<SessionUser | null> {
  const sid = parseCookies(req)[SESSION_COOKIE];
  if (!sid) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id_hash = ? AND s.expires_at >= ?`
  )
    .bind(await sha256Hex(sid), now())
    .first<SessionUser>();
  return row ?? null;
}

export async function logout(env: Env, req: Request): Promise<Response> {
  const sid = parseCookies(req)[SESSION_COOKIE];
  if (sid) await env.DB.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(await sha256Hex(sid)).run();
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/",
      "Set-Cookie": `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
    },
  });
}

// Desconectar: borra el token de Google y todos los datos del usuario
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId).run(); // ON DELETE CASCADE
}
