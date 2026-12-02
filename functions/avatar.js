// Profile photos. One current photo per person, and every photo ever set is kept in that person's history.
// RULES (enforced here by the signed-in person, not just hidden in the UI). Every history entry records who uploaded it (`by`;
// -1 = the original avatar files, seeded). A new upload (multipart: target, full, thumb, as JPEG) is only for OTHER people:
// you can never upload a photo for yourself. Picking a photo from a person's history (JSON {action:"set", target, id}) is allowed for
// anyone, and for yourself too, but only an entry somebody else uploaded (or a seeded one), never one you uploaded.
//   GET ?id=N&t=thumb|full   the JPEG (immutable, so cached hard)
//   GET ?ids=1               { ids: [[id, ...] per person, newest first] } for the display rotation (no images, no seeding)
//   GET ?list=i              { cur, items:[{id,ts,by}] } newest first; seeds the old avatar files as the first history entry
// Photo management: {action:"delete", target, id} removes an entry for good; the current photo falls back to the newest remaining one, or
// to the plain initial (cur = -1) when none are left, and seeding never brings the originals back.
// The home screen gets each person's current id from /api (`av`: 0 = original file not yet seeded, -1 = placeholder).
import { json, who, NAMES } from "./lib/auth.js";
import { db } from "./lib/db.js";

const SLUG = ["tommy", "hayden", "rob", "jack"];
const MAX_FULL = 450000, MAX_THUMB = 150000, MAX_HISTORY = 100;
const isJpeg = (b) => b.byteLength > 100 && b[0] === 0xff && b[1] === 0xd8;
const bytes = (u8) => [...u8]; // D1 takes BLOBs as arrays, like photo.js

// The files that were the avatars before this feature become each person's first history entry (Rob's tall photo is the full
// version of his head-and-shoulders thumbnail).
async function seed(D, env, url, i) {
  if (!env.ASSETS || await D.prepare("SELECT 1 x FROM avatar_cur WHERE i=?").bind(i).first() || await D.prepare("SELECT 1 x FROM avatars WHERE i=?").bind(i).first()) return;
  const get = async (f) => new Uint8Array(await (await env.ASSETS.fetch(new URL("/avatars/" + f, url))).arrayBuffer());
  const thumb = await get(SLUG[i] + ".jpg"), full = i === 2 ? await get("rob-full.jpg") : thumb;
  if (!isJpeg(thumb) || !isJpeg(full)) return;
  const r = await D.prepare("INSERT INTO avatars(i,full,thumb,ts,by) SELECT ?1,?2,?3,?4,-1 WHERE NOT EXISTS (SELECT 1 FROM avatars WHERE i=?1)")
    .bind(i, bytes(full), bytes(thumb), 1795000000000).run();
  if (r.meta?.changes) await D.prepare("INSERT OR IGNORE INTO avatar_cur(i,id) VALUES(?, (SELECT MAX(id) FROM avatars WHERE i=?))").bind(i, i).run();
}

export async function onRequest({ request, env }) {
  const D = await db(env);
  const u = new URL(request.url);
  if (request.method === "GET") {
    const id = +u.searchParams.get("id");
    if (id > 0) {
      const col = u.searchParams.get("t") === "full" ? "full" : "thumb";
      const r = await D.prepare(`SELECT ${col} d FROM avatars WHERE id=?`).bind(id).first();
      if (!r?.d) return new Response("none", { status: 404 });
      return new Response(new Uint8Array(r.d), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
    }
    if (u.searchParams.get("ids")) {
      const ids = NAMES.map(() => []);
      for (const r of (await D.prepare("SELECT id,i FROM avatars ORDER BY id DESC").all()).results) ids[r.i]?.push(r.id);
      return json({ ids });
    }
    const i = parseInt(u.searchParams.get("list"), 10);
    if (!(i >= 0 && i < 4)) return json({ error: "bad" }, 400);
    await seed(D, env, request.url, i);
    const { results } = await D.prepare("SELECT id,ts,by FROM avatars WHERE i=? ORDER BY id DESC").bind(i).all();
    const cur = await D.prepare("SELECT id FROM avatar_cur WHERE i=?").bind(i).first();
    return json({ cur: cur?.id || 0, items: results });
  }
  if (request.method !== "POST") return json({ error: "method" }, 405);
  const me = await who(request, env);
  if (me < 0) return json({ error: "auth" }, 401);
  const isForm = (request.headers.get("content-type") || "").includes("multipart/form-data");
  const form = isForm ? await request.formData().catch(() => null) : null;
  const body = isForm ? null : await request.json().catch(() => ({}));
  const target = parseInt(isForm ? form?.get("target") : body?.target, 10);
  if (!(target >= 0 && target < 4)) return json({ error: "target" }, 400);
  if (isForm && target === me) return json({ error: "You can't upload a photo for yourself" }, 403);
  await seed(D, env, request.url, target);
  if (!isForm && body.action === "delete") { // photo management
    if (me !== 0) return new Response("Not found", { status: 404 }); // same as an unknown route
    const id = +body.id;
    if (!(await D.prepare("SELECT 1 x FROM avatars WHERE id=? AND i=?").bind(id, target).first())) return json({ error: "id" }, 400);
    await D.prepare("DELETE FROM avatars WHERE id=? AND i=?").bind(id, target).run();
    const cur = await D.prepare("SELECT id FROM avatar_cur WHERE i=?").bind(target).first();
    let now = cur?.id || 0;
    if (!cur || cur.id === id) { // it was the current photo: newest remaining, else the placeholder
      now = (await D.prepare("SELECT MAX(id) m FROM avatars WHERE i=?").bind(target).first()).m || -1;
      await D.prepare("INSERT OR REPLACE INTO avatar_cur(i,id) VALUES(?,?)").bind(target, now).run();
    }
    return json({ ok: true, cur: now });
  }
  if (!isForm) { // pick one of their earlier photos as the current one
    const id = +body.id;
    const row = body.action === "set" ? await D.prepare("SELECT by FROM avatars WHERE id=? AND i=?").bind(id, target).first() : null;
    if (!row) return json({ error: "id" }, 400);
    if (target === me && row.by === me) return json({ error: "Pick a photo your friends uploaded" }, 403);
    await D.prepare("INSERT OR REPLACE INTO avatar_cur(i,id) VALUES(?,?)").bind(target, id).run();
    return json({ ok: true, cur: id });
  }
  const full = form.get("full"), thumb = form.get("thumb");
  if (!full || !thumb || typeof full === "string" || typeof thumb === "string") return json({ error: "files" }, 400);
  if (full.size > MAX_FULL || thumb.size > MAX_THUMB) return json({ error: "size" }, 413);
  const f = new Uint8Array(await full.arrayBuffer()), t = new Uint8Array(await thumb.arrayBuffer());
  if (!isJpeg(f) || !isJpeg(t)) return json({ error: "type" }, 415);
  const n = (await D.prepare("SELECT COUNT(*) c FROM avatars WHERE i=?").bind(target).first()).c;
  if (n >= MAX_HISTORY) return json({ error: "history full" }, 429);
  const r = await D.prepare("INSERT INTO avatars(i,full,thumb,ts,by) VALUES(?,?,?,?,?)").bind(target, bytes(f), bytes(t), Date.now(), me).run();
  const id = r.meta.last_row_id;
  await D.prepare("INSERT OR REPLACE INTO avatar_cur(i,id) VALUES(?,?)").bind(target, id).run();
  return json({ ok: true, cur: id, by: NAMES[me] });
}
