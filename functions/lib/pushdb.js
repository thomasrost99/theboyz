// Push subscriptions and settings in D1, and the two notifications. Shared by the Pages Functions and the scheduled Worker.
import { NAMES } from "./db.js";
import { okEndpoint, sendAll } from "./push.js";
import { DEFAULT_TIME, DEFAULT_TZ, nudgeDue, leftText, localParts, validTime, validTz } from "./nudge.js";

export const DEFAULTS = { finish: true, nudge: true, time: DEFAULT_TIME, tz: DEFAULT_TZ };
// Board-message pings are opt-in: a person is on only if they have a row in push_msgs (a separate table, so nobody is
// switched on by default and the live push_prefs table needs no ALTER).
const shape = (r, msg) => ({ ...(r ? { finish: !!r.finish, nudge: !!r.nudge, time: r.time, tz: r.tz } : DEFAULTS), msg });

export async function getPrefs(D, i) {
  const [r, m] = await Promise.all([D.prepare("SELECT finish, nudge, time, tz FROM push_prefs WHERE i=?").bind(i).first(), D.prepare("SELECT 1 x FROM push_msgs WHERE i=?").bind(i).first()]);
  return shape(r, !!m);
}
// Change any of finish / nudge / msg / time / tz; unknown or invalid values are ignored. Returns the new settings.
export async function setPrefs(D, i, b) {
  const p = await getPrefs(D, i);
  if (typeof b.finish === "boolean") p.finish = b.finish;
  if (typeof b.nudge === "boolean") p.nudge = b.nudge;
  if (typeof b.msg === "boolean") {
    p.msg = b.msg;
    await D.prepare(b.msg ? "INSERT OR IGNORE INTO push_msgs(i) VALUES(?)" : "DELETE FROM push_msgs WHERE i=?").bind(i).run();
  }
  if (validTime(b.time)) p.time = b.time;
  if (validTz(b.tz)) p.tz = b.tz;
  await D.prepare("INSERT OR REPLACE INTO push_prefs(i,finish,nudge,time,tz) VALUES(?,?,?,?,?)").bind(i, +p.finish, +p.nudge, p.time, p.tz).run();
  return p;
}

// Register (or re-assign) a device. Returns false for a bad subscription.
export async function subscribe(D, env, i, sub) {
  const e = sub?.endpoint, k = sub?.keys;
  if (typeof e !== "string" || e.length > 1000 || !okEndpoint(e, env) || typeof k?.p256dh !== "string" || typeof k?.auth !== "string" || k.p256dh.length > 200 || k.auth.length > 100) return false;
  await D.prepare("INSERT INTO push(endpoint,i,p256dh,auth,created) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(endpoint) DO UPDATE SET i=?2,p256dh=?3,auth=?4")
    .bind(e, i, k.p256dh, k.auth, Date.now()).run();
  await D.prepare("INSERT OR IGNORE INTO push_prefs(i,finish,nudge,time,tz) VALUES(?,1,1,?,?)").bind(i, DEFAULT_TIME, DEFAULT_TZ).run();
  return true;
}
// Only the owner can remove a device.
export async function unsubscribe(D, i, endpoint) {
  await D.prepare("DELETE FROM push WHERE endpoint=? AND i=?").bind(String(endpoint), i).run();
}
export async function deviceOf(D, i, endpoint) {
  return D.prepare("SELECT endpoint,p256dh,auth FROM push WHERE endpoint=? AND i=?").bind(String(endpoint), i).first();
}

// A day was just finished: tell everyone else who wants to know. `n` = days done, `day` = the day number.
export async function notifyFinish(env, D, me, day, n) {
  const { results } = await D.prepare(
    "SELECT p.endpoint, p.p256dh, p.auth FROM push p LEFT JOIN push_prefs f ON f.i=p.i WHERE p.i<>? AND COALESCE(f.finish,1)=1").bind(me).all();
  if (!results.length) return [];
  const milestone = [10, 25, 50, 75, 100].includes(n);
  return sendAll(env, D, results, {
    t: "Boyz 100", b: `${NAMES[me]} finished Day ${day}${milestone ? ` (${n} days done!)` : ""} ✅`, tag: `done-${me}`, url: `/#${me}`,
  });
}

// Someone posted on the board: tell the others who opted in (off by default). Never the sender.
export async function notifyMessage(env, D, me, text) {
  const { results } = await D.prepare("SELECT p.endpoint, p.p256dh, p.auth FROM push p JOIN push_msgs m ON m.i=p.i WHERE p.i<>?").bind(me).all();
  if (!results.length) return [];
  const t = String(text).replace(/\s+/g, " ").trim();
  const preview = t.length > 90 ? t.slice(0, 89).trimEnd() + "…" : t;
  return sendAll(env, D, results, { t: `${NAMES[me]} on the board`, b: preview, tag: `msg-${me}`, url: "/" }, { topic: null });
}

// Run from the scheduled Worker every 15 minutes: send each person's nudge once per local day if they haven't finished one today.
export async function runNudges(env, D, now = Date.now()) {
  const sent = [];
  const since = now - 3 * 86400000;
  const { results: rows } = await D.prepare("SELECT i, day, at FROM days").all();
  const { results: dev } = await D.prepare("SELECT endpoint, p256dh, auth, i FROM push").all();
  for (let i = 0; i < NAMES.length; i++) {
    const subs = dev.filter((d) => d.i === i);
    if (!subs.length) continue;
    const prefs = await getPrefs(D, i);
    const mine = rows.filter((r) => r.i === i);
    const { results: nd } = await D.prepare("SELECT date FROM nudged WHERE i=? ORDER BY date DESC LIMIT 3").bind(i).all();
    const doneDays = new Set(mine.map((r) => r.day));
    if (!nudgeDue({ prefs, now, doneAts: mine.filter((r) => r.at > since).map((r) => r.at), alreadyDates: nd.map((r) => r.date), daysDone: doneDays.size })) continue;
    let next = 1; while (doneDays.has(next)) next++;
    const date = localParts(now, prefs.tz).date;
    const claim = await D.prepare("INSERT OR IGNORE INTO nudged(i,date) VALUES(?,?)").bind(i, date).run(); // claim first so a slow tick can't double-send
    if (!claim.meta?.changes) continue;
    await sendAll(env, D, subs, { t: "Boyz 100", b: `Day ${next} is still open. ${leftText(now, prefs.tz)}.`, tag: "nudge", url: `/#${i}` });
    sent.push(i);
  }
  return sent;
}
