export interface Env {
  DB: D1Database;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  ENCRYPTION_KEY: string; // 32 bytes en base64
  ANTHROPIC_API_KEY: string;
}

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/gmail.readonly", // leer correos
  "https://www.googleapis.com/auth/gmail.compose", // crear borradores y enviar los aprobados
  "https://www.googleapis.com/auth/calendar.events", // crear eventos con enlace de Meet
  "https://www.googleapis.com/auth/calendar.freebusy", // consultar huecos libres
];
