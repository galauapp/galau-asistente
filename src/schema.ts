import { Env } from "./env";

let ready = false;

/** Migración automática: crea lo que falte. Se ejecuta una vez por instancia del Worker. */
export async function ensureSchema(env: Env): Promise<void> {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS events_pending (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL, attendees TEXT NOT NULL,
      description TEXT, meet INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'pending',
      link TEXT, created_at INTEGER NOT NULL)`),
    // Cuentas de Microsoft y Zoom (la de Google sigue en google_tokens)
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS connections (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('microsoft','zoom')),
      subject TEXT, account_email TEXT, refresh_token_enc TEXT NOT NULL, connected_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, provider), UNIQUE (provider, subject))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, zoom_link TEXT, teams_link TEXT)`),
  ]);
  const columns: [string, string][] = [
    ["triage_items", "action TEXT"],
    ["triage_items", "account TEXT NOT NULL DEFAULT 'google'"],
    ["drafts", "account TEXT NOT NULL DEFAULT 'google'"],
    ["events_pending", "account TEXT NOT NULL DEFAULT 'google'"],
    ["events_pending", "video TEXT"],
    ["events_pending", "video_link TEXT"],
    ["oauth_states", "provider TEXT NOT NULL DEFAULT 'google'"],
    ["oauth_states", "user_id TEXT"],
  ];
  for (const [table, def] of columns) {
    try {
      await env.DB.prepare(`ALTER TABLE ${table} ADD COLUMN ${def}`).run();
    } catch (e) {
      if (!/duplicate column/i.test(String(e))) throw e;
    }
  }
  ready = true;
}
