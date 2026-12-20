// Optional PIN for the GitHub key: with a PIN the key is stored ENCRYPTED (PBKDF2 + AES-GCM) and only lives in memory
// after you unlock. Without a PIN it is stored as plain text in this browser, like before.
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const enc = new TextEncoder();

async function keyFrom(pin, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function seal(text, pin, iterations = 200000) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(pin, salt, iterations);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text));
  return { v: 1, it: iterations, salt: b64(salt), iv: b64(iv), data: b64(data) };
}

export async function open(sealed, pin) {
  const key = await keyFrom(pin, unb64(sealed.salt), sealed.it || 200000);
  try {
    const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(sealed.iv) }, key, unb64(sealed.data));
    return new TextDecoder().decode(out);
  } catch (e) {
    throw new Error("Wrong PIN");
  }
}
