// Capa común: el resto de la app no necesita saber si detrás hay Google o Microsoft.
import { Env } from "./env";
import { createZoomMeeting, getLinks, linkedToken, UserLinks } from "./connections";
import { createEvent, getAccessToken, listEvents, busyTimes, searchMail, sendMail } from "./google";
import { msAllowsTeams, msCreateEvent, msEvents, msSearch, msSend } from "./microsoft";

export type Account = "google" | "microsoft";
export type Video = "meet" | "teams" | "zoom" | "ninguna";

export const accountsOf = (l: UserLinks): Account[] => [...(l.google ? (["google"] as const) : []), ...(l.microsoft ? (["microsoft"] as const) : [])];

export const accountToken = (env: Env, userId: string, a: Account): Promise<string> =>
  a === "google" ? getAccessToken(env, userId) : linkedToken(env, userId, "microsoft");

/** Consulta todas las cuentas. Si una falla se indica, para no dar por libre un hueco sin comprobar. */
async function each<T>(env: Env, userId: string, fn: (a: Account, token: string) => Promise<T>) {
  const accounts = accountsOf(await getLinks(env, userId));
  if (!accounts.length) throw new Error("sin_cuentas_conectadas");
  return Promise.all(
    accounts.map(async (a) => {
      try {
        return { cuenta: a, resultados: await fn(a, await accountToken(env, userId, a)) };
      } catch (e) {
        return { cuenta: a, error: `NO SE PUDO CONSULTAR ESTA CUENTA: ${errorText(e)}` };
      }
    })
  );
}

function range(from: string, to: string): [string, string] {
  const a = Date.parse(from), b = Date.parse(to);
  if (isNaN(a) || isNaN(b) || b <= a) throw new Error("fechas_no_validas");
  return [new Date(a).toISOString(), new Date(b).toISOString()];
}

export const searchAll = (env: Env, userId: string, query: string) =>
  each(env, userId, (a, t) => (a === "google" ? searchMail(t, query, 10) : msSearch(t, query, 10)));

export async function eventsAll(env: Env, userId: string, from: string, to: string) {
  const [a, b] = range(from, to);
  return each<unknown>(env, userId, (acc, t) => (acc === "google" ? listEvents(t, a, b) : msEvents(t, a, b)));
}

export async function busyAll(env: Env, userId: string, from: string, to: string) {
  const [a, b] = range(from, to);
  return each(env, userId, async (acc, t) =>
    acc === "google" ? busyTimes(t, a, b) : (await msEvents(t, a, b)).filter((e) => e.ocupado).map((e) => ({ start: e.inicio, end: e.fin }))
  );
}

export async function sendFrom(env: Env, userId: string, a: Account, to: string, subject: string, body: string, threadId: string | null) {
  const token = await accountToken(env, userId, a);
  if (a === "google") await sendMail(token, to, subject, body, threadId);
  else await msSend(token, to, subject, body);
}

/** Decide en qué calendario va el evento, o explica por qué esa videollamada no está disponible. */
export function planEvent(l: UserLinks, video: Video, wanted?: string): { account: Account } | { error: string } {
  const accounts = accountsOf(l);
  if (!accounts.length) return { error: "no hay ningún calendario conectado" };
  if (video === "meet") return l.google ? { account: "google" } : { error: "Google Meet necesita una cuenta de Google conectada" };
  if (video === "zoom" && !l.zoom && !l.zoomLink) return { error: "Zoom no está configurado: conéctalo o guarda un enlace fijo en la sección Conexiones del panel" };
  if (video === "teams" && !l.teamsLink) {
    return l.microsoft ? { account: "microsoft" } : { error: "Teams no está configurado: conecta Outlook de empresa o guarda un enlace fijo en la sección Conexiones del panel" };
  }
  return { account: accounts.includes(wanted as Account) ? (wanted as Account) : accounts[0] };
}

export interface PendingEvent {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  attendees: string;
  description: string | null;
  account: Account;
  video: Video;
  video_link: string | null;
}

/** Crea el evento aprobado, con su videollamada, y envía las invitaciones. */
export async function createApproved(env: Env, userId: string, ev: PendingEvent): Promise<string> {
  const token = await accountToken(env, userId, ev.account);
  const links = await getLinks(env, userId);
  let room = ev.video_link;
  let teams = false;

  if (!room && ev.video === "zoom") {
    if (links.zoom) {
      room = await createZoomMeeting(await linkedToken(env, userId, "zoom"), ev.title, ev.start_at, ev.end_at);
      // Se guarda ya: si falla el calendario, el reintento no crea otra reunión
      await env.DB.prepare("UPDATE events_pending SET video_link = ? WHERE id = ?").bind(room, ev.id).run();
    } else room = links.zoomLink;
    if (!room) throw new Error("zoom_no_configurado");
  }
  if (!room && ev.video === "teams") {
    if (ev.account === "microsoft" && (await msAllowsTeams(token))) teams = true;
    else room = links.teamsLink;
    if (!teams && !room) throw new Error("teams_solo_empresa");
  }

  const description = [ev.description, room ? `Unirse a la videollamada: ${room}` : ""].filter(Boolean).join("\n\n");
  const base = { title: ev.title, start: ev.start_at, end: ev.end_at, attendees: ev.attendees ? ev.attendees.split(",") : [], description };

  if (ev.account === "google") {
    const r = await createEvent(token, { ...base, meet: ev.video === "meet", location: room ?? undefined });
    return room ?? r.meetLink ?? r.htmlLink;
  }
  const r = await msCreateEvent(token, { ...base, teams, location: room ?? undefined });
  return room ?? r.teamsLink ?? r.link;
}

const MESSAGES: Record<string, string> = {
  token_caducado: "Tu conexión con Google ha caducado (en pruebas dura 7 días). Sal y vuelve a entrar con Google.",
  microsoft_caducado: "Tu conexión con Outlook ha caducado. Vuelve a conectarla en Conexiones.",
  zoom_caducado: "Tu conexión con Zoom ha caducado. Vuelve a conectarla en Conexiones.",
  microsoft_no_conectado: "Outlook no está conectado.",
  zoom_no_conectado: "Zoom no está conectado.",
  zoom_no_configurado: "Zoom no está configurado. Conéctalo o guarda un enlace fijo en Conexiones.",
  teams_solo_empresa: "Tu cuenta de Outlook es personal y Microsoft solo crea enlaces de Teams con cuentas de empresa. Guarda un enlace fijo de Teams en Conexiones y vuelve a aprobar el evento.",
  sin_cuentas_conectadas: "No hay ninguna cuenta de correo conectada.",
  fechas_no_validas: "Las fechas no son válidas.",
  enlace_no_valido: "Ese enlace no es válido. Debe empezar por https:// y ser de zoom.us, teams.microsoft.com o teams.live.com.",
  ya_procesado: "Ese elemento ya se había procesado.",
};

export function errorText(e: unknown): string {
  const m = String(e instanceof Error ? e.message : e);
  return MESSAGES[m] ?? m;
}
