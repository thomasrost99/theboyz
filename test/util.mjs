// A fake phone and an RFC 8291 decryptor written separately from functions/lib/push.js encrypt().
import assert from "node:assert/strict";
import { b64u } from "../functions/lib/push.js";

export async function phone() {
  const k = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { k, pub: new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey)), auth: crypto.getRandomValues(new Uint8Array(16)) };
}
async function hk(salt, ikm, info, n) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, n * 8));
}
export async function decrypt(ph, body) {
  const salt = body.slice(0, 16), rs = new DataView(body.buffer, body.byteOffset).getUint32(16), idlen = body[20];
  const asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  assert.equal(rs, 4096);
  const asKey = await crypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, ph.k.privateKey, 256));
  const te = new TextEncoder();
  const info = new Uint8Array([...te.encode("WebPush: info\0"), ...ph.pub, ...asPub]);
  const ikm = await hk(ph.auth, shared, info, 32);
  const cek = await hk(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hk(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, ct));
  assert.equal(pt.at(-1), 2); // last-record delimiter
  return new TextDecoder().decode(pt.slice(0, -1));
}

