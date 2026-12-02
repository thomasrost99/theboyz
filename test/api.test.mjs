// The push API and the two notifications against a real (in-memory) D1, with a local server standing in for the push service.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import { b64u } from "../functions/lib/push.js";
import { phone as newPhone, decrypt } from "./util.mjs";

// The private key is a secret kept outside the repo (or in VAPID_PRIVATE); without it these tests are skipped.
const keyFile = (process.env.LOCALAPPDATA || "") + "/SnoozeBot/theboyz/vapid.json";
const priv = process.env.VAPID_PRIVATE || (existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, "utf8")).private : null);
const skip = !priv;

let proxy, env, srv, port, got = [], status = 201;
const waits = [];
const ctxFor = (request) => ({ request, env, waitUntil: (p) => waits.push(p) });
const flush = async () => { await Promise.all(waits.splice(0)); };
const mod = {};

before(async () => {
  if (skip) return;
  proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL("../wrangler.toml", import.meta.url)), persist: false });
  env = { ...proxy.env, VAPID_PRIVATE: priv, VAPID_SUBJECT: "https://theboyz.pages.dev", PUSH_ALLOW_LOCAL: "1" };
  env.KV = undefined; // no legacy migration
  srv = http.createServer((req, res) => {
    const c = [];
    req.on("data", (d) => c.push(d));
    req.on("end", () => { got.push({ url: req.url, h: req.headers, body: Buffer.concat(c) }); res.statusCode = status; res.end(); });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  port = srv.address().port;
  for (const f of ["api", "auth", "push", "messages", "beer", "avatar"]) mod[f] = await import(`../functions/${f}.js`);
  mod.pushdb = await import("../functions/lib/pushdb.js");
});
after(async () => { srv?.close(); await proxy?.dispose(); });

const j = async (f, body, token) => {
  const req = new Request("http://x/" + f, { method: "POST", headers: token ? { authorization: "Bearer " + token } : {}, body: JSON.stringify(body) });
  const r = await mod[f].onRequest(ctxFor(req));
  return { status: r.status, body: await r.json() };
};
const signIn = async (i) => (await j("auth", { i, pin: "123" + i })).body.token;
const phones = {}; // fake device keys by name
async function phone(i, name) { // a fake device whose endpoint is our capture server
  const ph = await newPhone(); phones[name] = ph;
  return { endpoint: `http://127.0.0.1:${port}/${name}`, keys: { p256dh: b64u(ph.pub), auth: b64u(ph.auth) } };
}
const text = async (g) => JSON.parse(await decrypt(phones[g.url.slice(1)], new Uint8Array(g.body)));
const tokens = {};
const devs = {};

test("subscribe: needs a token, rejects bad subscriptions, never leaks endpoints", { skip }, async () => {
  for (const i of [0, 1, 2, 3]) tokens[i] = await signIn(i);
  assert.equal((await j("push", { action: "state" })).status, 401);
  for (const i of [0, 1, 2]) devs[i] = await phone(i, "p" + i);
  assert.equal((await j("push", { action: "subscribe", sub: { endpoint: "https://evil.example.com/x", keys: { p256dh: "a", auth: "b" } } }, tokens[0])).status, 400);
  assert.equal((await j("push", { action: "subscribe", sub: { endpoint: devs[0].endpoint } }, tokens[0])).status, 400);
  for (const i of [0, 1, 2]) {
    const r = await j("push", { action: "subscribe", sub: devs[i] }, tokens[i]);
    assert.equal(r.body.on, true);
    assert.deepEqual(r.body.prefs, { finish: true, nudge: true, time: "20:00", tz: "America/Chicago", msg: false }); // defaults
    assert.ok(!JSON.stringify(r.body).includes("127.0.0.1"));
  }
  assert.equal((await j("push", { action: "state", endpoint: devs[1].endpoint }, tokens[1])).body.on, true);
  assert.equal((await j("push", { action: "state", endpoint: devs[1].endpoint }, tokens[0])).body.on, false); // someone else's device
  const GET = await mod.push.onRequest(ctxFor(new Request("http://x/push")));
  assert.match((await GET.json()).key, /^B[\w-]{86}$/);
});

test("settings: toggles and time are per person and validated", { skip }, async () => {
  const r = await j("push", { action: "prefs", nudge: false, time: "21:30", tz: "America/New_York" }, tokens[1]);
  assert.deepEqual(r.body.prefs, { finish: true, nudge: false, time: "21:30", tz: "America/New_York", msg: false });
  const bad = await j("push", { action: "prefs", time: "25:99", tz: "Nope/Nope", finish: "yes" }, tokens[1]);
  assert.deepEqual(bad.body.prefs, { finish: true, nudge: false, time: "21:30", tz: "America/New_York", msg: false }); // unchanged
  assert.equal((await j("push", { action: "state" }, tokens[0])).body.prefs.time, "20:00"); // Tommy untouched
  await j("push", { action: "prefs", nudge: true, time: "20:00", tz: "America/Chicago" }, tokens[1]);
});

test("test notification goes only to the caller's own device", { skip }, async () => {
  got = [];
  assert.equal((await j("push", { action: "test", endpoint: devs[1].endpoint }, tokens[0])).status, 404); // not Tommy's device
  assert.equal(got.length, 0);
  const r = await j("push", { action: "test", endpoint: devs[0].endpoint }, tokens[0]);
  assert.equal(r.body.ok, true);
  assert.equal(got.length, 1); assert.equal(got[0].url, "/p0");
  assert.equal((await text(got[0])).b, "Test for Tommy: notifications work ✅");
  assert.match(got[0].h.authorization, /^vapid t=.+, k=B/); assert.equal(got[0].h["content-encoding"], "aes128gcm"); assert.ok(got[0].h.ttl);
});

test("finishing a day pushes to the other people only, honoring their switch", { skip }, async () => {
  await j("push", { action: "prefs", finish: false }, tokens[2]); // Rob opts out of finish pings
  got = [];
  const r = await j("api", { day: 31, on: true }, tokens[1]); // Hayden finishes Day 31
  assert.equal(r.status, 200); await flush();
  assert.deepEqual(got.map((g) => g.url), ["/p0"]); // not Hayden (the actor), not Rob (off)
  assert.deepEqual(await text(got[0]), { t: "Boyz 100", b: "Hayden finished Day 31 ✅", tag: "done-1", url: "/#1" });
  assert.equal(got[0].h.topic, "done-1"); // finish pushes keep their topic (these work on Apple)
  got = []; await j("api", { day: 31, on: true }, tokens[1]); await flush(); // the same day again is not a new finish
  assert.equal(got.length, 0);
  await j("push", { action: "prefs", finish: true }, tokens[2]);
});

test("partial reps that complete a day also notify; a push failure never breaks the check-off", { skip }, async () => {
  got = []; status = 500;
  for (const ex of ["push", "sit", "pull"]) await j("api", { action: "rep", day: 7, ex, n: 7 }, tokens[2]);
  await flush();
  assert.deepEqual(got.map((g) => g.url).sort(), ["/p0", "/p1"]);
  assert.equal((await j("api", {}, tokens[2])).body.days[2][6], true);
  status = 201;
});

test("410 from the push service forgets that device", { skip }, async () => {
  status = 410; got = [];
  await j("api", { day: 40, on: true }, tokens[0]); await flush();
  assert.ok(got.length >= 1);
  status = 201;
  const left = (await env.DB.prepare("SELECT endpoint FROM push").all()).results.map((r) => r.endpoint.split("/").pop());
  assert.ok(!left.includes("p1") && !left.includes("p2") && left.includes("p0"), left.join());
});

test("nudge: once per local day, only to people with nothing finished today", { skip }, async () => {
  const D = env.DB;
  for (const i of [1, 2]) await j("push", { action: "subscribe", sub: devs[i] }, tokens[i]); // bring them back
  await D.prepare("DELETE FROM nudged").run();
  await D.prepare("UPDATE days SET at=?").bind(Date.parse("2026-11-28T12:00:00Z")).run(); // everyone's finishes were "yesterday"
  await D.prepare("UPDATE days SET at=? WHERE i=2 AND day=7").bind(Date.parse("2026-11-30T01:00:00Z")).run(); // Rob finished at 7 PM Nov 29
  const eight = Date.parse("2026-11-30T02:00:00Z"); // 8:00 PM Nov 29 in Chicago
  got = [];
  assert.deepEqual(await mod.pushdb.runNudges(env, D, eight - 15 * 60000), []); // 7:45 PM: too early
  assert.deepEqual((await mod.pushdb.runNudges(env, D, eight)).sort(), [0, 1]); // Tommy and Hayden; Rob already finished today
  assert.deepEqual(got.map((g) => g.url).sort(), ["/p0", "/p1"]);
  const ms = await Promise.all(got.map(text));
  assert.deepEqual(ms.map((m) => m.b), ["Day 1 is still open. 4 hours left.", "Day 1 is still open. 4 hours left."]); // next unfinished day
  assert.deepEqual(await mod.pushdb.runNudges(env, D, eight + 15 * 60000), []); // next tick: no repeat
  assert.equal(got.length, 2);
  assert.deepEqual((await mod.pushdb.runNudges(env, D, eight + 86400000)).sort(), [0, 1, 2]); // tomorrow it is due again
});

test("nudge off switch and unsubscribing stop it; only the owner can remove a device", { skip }, async () => {
  await env.DB.prepare("DELETE FROM nudged").run();
  await j("push", { action: "prefs", nudge: false }, tokens[0]);
  await j("push", { action: "unsubscribe", endpoint: devs[2].endpoint }, tokens[1]); // Hayden can't remove Rob's phone
  await j("push", { action: "unsubscribe", endpoint: devs[1].endpoint }, tokens[1]);
  assert.deepEqual(await mod.pushdb.runNudges(env, env.DB, Date.parse("2026-12-05T02:30:00Z")), [2]);
});

test("board messages: off by default, opt-in per person, preview names the sender, never the sender", { skip }, async () => {
  const D = env.DB;
  for (const i of [0, 1, 2]) await j("push", { action: "subscribe", sub: devs[i] }, tokens[i]); // all three devices back, nobody opted in
  for (const i of [0, 1, 2]) assert.equal((await j("push", { action: "state" }, tokens[i])).body.prefs.msg, false);
  got = [];
  await j("messages", { text: "anyone up?" }, tokens[1]); await flush();
  assert.equal(got.length, 0); // nobody turned it on: silence
  // Tommy and Hayden opt in; Rob stays off
  assert.equal((await j("push", { action: "prefs", msg: true }, tokens[0])).body.prefs.msg, true);
  await j("push", { action: "prefs", msg: true }, tokens[1]);
  assert.equal((await j("push", { action: "state" }, tokens[2])).body.prefs.msg, false);
  assert.equal((await j("push", { action: "state" }, tokens[0])).body.prefs.finish, true); // other switches untouched
  got = [];
  const long = "x".repeat(200);
  const r = await j("messages", { text: "  gym at   6 \n tomorrow?  " }, tokens[1]); await flush();
  assert.equal(r.status, 200);
  assert.deepEqual(got.map((g) => g.url), ["/p0"]); // Tommy only: not Hayden (sender), not Rob (off)
  assert.deepEqual(await text(got[0]), { t: "Hayden on the board", b: "gym at 6 tomorrow?", tag: "msg-1", url: "/" });
  assert.equal(got[0].h.topic, undefined); // Apple rejects the topic "msg-N" with a 400, so message pushes carry none
  got = []; await j("messages", { text: long }, tokens[2]); await flush(); // Rob posts: Tommy and Hayden hear it, preview is short
  assert.deepEqual(got.map((g) => g.url).sort(), ["/p0", "/p1"]);
  const m = await text(got[0]); assert.equal(m.t, "Rob on the board"); assert.ok(m.b.length <= 90 && m.b.endsWith("…"));
  got = []; await j("messages", { react: { id: "m1", emoji: "🔥" } }, tokens[2]); await flush(); // reactions don't ping
  assert.equal(got.length, 0);
  got = []; status = 500; assert.equal((await j("messages", { text: "push service down" }, tokens[2])).status, 200); status = 201; // never breaks the post
  await j("push", { action: "prefs", msg: false }, tokens[0]); got = [];
  await j("messages", { text: "again" }, tokens[2]); await flush();
  assert.deepEqual(got.map((g) => g.url), ["/p1"]); // Tommy switched back off
  assert.equal((await D.prepare("SELECT COUNT(*) c FROM push_msgs").first()).c, 1);
});

test("beer tracker: Rob has a counter like the others, only for himself", { skip }, async () => {
  const r = await j("beer", { action: "add" }, tokens[2]);
  assert.equal(r.status, 200); assert.deepEqual(r.body.players, [0, 1, 2, 3]);
  assert.equal(r.body.total[2], 1);
  await j("beer", { action: "add" }, tokens[0]);
  assert.deepEqual((await j("beer", { action: "undo" }, tokens[2])).body.total, [1, 0, 0, 0]); // undo removes only his own
});

test("reactions: any single emoji works, text and multiples are rejected, old emoji still toggle, reactions never push", { skip }, async () => {
  const D = env.DB;
  await D.prepare("INSERT INTO msgs(name,text,ts) VALUES('Tommy','react to me',?)").bind(Date.now()).run();
  const id = "m" + (await D.prepare("SELECT MAX(id) m FROM msgs").first()).m;
  const feedRe = (r) => r.body.find((x) => x.id === id).re;
  for (const e of ["🥹", "👍🏽", "🇺🇸", "😢"]) assert.ok(feedRe(await j("messages", { react: { id, emoji: e } }, tokens[1]))[e].includes(1), e);
  for (const bad of ["hi", "👍👍", "", "<b>", "1"]) assert.equal((await j("messages", { react: { id, emoji: bad } }, tokens[1])).status, 400, bad);
  const r = await j("messages", { react: { id, emoji: "😢" } }, tokens[1]); // tap again: removed
  assert.ok(!feedRe(r)["😢"]?.length && feedRe(r)["🥹"].includes(1));
  got = []; await flush(); assert.equal(got.length, 0);
});

// Profile photos. Each history entry records who uploaded it; nobody uploads for themselves; you may pick your own current photo only
// from entries somebody else uploaded (or the seeded originals).
const jpeg = (n) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 200 }, (_, k) => (k + n) % 256)])], { type: "image/jpeg" });
const upload = async (target, token, { full = jpeg(1), thumb = jpeg(2) } = {}) => {
  const f = new FormData(); f.append("target", String(target)); f.append("full", full, "full.jpg"); f.append("thumb", thumb, "thumb.jpg");
  const r = await mod.avatar.onRequest(ctxFor(new Request("http://x/avatar", { method: "POST", headers: token ? { authorization: "Bearer " + token } : {}, body: f })));
  return { status: r.status, body: await r.json() };
};
const setAv = async (target, id, token) => j("avatar", { action: "set", target, id }, token);
const listAv = async (i) => (await (await mod.avatar.onRequest(ctxFor(new Request("http://x/avatar?list=" + i)))).json());

test("avatars: friends upload for you, never yourself; each entry keeps its uploader and nothing is deleted", { skip }, async () => {
  assert.equal((await upload(1, null)).status, 401);
  assert.equal((await upload(1, tokens[1])).status, 403); // Hayden can't upload for himself
  const a = await upload(1, tokens[2]); assert.equal(a.status, 200); // Rob uploads for Hayden
  const b = await upload(1, tokens[0]); assert.equal(b.status, 200); // Tommy uploads for Hayden: becomes current
  let l = await listAv(1);
  assert.equal(l.cur, b.body.cur); assert.deepEqual(l.items.map((x) => [x.id, x.by]), [[b.body.cur, 0], [a.body.cur, 2]]); // newest first, uploader kept
  assert.equal((await j("api", {}, tokens[0])).body.av[1], b.body.cur); // the home screen sees the current id
  // Hayden may pick Rob's photo for himself, since a friend uploaded it
  assert.equal((await setAv(1, a.body.cur, tokens[1])).status, 200);
  assert.equal((await listAv(1)).cur, a.body.cur);
  // anyone may pick for someone else; history is untouched
  assert.equal((await setAv(1, b.body.cur, tokens[3])).status, 200);
  l = await listAv(1); assert.equal(l.cur, b.body.cur); assert.equal(l.items.length, 2);
  // an entry Hayden uploaded himself (legacy/forged row) can't be picked by him, but others can
  const mineRow = await env.DB.prepare("INSERT INTO avatars(i,full,thumb,ts,by) VALUES(1,?,?,?,1)").bind([0xff, 0xd8, 1], [0xff, 0xd8, 1], Date.now()).run();
  assert.equal((await setAv(1, mineRow.meta.last_row_id, tokens[1])).status, 403);
  assert.equal((await setAv(1, mineRow.meta.last_row_id, tokens[2])).status, 200);
  // a seeded original (by -1) is selectable by its owner
  const seeded = await env.DB.prepare("INSERT INTO avatars(i,full,thumb,ts,by) VALUES(0,?,?,?,-1)").bind([0xff, 0xd8, 1], [0xff, 0xd8, 1], 1).run();
  assert.equal((await setAv(0, seeded.meta.last_row_id, tokens[0])).status, 200);
  // an id that belongs to someone else's history, bad action, bad target, signed out
  assert.equal((await setAv(0, a.body.cur, tokens[0])).status, 400);
  assert.equal((await j("avatar", { action: "nope", target: 1, id: a.body.cur }, tokens[2])).status, 400);
  assert.equal((await setAv(9, 1, tokens[2])).status, 400);
  assert.equal((await setAv(1, a.body.cur, null)).status, 401);
});

test("avatars: uploads are validated (JPEG only, size limits) and images are served immutable", { skip }, async () => {
  const notJpeg = new Blob([new Uint8Array(300).fill(7)], { type: "image/jpeg" });
  assert.equal((await upload(1, tokens[2], { full: notJpeg })).status, 415);
  assert.equal((await upload(1, tokens[2], { thumb: new Blob([new Uint8Array([0xff, 0xd8, 0xff, ...new Uint8Array(160000)])]) })).status, 413);
  assert.equal((await upload(1, tokens[2], { full: new Blob([new Uint8Array([0xff, 0xd8, 0xff, ...new Uint8Array(460000)])]) })).status, 413);
  const f = new FormData(); f.append("target", "1");
  assert.equal((await mod.avatar.onRequest(ctxFor(new Request("http://x/avatar", { method: "POST", headers: { authorization: "Bearer " + tokens[2] }, body: f })))).status, 400); // no files
  const ok = await upload(1, tokens[2]);
  const t = await mod.avatar.onRequest(ctxFor(new Request(`http://x/avatar?id=${ok.body.cur}&t=thumb`)));
  assert.equal(t.status, 200); assert.equal(t.headers.get("content-type"), "image/jpeg"); assert.match(t.headers.get("cache-control"), /immutable/);
  const bytes = new Uint8Array(await t.arrayBuffer()); assert.equal(bytes[0], 0xff); assert.equal(bytes[1], 0xd8);
  assert.equal((await mod.avatar.onRequest(ctxFor(new Request("http://x/avatar?id=999999")))).status, 404);
  assert.equal((await mod.avatar.onRequest(ctxFor(new Request("http://x/avatar?list=7")))).status, 400);
  got = []; await flush(); assert.equal(got.length, 0); // no notifications from photo changes
});

test("avatars: photo management: the current one falls back to the newest left, then to the placeholder; originals aren't re-seeded", { skip }, async () => {
  const D = env.DB;
  const del = (target, id, token) => j("avatar", { action: "delete", target, id }, token);
  const a = (await upload(3, tokens[0])).body.cur, b = (await upload(3, tokens[1])).body.cur, c = (await upload(3, tokens[2])).body.cur; // Jack's photos; c is current
  for (const t of [1, 2, 3]) assert.equal((await mod.avatar.onRequest(ctxFor(new Request("http://x/avatar", { method: "POST", headers: { authorization: "Bearer " + tokens[t] }, body: JSON.stringify({ action: "delete", target: 3, id: b }) })))).status, 404, "person " + t); // plain 404, no explanation
  assert.equal((await del(3, b, null)).status, 401);
  assert.equal((await D.prepare("SELECT COUNT(*) n FROM avatars WHERE i=3").first()).n, 3); // nothing was removed
  assert.equal((await del(2, b, tokens[0])).status, 400); // wrong person's id
  assert.equal((await del(3, b, tokens[0])).status, 200); // a non-current photo
  assert.equal((await listAv(3)).cur, c); assert.deepEqual((await listAv(3)).items.map((x) => x.id), [c, a]);
  const r = await del(3, c, tokens[0]); // the current one: falls back to the newest remaining
  assert.equal(r.body.cur, a); assert.equal((await listAv(3)).cur, a);
  assert.equal((await D.prepare("SELECT COUNT(*) n FROM avatars WHERE id IN (?,?)").bind(b, c).first()).n, 0); // thumb and full are gone for good
  assert.equal((await mod.avatar.onRequest(ctxFor(new Request(`http://x/avatar?id=${c}&t=full`)))).status, 404);
  assert.equal((await del(3, a, tokens[0])).body.cur, -1); // none left: placeholder
  assert.equal((await j("api", {}, tokens[0])).body.av[3], -1);
  assert.deepEqual(await listAv(3), { cur: -1, items: [] }); // viewing doesn't bring an original back
  assert.equal((await upload(3, tokens[1])).status, 200); // a friend can add a new one afterwards
  // nobody uploads for themselves
  assert.equal((await upload(0, tokens[0])).status, 403);
});

test("avatars: the id list for the display rotation is newest first per person and carries no images", { skip }, async () => {
  const r = await mod.avatar.onRequest(ctxFor(new Request("http://x/avatar?ids=1")));
  const d = await r.json();
  assert.equal(d.ids.length, 4);
  for (const l of d.ids) assert.deepEqual(l, [...l].sort((a, b) => b - a));
  assert.ok(d.ids[1].length >= 2);
});
