import type { MailMeta } from "./google";

async function graph(token: string, path: string, init: RequestInit = {}, prefer?: string): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`https://graph.microsoft.com/v1.0/${path}`, { ...init, headers });
  if (!res.ok) throw new Error(`outlook_${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

interface GraphMessage {
  id: string;
  conversationId?: string;
  subject?: string;
  bodyPreview?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
}

const IMMUTABLE = 'IdType="ImmutableId"'; // el ID no cambia si el correo se mueve de carpeta
const SELECT = "id,conversationId,subject,bodyPreview,from";

function toMeta(m: GraphMessage): MailMeta {
  const f = m.from?.emailAddress;
  return {
    id: m.id,
    threadId: m.conversationId ?? "",
    from: f?.address ? `${f.name ?? ""} <${f.address}>`.trim() : (f?.name ?? ""),
    subject: m.subject ?? "",
    snippet: (m.bodyPreview ?? "").slice(0, 255),
  };
}

export async function msProfile(token: string): Promise<{ id: string; email: string; name: string | null }> {
  const j = (await (await graph(token, "me?$select=id,mail,userPrincipalName,displayName")).json()) as {
    id: string;
    mail?: string;
    userPrincipalName?: string;
    displayName?: string;
  };
  return { id: j.id, email: j.mail ?? j.userPrincipalName ?? "Outlook", name: j.displayName ?? null };
}

/** Últimos correos de la bandeja de entrada (14 días). Una sola petición. */
export async function msRecent(token: string, max: number): Promise<MailMeta[]> {
  const q = new URLSearchParams({
    $top: String(max),
    $select: SELECT,
    $orderby: "receivedDateTime desc",
    $filter: `receivedDateTime ge ${new Date(Date.now() - 14 * 86400_000).toISOString()}`,
  });
  const j = (await (await graph(token, `me/mailFolders/inbox/messages?${q}`, {}, IMMUTABLE)).json()) as { value: GraphMessage[] };
  return j.value.map(toMeta);
}

export async function msSearch(token: string, query: string, max: number): Promise<MailMeta[]> {
  const q = new URLSearchParams({ $top: String(max), $select: SELECT, $search: `"${query.replace(/["\\]/g, " ").trim()}"` });
  const j = (await (await graph(token, `me/messages?${q}`, {}, IMMUTABLE)).json()) as { value: GraphMessage[] };
  return j.value.map(toMeta);
}

export async function msSend(token: string, to: string, subject: string, body: string): Promise<void> {
  await graph(token, "me/sendMail", {
    method: "POST",
    body: JSON.stringify({
      message: { subject, body: { contentType: "Text", content: body }, toRecipients: [{ emailAddress: { address: to } }] },
      saveToSentItems: true,
    }),
  });
}

interface GraphEvent {
  subject?: string;
  start: { dateTime: string };
  end: { dateTime: string };
  isAllDay?: boolean;
  isCancelled?: boolean;
  showAs?: string;
  attendees?: unknown[];
}

const utc = (d: string) => (/Z$/.test(d) ? d : `${d.replace(/\.\d+$/, "")}Z`);

export async function msEvents(token: string, from: string, to: string) {
  const q = new URLSearchParams({
    startDateTime: from,
    endDateTime: to,
    $orderby: "start/dateTime",
    $top: "100",
    $select: "subject,start,end,isAllDay,isCancelled,showAs,attendees",
  });
  const j = (await (await graph(token, `me/calendarView?${q}`, {}, 'outlook.timezone="UTC"')).json()) as { value: GraphEvent[] };
  return j.value
    .filter((e) => !e.isCancelled)
    .map((e) => ({
      titulo: e.subject || "(sin título)",
      inicio: e.isAllDay ? e.start.dateTime.slice(0, 10) : utc(e.start.dateTime),
      fin: e.isAllDay ? e.end.dateTime.slice(0, 10) : utc(e.end.dateTime),
      invitados: e.attendees?.length ?? 0,
      ocupado: e.showAs !== "free" && e.showAs !== "workingElsewhere",
    }));
}

/** Teams solo genera enlaces por API en cuentas de empresa o centro educativo. */
export async function msAllowsTeams(token: string): Promise<boolean> {
  const j = (await (await graph(token, "me/calendar?$select=allowedOnlineMeetingProviders")).json()) as { allowedOnlineMeetingProviders?: string[] };
  return j.allowedOnlineMeetingProviders?.includes("teamsForBusiness") ?? false;
}

export async function msCreateEvent(
  token: string,
  ev: { title: string; start: string; end: string; attendees: string[]; description: string; teams: boolean; location?: string }
): Promise<{ link: string; teamsLink: string | null }> {
  const at = (iso: string) => ({ dateTime: new Date(iso).toISOString().slice(0, 19), timeZone: "UTC" });
  const res = await graph(token, "me/events", {
    method: "POST",
    body: JSON.stringify({
      subject: ev.title,
      body: { contentType: "Text", content: ev.description },
      start: at(ev.start),
      end: at(ev.end),
      attendees: ev.attendees.map((address) => ({ emailAddress: { address }, type: "required" })),
      ...(ev.location ? { location: { displayName: ev.location } } : {}),
      ...(ev.teams ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" } : {}),
    }),
  });
  const j = (await res.json()) as { webLink: string; onlineMeeting?: { joinUrl?: string } | null };
  return { link: j.webLink, teamsLink: j.onlineMeeting?.joinUrl ?? null };
}
