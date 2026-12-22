import { Env } from "./env";
import { decrypt } from "./crypto";

export interface MailMeta {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  snippet: string;
}

/** Cambia el refresh token guardado (cifrado) por un access token de corta vida. */
export async function getAccessToken(env: Env, userId: string): Promise<string> {
  const row = await env.DB.prepare("SELECT refresh_token_enc FROM google_tokens WHERE user_id = ?")
    .bind(userId)
    .first<{ refresh_token_enc: string }>();
  if (!row) throw new Error("sin_token");
  const refresh = await decrypt(row.refresh_token_enc, env.ENCRYPTION_KEY);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error("token_caducado"); // en modo prueba caduca a los 7 días
  const j = (await res.json()) as { access_token: string };
  return j.access_token;
}

async function gmail<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`gmail_${res.status}`);
  return (await res.json()) as T;
}

export async function countUnread(token: string): Promise<number> {
  const j = await gmail<{ messagesUnread?: number }>(token, "labels/INBOX");
  return j.messagesUnread ?? 0;
}

/** IDs de los últimos correos de la bandeja de entrada (excluye promociones y redes). */
export async function listRecentUnread(token: string, max: number): Promise<{ id: string; threadId: string }[]> {
  const q = encodeURIComponent("in:inbox newer_than:14d -category:promotions -category:social");
  const j = await gmail<{ messages?: { id: string; threadId: string }[] }>(token, `messages?q=${q}&maxResults=${max}`);
  return j.messages ?? [];
}

export async function getMeta(token: string, id: string): Promise<MailMeta> {
  const j = await gmail<{
    id: string;
    threadId: string;
    snippet?: string;
    payload?: { headers?: { name: string; value: string }[] };
  }>(token, `messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
  const h = (n: string) => j.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? "";
  return { id: j.id, threadId: j.threadId, from: h("from"), subject: h("subject"), snippet: j.snippet ?? "" };
}

export async function searchMail(token: string, query: string, max = 10): Promise<MailMeta[]> {
  const q = encodeURIComponent(query);
  const j = await gmail<{ messages?: { id: string }[] }>(token, `messages?q=${q}&maxResults=${Math.min(max, 15)}`);
  return Promise.all((j.messages ?? []).map((m) => getMeta(token, m.id)));
}

async function cal<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(`calendar_${res.status}`);
  return (await res.json()) as T;
}

export async function listEvents(token: string, timeMin: string, timeMax: string) {
  const q = new URLSearchParams({ timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "25" });
  const j = await cal<{ items?: { summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; attendees?: unknown[] }[] }>(
    token,
    `calendars/primary/events?${q}`
  );
  return (j.items ?? []).map((e) => ({
    titulo: e.summary ?? "(sin título)",
    inicio: e.start?.dateTime ?? e.start?.date,
    fin: e.end?.dateTime ?? e.end?.date,
    invitados: e.attendees?.length ?? 0,
  }));
}

export async function busyTimes(token: string, timeMin: string, timeMax: string) {
  const j = await cal<{ calendars?: Record<string, { busy?: { start: string; end: string }[] }> }>(token, "freeBusy", {
    method: "POST",
    body: JSON.stringify({ timeMin, timeMax, items: [{ id: "primary" }] }),
  });
  return j.calendars?.primary?.busy ?? [];
}

function b64(bytes: Uint8Array): string {
  let t = "";
  for (const b of bytes) t += String.fromCharCode(b);
  return btoa(t);
}
function b64url(bytes: Uint8Array): string {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Envía un correo desde la cuenta del usuario. Solo se llama tras su aprobación explícita. */
export async function sendMail(token: string, to: string, subject: string, body: string, threadId?: string | null): Promise<void> {
  const enc = new TextEncoder();
  const clean = (x: string) => x.replace(/[\r\n]+/g, " ").trim();
  const mime = [
    `To: ${clean(to)}`,
    `Subject: =?UTF-8?B?${b64(enc.encode(clean(subject)))}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(enc.encode(body)).replace(/(.{76})/g, "$1\r\n"),
  ].join("\r\n");
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: b64url(enc.encode(mime)), ...(threadId ? { threadId } : {}) }),
  });
  if (!res.ok) throw new Error(`gmail_envio_${res.status}`);
}

export interface NewEvent {
  title: string;
  start: string; // ISO 8601 con zona horaria
  end: string;
  attendees: string[];
  description?: string;
  meet: boolean;
  location?: string;
}

/** Crea el evento en el calendario principal. Solo se llama tras la aprobación explícita del usuario. */
export async function createEvent(token: string, ev: NewEvent): Promise<{ htmlLink: string; meetLink: string | null }> {
  const body: Record<string, unknown> = {
    summary: ev.title,
    description: ev.description || undefined,
    location: ev.location,
    start: { dateTime: ev.start, timeZone: "Europe/Madrid" },
    end: { dateTime: ev.end, timeZone: "Europe/Madrid" },
    attendees: ev.attendees.map((email) => ({ email })),
  };
  if (ev.meet) {
    body.conferenceData = { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  }
  const j = await cal<{ htmlLink: string; hangoutLink?: string }>(token, "calendars/primary/events?conferenceDataVersion=1&sendUpdates=all", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return { htmlLink: j.htmlLink, meetLink: j.hangoutLink ?? null };
}
