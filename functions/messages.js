// Message board in D1: text posts plus proof photos (every photo shows up as a photo post automatically,
// so nobody has to open individual days). Newest first, last 200. Posting text needs a sign-in.
// "done" items are the automatic 'finished Day N' posts written by /api when a day is first checked.
// Each item carries re: {emoji: [person index]}; a POST {react:{id,emoji}} toggles your own reaction (table reacts).
import { NAMES, json, who } from "./lib/auth.js";
import { db } from "./lib/db.js";
import { notifyMessage } from "./lib/pushdb.js";

// Any single emoji is a valid reaction (the phone's own emoji keyboard picks it): one grapheme, made of pictographs, flags or keycaps.
const g = new Intl.Segmenter();
export const isEmoji = (e) => typeof e === "string" && e.length > 0 && e.length <= 32 && [...g.segment(e)].length === 1
  && /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)/u.test(e) && !/\p{L}/u.test(e);

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const D = await db(env);
  if (request.method === "POST") {
    const me = await who(request, env);
    if (me < 0) return json({ error: "auth" }, 401);
    const body = await request.json();
    if (body.react) { // toggle my reaction on a feed item
      const { id, emoji } = body.react;
      if (!isEmoji(emoji) || !/^(m\d+|p[0-3]-\d+|d[0-3]-\d+)$/.test(String(id))) return json({ error: "bad" }, 400);
      const had = await D.prepare("SELECT 1 x FROM reacts WHERE mid=? AND i=? AND emoji=?").bind(id, me, emoji).first();
      await (had
        ? D.prepare("DELETE FROM reacts WHERE mid=? AND i=? AND emoji=?").bind(id, me, emoji)
        : D.prepare("INSERT OR IGNORE INTO reacts(mid,i,emoji,ts) VALUES(?,?,?,?)").bind(id, me, emoji, Date.now())).run();
    }
    const { text } = body;
    const t = String(text || "").trim().slice(0, 500);
    if (t) {
      const r = await D.prepare("INSERT INTO msgs(name,text,ts) VALUES(?,?,?)").bind(NAMES[me], t, Date.now()).run();
      if (r.meta?.changes) { const p = notifyMessage(env, D, me, t).catch((e) => console.log("message push failed", String(e).slice(0, 120))); if (ctx.waitUntil) ctx.waitUntil(p); else await p; } // opt-in pings; a push problem never fails the post
    }
  }
  const [m, p, rx, ch] = await D.batch([
    D.prepare("SELECT id,name,text,ts FROM msgs ORDER BY id DESC LIMIT 200"),
    D.prepare("SELECT p.i,p.day,p.ts,d.push,d.sit,d.pull FROM photos p LEFT JOIN days d ON d.i=p.i AND d.day=p.day ORDER BY p.ts DESC LIMIT 100"),
    D.prepare("SELECT mid,i,emoji FROM reacts ORDER BY ts"),
    D.prepare("SELECT i,day,ts,n,reps FROM cheers ORDER BY ts DESC LIMIT 100"),
  ]);
  const by = {}; // id -> { emoji: [person index, ...] }
  for (const r of rx.results) ((by[r.mid] ||= {})[r.emoji] ||= []).push(r.i);
  const done = new Set(ch.results.map((r) => `${r.i}-${r.day}`));
  const ph = new Map(p.results.map((r) => [`${r.i}-${r.day}`, r]));
  const merged = (id, pid) => { // a finished-day post also carries that day's photo and its reactions
    const a = by[id] || {}, b = by[pid] || {}, o = {};
    for (const e of new Set([...Object.keys(a), ...Object.keys(b)])) o[e] = [...new Set([...(a[e] || []), ...(b[e] || [])])];
    return o;
  };
  const feed = [
    ...m.results.map((r) => ({ type: "text", id: "m" + r.id, name: r.name, text: r.text, ts: r.ts, re: by["m" + r.id] || {} })),
    // a photo with no finished-day post (older days) stays its own post
    ...p.results.filter((r) => !done.has(`${r.i}-${r.day}`)).map((r) => ({ type: "photo", id: `p${r.i}-${r.day}`, name: NAMES[r.i], i: r.i, day: r.day, push: r.push, sit: r.sit, pull: r.pull, ts: r.ts, re: by[`p${r.i}-${r.day}`] || {} })),
    ...ch.results.map((r) => {
      const x = ph.get(`${r.i}-${r.day}`);
      return { type: "done", id: `d${r.i}-${r.day}`, name: NAMES[r.i], i: r.i, day: r.day, n: r.n, reps: r.reps, ts: r.ts, re: merged(`d${r.i}-${r.day}`, `p${r.i}-${r.day}`),
        ...(x ? { photo: x.ts, push: x.push, sit: x.sit, pull: x.pull } : {}) };
    }),
  ].sort((a, b) => b.ts - a.ts).slice(0, 200);
  return json(feed);
}
