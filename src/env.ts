export interface Env {
  DB: D1Database;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  ENCRYPTION_KEY: string; // cualquier cadena secreta de 24+ caracteres
  ANTHROPIC_API_KEY: string;
  // Opcionales: si faltan, la conexión correspondiente no se ofrece
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  ZOOM_CLIENT_ID?: string;
  ZOOM_CLIENT_SECRET?: string;
}

export const SECRET_NAMES = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "ENCRYPTION_KEY",
  "ANTHROPIC_API_KEY",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "ZOOM_CLIENT_ID",
  "ZOOM_CLIENT_SECRET",
] as const;

export const microsoftReady = (e: Env) => !!(e.MICROSOFT_CLIENT_ID && e.MICROSOFT_CLIENT_SECRET);
export const zoomReady = (e: Env) => !!(e.ZOOM_CLIENT_ID && e.ZOOM_CLIENT_SECRET);

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/gmail.readonly", // leer correos
  "https://www.googleapis.com/auth/gmail.compose", // crear borradores y enviar los aprobados
  "https://www.googleapis.com/auth/calendar.events", // crear eventos con enlace de Meet
  "https://www.googleapis.com/auth/calendar.freebusy", // consultar huecos libres
];

export const MICROSOFT_SCOPES = ["openid", "profile", "email", "offline_access", "User.Read", "Mail.Read", "Mail.Send", "Calendars.ReadWrite"];
