-- Esquema D1 del piloto. Cada fila de datos pertenece a un usuario (user_id).

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  created_at INTEGER NOT NULL
);

-- Refresh token de Google, cifrado con AES-GCM (clave en el secreto ENCRYPTION_KEY)
CREATE TABLE IF NOT EXISTS google_tokens (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_enc TEXT NOT NULL,
  scopes TEXT NOT NULL,
  connected_at INTEGER NOT NULL
);

-- Sesiones: guardamos solo el hash del identificador de la cookie
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

-- Resultado del triaje de cada correo
CREATE TABLE IF NOT EXISTS triage_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gmail_message_id TEXT NOT NULL,
  gmail_thread_id TEXT NOT NULL,
  sender TEXT,
  subject TEXT,
  summary TEXT,
  priority TEXT CHECK (priority IN ('alta','media','baja','ignorar')),
  needs_reply INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, gmail_message_id)
);

-- Borradores propuestos. Nada se envía sin status = 'approved'
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  triage_item_id TEXT REFERENCES triage_items(id) ON DELETE SET NULL,
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','sent','discarded')),
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_triage_user ON triage_items(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_drafts_user ON drafts(user_id, status);
