import { Env } from "./env";
import { decrypt, encrypt } from "./crypto";

export type Linked = "microsoft" | "zoom";

const TOKEN_URL: Record<Linked, string> = {
  microsoft: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  zoom: "https://zoom.us/oauth/token",
};

export interface TokenSet {
  access_token: string;
  refresh_token?: string;
}

/** Petición al endpoint de tokens. Microsoft recibe las credenciales en el cuerpo; Zoom, por Basic. */
export async function tokenRequest(env: Env, provider: Linked, params: Record<string, string>): Promise<TokenSet> {
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
  const body = new URLSearchParams(params);
  if (provider === "microsoft") {
    body.set("client_id", env.MICROSOFT_CLIENT_ID ?? "");
    body.set("client_secret", env.MICROSOFT_CLIENT_SECRET ?? "");
  } else {
    headers.Authorization = `Basic ${btoa(`${env.ZOOM_CLIENT_ID}:${env.ZOOM_CLIENT_SECRET}`)}`;
  }
  const res = await fetch(TOKEN_URL[provider], { method: "POST", headers, body });
  if (!res.ok) {
    // Se registra solo el código de error, nunca los parámetros enviados
    const j = (await res.json().catch(() => ({}))) as { error?: string; error_codes?: number[] };
    console.log("token_error", provider, res.status, j.error, j.error_codes);
    throw new Error(j.error === "invalid_grant" ? `${provider}_caducado` : `${provider}_token_${res.status}`);
  }
  return (await res.json()) as TokenSet;
}

export async function linkedToken(env: Env, userId: string, provider: Linked): Promise<string> {
  const row = await env.DB.prepare("SELECT refresh_token_enc FROM connections WHERE user_id = ? AND provider = ?")
    .bind(userId, provider)
    .first<{ refresh_token_enc: string }>();
  if (!row) throw new Error(`${provider}_no_conectado`);
  const t = await tokenRequest(env, provider, {
    grant_type: "refresh_token",
    refresh_token: await decrypt(row.refresh_token_enc, env.ENCRYPTION_KEY),
  });
  // Ambos rotan el refresh token: hay que guardar siempre el nuevo
  if (t.refresh_token) {
    await env.DB.prepare("UPDATE connections SET refresh_token_enc = ? WHERE user_id = ? AND provider = ?")
      .bind(await encrypt(t.refresh_token, env.ENCRYPTION_KEY), userId, provider)
      .run();
  }
  return t.access_token;
}

export interface UserLinks {
  google: boolean;
  microsoft: string | null; // correo de la cuenta
  zoom: boolean;
  zoomLink: string | null;
  teamsLink: string | null;
}

export async function getLinks(env: Env, userId: string): Promise<UserLinks> {
  const [g, c, s] = await env.DB.batch<Record<string, string | null>>([
    env.DB.prepare("SELECT user_id FROM google_tokens WHERE user_id = ?").bind(userId),
    env.DB.prepare("SELECT provider, account_email FROM connections WHERE user_id = ?").bind(userId),
    env.DB.prepare("SELECT zoom_link, teams_link FROM user_settings WHERE user_id = ?").bind(userId),
  ]);
  const ms = c.results.find((r) => r.provider === "microsoft");
  return {
    google: g.results.length > 0,
    microsoft: ms ? (ms.account_email ?? "Outlook") : null,
    zoom: c.results.some((r) => r.provider === "zoom"),
    zoomLink: s.results[0]?.zoom_link ?? null,
    teamsLink: s.results[0]?.teams_link ?? null,
  };
}

/** Acepta solo enlaces https del servicio indicado. "" borra el enlace; null = no válido. */
export function checkRoomLink(kind: "zoom" | "teams", raw: string): string | null {
  const v = raw.trim();
  if (!v) return "";
  try {
    const u = new URL(v);
    const hosts = kind === "zoom" ? ["zoom.us", "zoom.com"] : ["teams.microsoft.com", "teams.live.com"];
    const ok = u.protocol === "https:" && !u.username && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
    return ok && v.length <= 1000 ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Crea una reunión de Zoom y devuelve el enlace para unirse. */
export async function createZoomMeeting(token: string, title: string, start: string, end: string): Promise<string> {
  const a = Date.parse(start);
  const res = await fetch("https://api.zoom.us/v2/users/me/meetings", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      topic: title,
      type: 2,
      start_time: new Date(a).toISOString().replace(/\.\d{3}Z$/, "Z"),
      duration: Math.max(1, Math.round((Date.parse(end) - a) / 60000)),
      timezone: "Europe/Madrid",
    }),
  });
  if (!res.ok) throw new Error(`zoom_${res.status}: ${(await res.text()).slice(0, 200)}`);
  return ((await res.json()) as { join_url: string }).join_url;
}
