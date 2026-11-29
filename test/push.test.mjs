// Crypto and time logic for Web Push, checked against independent decryption and real instants.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { encrypt, vapidHeader, okEndpoint, b64u, unb64u, VAPID_PUBLIC } from "../functions/lib/push.js";
import { phone, decrypt } from "./util.mjs";
import { localParts, nudgeDue, leftText, fmt12, validTime, validTz } from "../functions/lib/nudge.js";

test("payload encrypts so the subscriber can decrypt it (RFC 8291)", async () => {
  const ph = await phone();
  const msg = JSON.stringify({ t: "Boyz 100", b: "Hayden finished Day 31 ✅" });
  const body = await encrypt(msg, b64u(ph.pub), b64u(ph.auth));
  assert.equal(await decrypt(ph, body), msg);
  assert.notEqual(b64u(await encrypt(msg, b64u(ph.pub), b64u(ph.auth))), b64u(body)); // fresh salt and key each time
});

// The private key is a secret kept outside the repo (or in VAPID_PRIVATE); without it this one test is skipped.
const keyFile = (process.env.LOCALAPPDATA || "") + "/SnoozeBot/theboyz/vapid.json";
const priv = process.env.VAPID_PRIVATE || (existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, "utf8")).private : null);
test("VAPID header: ES256 JWT verifies with the public key, right audience, short expiry", { skip: !priv }, async () => {
  const now = Date.UTC(2026, 10, 29, 15);
  const h = await vapidHeader("https://web.push.apple.com/abc", { VAPID_PRIVATE: priv, VAPID_SUBJECT: "https://theboyz.pages.dev" }, now);
  const [, t, k] = h.match(/^vapid t=(\S+), k=(\S+)$/);
  assert.equal(k, VAPID_PUBLIC);
  const [hd, cl, sg] = t.split(".");
  const pub = unb64u(VAPID_PUBLIC);
  const key = await crypto.subtle.importKey("raw", pub, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, unb64u(sg), new TextEncoder().encode(hd + "." + cl)));
  const c = JSON.parse(new TextDecoder().decode(unb64u(cl)));
  assert.equal(c.aud, "https://web.push.apple.com");
  assert.equal(c.sub, "https://theboyz.pages.dev");
  assert.ok(c.exp * 1000 - now <= 12 * 3600e3);
  assert.equal(unb64u(sg).length, 64);
});

test("endpoints: only real push services over https; local http only when allowed", () => {
  assert.ok(okEndpoint("https://web.push.apple.com/x"));
  assert.ok(okEndpoint("https://fcm.googleapis.com/fcm/send/x"));
  assert.ok(okEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x"));
  assert.ok(!okEndpoint("https://evil.example.com/x"));
  assert.ok(!okEndpoint("https://web.push.apple.com.evil.com/x"));
  assert.ok(!okEndpoint("http://web.push.apple.com/x"));
  assert.ok(!okEndpoint("http://127.0.0.1:9/x"));
  assert.ok(okEndpoint("http://127.0.0.1:9/x", { PUSH_ALLOW_LOCAL: "1" }));
  assert.ok(!okEndpoint("http://localhost:9/x", { PUSH_ALLOW_LOCAL: "1" }));
});

test("local time in Chicago for real instants, across DST", () => {
  assert.deepEqual(localParts(Date.UTC(2026, 10, 30, 2, 0), "America/Chicago"), { date: "2026-11-29", min: 20 * 60 }); // CST: 8:00 PM
  assert.deepEqual(localParts(Date.UTC(2026, 6, 1, 1, 0), "America/Chicago"), { date: "2026-06-30", min: 20 * 60 }); // CDT: 01:00 UTC is 8:00 PM
  assert.deepEqual(localParts(Date.UTC(2026, 10, 30, 6, 0), "America/Chicago"), { date: "2026-11-30", min: 0 }); // midnight is 0, not 24
  // spring forward 2026-03-08: 7:59 PM CDT is 00:59 UTC the next day
  assert.deepEqual(localParts(Date.UTC(2026, 2, 9, 0, 59), "America/Chicago"), { date: "2026-03-08", min: 19 * 60 + 59 });
});

const P = { nudge: true, time: "20:00", tz: "America/Chicago" };
const at = (iso) => Date.parse(iso);
test("nudge: not before the time, yes at it, not after the window", () => {
  const base = { prefs: P, doneAts: [], daysDone: 30 };
  assert.equal(nudgeDue({ ...base, now: at("2026-11-30T01:45:00Z") }), false); // 7:45 PM
  assert.equal(nudgeDue({ ...base, now: at("2026-11-30T02:00:00Z") }), true);  // 8:00 PM
  assert.equal(nudgeDue({ ...base, now: at("2026-11-30T04:45:00Z") }), true);  // 10:45 PM (a missed tick still sends)
  assert.equal(nudgeDue({ ...base, now: at("2026-11-30T05:15:00Z") }), false); // 11:15 PM, past the 3-hour window
  assert.equal(nudgeDue({ ...base, now: at("2026-11-30T14:00:00Z") }), false); // 8 AM
});
test("nudge: skipped when finished today (local date), already sent, off, or at Day 100", () => {
  const now = at("2026-11-30T02:30:00Z"); // 8:30 PM on 11/29
  const base = { prefs: P, now, doneAts: [], daysDone: 30 };
  assert.equal(nudgeDue({ ...base, doneAts: [at("2026-11-29T15:00:00Z")] }), false); // finished 9 AM today
  assert.equal(nudgeDue({ ...base, doneAts: [at("2026-11-30T01:30:00Z")] }), false); // 7:30 PM today, already next UTC day
  assert.equal(nudgeDue({ ...base, doneAts: [at("2026-11-28T20:00:00Z")] }), true);  // yesterday only
  assert.equal(nudgeDue({ ...base, doneAts: [null] }), true); // old rows with no time
  assert.equal(nudgeDue({ ...base, alreadyDates: ["2026-11-29"] }), false);
  assert.equal(nudgeDue({ ...base, alreadyDates: ["2026-11-28"] }), true);
  assert.equal(nudgeDue({ ...base, prefs: { ...P, nudge: false } }), false);
  assert.equal(nudgeDue({ ...base, daysDone: 100 }), false);
});
test("nudge: per-person time and zone", () => {
  const now = at("2026-11-30T02:00:00Z"); // 8 PM Chicago, 9 PM New York
  assert.equal(nudgeDue({ prefs: { ...P, time: "21:00" }, now, doneAts: [] }), false);
  assert.equal(nudgeDue({ prefs: { ...P, time: "21:00", tz: "America/New_York" }, now, doneAts: [] }), true);
});
test("formatting and validation", () => {
  assert.equal(fmt12("20:00"), "8:00 PM"); assert.equal(fmt12("00:30"), "12:30 AM"); assert.equal(fmt12("12:00"), "12:00 PM");
  assert.equal(leftText(at("2026-11-30T02:00:00Z"), "America/Chicago"), "4 hours left");
  assert.equal(leftText(at("2026-11-30T05:15:00Z"), "America/Chicago"), "45 minutes left");
  assert.ok(validTime("08:05") && !validTime("24:00") && !validTime("8:00"));
  assert.ok(validTz("America/Chicago") && !validTz("Mars/Base") && !validTz(5));
});
