// Web Push by hand with WebCrypto only (RFC 8291 aes128gcm payloads, RFC 8292 VAPID). Runs in Pages Functions, the
// scheduled Worker and Node (tests). The private key is a secret (env.VAPID_PRIVATE); the public key is public by nature.
export const VAPID_PUBLIC = "BBwawyEk4HJdeBm6hHtPTI4VuZJCZSnM7mDqpWJOSpzlPCCyl6GT06oBi3k5IBz7b1IYZucKswjlqBEwTE8n2mY";

const enc = new TextEncoder();
export const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(String(s).length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bytes * 8));
}

// Encrypt `text` for a subscription's keys ({p256dh, auth}, both base64url). Returns the request body (one record).
export async function encrypt(text, p256dh, auth) {
  const ua = unb64u(p256dh), secret = unb64u(auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(secret, shared, cat(enc.encode("WebPush: info\0"), ua, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = cat(enc.encode(text), Uint8Array.of(2)); // 0x02 = last record
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, body));
  return cat(salt, Uint8Array.of(0, 0, 0x10, 0), Uint8Array.of(asPub.length), asPub, ct); // record size 4096
}

// Authorization header for a push service: a signed ES256 JWT for the endpoint's origin.
export async function vapidHeader(endpoint, env, now = Date.now()) {
  const pub = unb64u(VAPID_PUBLIC);
  const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: env.VAPID_PRIVATE };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || "https://theboyz.pages.dev" })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + claims)); // raw r||s already
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${VAPID_PUBLIC}`;
}

// Push services we accept endpoints from (the endpoint is a URL we will fetch, so it is never taken on trust).
const HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export function okEndpoint(url, env = {}) {
  let u; try { u = new URL(url); } catch { return false; }
  if (env.PUSH_ALLOW_LOCAL && u.protocol === "http:" && u.hostname === "127.0.0.1") return true; // local testing only
  return u.protocol === "https:" && !u.port && HOSTS.some((r) => r.test(u.hostname));
}

// Send one notification. Returns the HTTP status (0 if the fetch itself failed). 404/410 mean the device is gone.
// `topic` (collapses a still-queued push with the same topic) defaults to the tag; pass null for none. Apple answers 400 to the
// topic "msg-2", so board-message pushes go without one (the tag still collapses them on the phone).
export async function sendOne(env, sub, msg, { ttl = 3600, topic = msg.tag } = {}) {
  if (!env.VAPID_PRIVATE || !okEndpoint(sub.endpoint, env)) return 0;
  try {
    const r = await fetch(sub.endpoint, {
      method: "POST",
      headers: { authorization: await vapidHeader(sub.endpoint, env), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(ttl), urgency: "normal", ...(topic ? { topic: String(topic).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) } : {}) },
      body: await encrypt(JSON.stringify(msg), sub.p256dh, sub.auth),
    });
    if (r.status >= 300) console.log("push send failed", JSON.stringify({ tag: msg.tag, status: r.status, host: new URL(sub.endpoint).hostname }));
    return r.status;
  } catch (e) { console.log("push send error", JSON.stringify({ tag: msg.tag, error: String(e).slice(0, 80) })); return 0; }
}

// Send to many subscription rows; forget the ones the push service says are gone, note the ones that worked.
export async function sendAll(env, D, subs, msg, opts) {
  const out = await Promise.all(subs.map(async (s) => {
    const st = await sendOne(env, s, msg, opts);
    if (st === 404 || st === 410) await D.prepare("DELETE FROM push WHERE endpoint=?").bind(s.endpoint).run();
    else if (st >= 200 && st < 300) await D.prepare("UPDATE push SET last_ok=? WHERE endpoint=?").bind(Date.now(), s.endpoint).run();
    return st;
  }));
  return out;
}
