// Reminder emails need the customer's link, but the database only keeps a hash of
// the link token. So at send time the token is also stored encrypted (AES-GCM) with a
// key derived from the admin secret. Without that secret the stored value is useless.

const enc = new TextEncoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(secret) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("gtah-link-key:" + secret));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptToken(token, secret) {
  if (!secret) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(secret), enc.encode(token)));
  return `v1.${b64(iv)}.${b64(ct)}`;
}

export async function decryptToken(blob, secret) {
  try {
    if (!secret || typeof blob !== "string") return null;
    const [v, iv, ct] = blob.split(".");
    if (v !== "v1") return null;
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await keyFrom(secret), unb64(ct));
    return new TextDecoder().decode(pt);
  } catch { return null; }
}
