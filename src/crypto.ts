// Utilidades criptográficas: cifrado AES-GCM de tokens y hash SHA-256 de sesiones.

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// Acepta cualquier cadena secreta de 24+ caracteres y la convierte en una clave
// AES-256 mediante SHA-256 (no hace falta que sea base64 de 32 bytes).
async function importKey(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 24) throw new Error("ENCRYPTION_KEY debe tener al menos 24 caracteres");
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encrypt(plain: string, keyB64: string): Promise<string> {
  const key = await importKey(keyB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plain)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv, 0);
  out.set(ct, iv.length);
  return toBase64(out);
}

export async function decrypt(payloadB64: string, keyB64: string): Promise<string> {
  const key = await importKey(keyB64);
  const data = fromBase64(payloadB64);
  const iv = data.slice(0, 12);
  const ct = data.slice(12);
  return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct));
}

export function randomToken(bytes = 32): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytes));
  return toBase64(arr).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(input: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(input)));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}
