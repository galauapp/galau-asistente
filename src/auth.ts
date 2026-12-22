import { Env, GOOGLE_SCOPES, MICROSOFT_SCOPES, microsoftReady, zoomReady } from "./env";
import { encrypt, randomToken, sha256Hex } from "./crypto";
import { tokenRequest } from "./connections";
import { msProfile } from "./microsoft";

const SESSION_COOKIE = "galau_session";
const STATE_COOKIE = "galau_oauth";
const SESSION_TTL_S = 60 * 60 * 24 * 7; // 7 días

export type Provider = "google" | "microsoft" | "zoom";

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}

// Google conserva la ruta original, ya registrada en su consola
const redirectUri = (url: URL, p: Provider) => `${url.origin}${p === "google" ? "/auth/callback" : `/auth/${p}/callback`}`;

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("Cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const cookie = (name: string, value: string, maxAge: number) => `${name}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

/** Inicia OAuth. Con userId se añade una cuenta al usuario actual; sin él, es un inicio de sesión. */
export async function startOAuth(env: Env, url: URL, provider: Provider, userId: string | null): Promise<Response> {
  if ((provider === "microsoft" && !microsoftReady(env)) || (provider === "zoom" && !zoomReady(env))) {
    return new Response("Esta conexión todavía no está disponible.", { status: 503 });
  }
  const state = randomToken(24);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(now()),
    env.DB.prepare("INSERT INTO oauth_states (state, expires_at, provider, user_id) VALUES (?, ?, ?, ?)").bind(state, now() + 600, provider, userId),
  ]);

  const params = new URLSearchParams({ redirect_uri: redirectUri(url, provider), response_type: "code", state });
  let endpoint: string;
  if (provider === "google") {
    endpoint = "https://accounts.google.com/o/oauth2/v2/auth";
    params.set("client_id", env.GOOGLE_CLIENT_ID);
    params.set("scope", GOOGLE_SCOPES.join(" "));
    params.set("access_type", "offline"); // necesario para recibir refresh token
    params.set("prompt", "consent"); // fuerza a Google a devolver el refresh token
  } else if (provider === "microsoft") {
    endpoint = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
    params.set("client_id", env.MICROSOFT_CLIENT_ID!);
    params.set("scope", MICROSOFT_SCOPES.join(" "));
    params.set("prompt", "select_account");
  } else {
    endpoint = "https://zoom.us/oauth/authorize"; // los permisos se definen en la app de Zoom
    params.set("client_id", env.ZOOM_CLIENT_ID!);
  }
  return new Response(null, { status: 302, headers: { Location: `${endpoint}?${params}`, "Set-Cookie": cookie(STATE_COOKIE, state, 600) } });
}

export async function finishOAuth(env: Env, req: Request, url: URL, provider: Provider): Promise<Response> {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const denied = url.searchParams.get("error");
  if (denied) {
    console.log("oauth_denied", provider, denied);
    return new Response("Conexión cancelada o no permitida por tu organización.", { status: 400 });
  }
  if (!code || !state) return new Response("Faltan parámetros.", { status: 400 });

  // El estado sirve una sola vez y debe volver al mismo navegador que lo inició (CSRF)
  const row = await env.DB.prepare("DELETE FROM oauth_states WHERE state = ? AND expires_at >= ? AND provider = ? RETURNING user_id")
    .bind(state, now(), provider)
    .first<{ user_id: string | null }>();
  if (!row || parseCookies(req)[STATE_COOKIE] !== state) return new Response("Estado no válido o caducado. Vuelve a intentarlo.", { status: 400 });
  if (row.user_id && (await getUser(env, req))?.id !== row.user_id) return new Response("La sesión ha cambiado. Vuelve a intentarlo.", { status: 400 });

  if (provider === "google") return finishGoogle(env, url, code);
  try {
    return await finishLinked(env, url, code, provider, row.user_id);
  } catch (e) {
    console.log("oauth_error", provider, String(e));
    return new Response(`No se pudo completar la conexión con ${provider === "zoom" ? "Zoom" : "Microsoft"}.`, { status: 502 });
  }
}

async function finishGoogle(env: Env, url: URL, code: string): Promise<Response> {
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(url, "google"),
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return new Response("No se pudo completar el acceso con Google.", { status: 502 });
  const tokens = (await tokenRes.json()) as { access_token: string; refresh_token?: string; scope: string };

  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (!infoRes.ok) return new Response("No se pudo leer tu perfil.", { status: 502 });
  const info = (await infoRes.json()) as { email: string; name?: string };

  let user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(info.email).first<{ id: string }>();
  if (!user) user = { id: await createUser(env, info.email, info.name ?? null) };

  if (tokens.refresh_token) {
    await env.DB.prepare(
      `INSERT INTO google_tokens (user_id, refresh_token_enc, scopes, connected_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET refresh_token_enc = excluded.refresh_token_enc,
         scopes = excluded.scopes, connected_at = excluded.connected_at`
    )
      .bind(user.id, await encrypt(tokens.refresh_token, env.ENCRYPTION_KEY), tokens.scope, now())
      .run();
  }
  return openSession(env, user.id);
}

async function finishLinked(env: Env, url: URL, code: string, provider: "microsoft" | "zoom", linkTo: string | null): Promise<Response> {
  const t = await tokenRequest(env, provider, { grant_type: "authorization_code", code, redirect_uri: redirectUri(url, provider) });
  if (!t.refresh_token) throw new Error("sin_refresh_token");

  let userId = linkTo;
  let subject: string | null = null;
  let email: string | null = null;
  if (provider === "microsoft") {
    const me = await msProfile(t.access_token);
    subject = me.id;
    email = me.email;
    const owner = await env.DB.prepare("SELECT user_id FROM connections WHERE provider = 'microsoft' AND subject = ?").bind(subject).first<{ user_id: string }>();
    if (linkTo && owner && owner.user_id !== linkTo) return new Response("Esa cuenta de Outlook ya está conectada a otro usuario de GALAU.", { status: 409 });
    // El correo que declara Microsoft no está verificado: se identifica por su ID, nunca
    // por el correo, para que nadie entre en la cuenta de otra persona.
    userId ??= owner?.user_id ?? (await createUser(env, `microsoft:${subject}`, me.name));
  }
  if (!userId) return new Response("Entra primero en GALAU y conecta Zoom desde el panel.", { status: 400 });

  await env.DB.prepare(
    `INSERT INTO connections (user_id, provider, subject, account_email, refresh_token_enc, connected_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, provider) DO UPDATE SET subject = excluded.subject, account_email = excluded.account_email,
       refresh_token_enc = excluded.refresh_token_enc, connected_at = excluded.connected_at`
  )
    .bind(userId, provider, subject, email, await encrypt(t.refresh_token, env.ENCRYPTION_KEY), now())
    .run();
  return linkTo ? new Response(null, { status: 302, headers: { Location: "/dashboard?linked=1" } }) : openSession(env, userId);
}

async function createUser(env: Env, email: string, name: string | null): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)").bind(id, email, name, now()).run();
  return id;
}

async function openSession(env: Env, userId: string): Promise<Response> {
  const sessionId = randomToken(32);
  await env.DB.prepare("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256Hex(sessionId), userId, now() + SESSION_TTL_S)
    .run();
  return new Response(null, { status: 302, headers: { Location: "/dashboard", "Set-Cookie": cookie(SESSION_COOKIE, sessionId, SESSION_TTL_S) } });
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
  return new Response(null, { status: 302, headers: { Location: "/", "Set-Cookie": cookie(SESSION_COOKIE, "", 0) } });
}

// Desconectar: borra los tokens y todos los datos del usuario
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId).run(); // ON DELETE CASCADE
}
