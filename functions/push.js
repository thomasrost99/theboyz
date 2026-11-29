// Web Push settings. GET gives the public key; POST (signed in) subscribes, unsubscribes, changes settings, sends a test.
// Endpoints are bearer secrets for a device, so they are only ever accepted here, never returned.
import { json, who } from "./lib/auth.js";
import { db, NAMES } from "./lib/db.js";
import { VAPID_PUBLIC, sendOne } from "./lib/push.js";
import { deviceOf, getPrefs, setPrefs, subscribe, unsubscribe } from "./lib/pushdb.js";

export async function onRequest({ request, env }) {
  if (request.method === "GET") return json({ key: VAPID_PUBLIC });
  if (request.method !== "POST") return json({ error: "method" }, 405);
  const me = await who(request, env);
  if (me < 0) return json({ error: "auth" }, 401);
  const D = await db(env);
  const b = await request.json().catch(() => ({}));
  const here = async () => (b.endpoint ? !!(await deviceOf(D, me, b.endpoint)) : false);
  switch (b.action) {
    case "state": // the settings, and whether this device (by endpoint) is registered for me
      return json({ on: await here(), prefs: await getPrefs(D, me) });
    case "subscribe":
      if (!(await subscribe(D, env, me, b.sub))) return json({ error: "bad subscription" }, 400);
      return json({ on: true, prefs: await getPrefs(D, me) });
    case "unsubscribe":
      await unsubscribe(D, me, b.endpoint);
      return json({ on: false });
    case "prefs":
      return json({ on: await here(), prefs: await setPrefs(D, me, b) });
    case "test": {
      const dev = await deviceOf(D, me, b.endpoint);
      if (!dev) return json({ error: "not subscribed" }, 404);
      const st = await sendOne(env, dev, { t: "Boyz 100", b: `Test for ${NAMES[me]}: notifications work ✅`, tag: "test", url: `/#${me}` });
      if (st === 404 || st === 410) await unsubscribe(D, me, b.endpoint);
      return json({ ok: st >= 200 && st < 300, status: st });
    }
    default:
      return json({ error: "action" }, 400);
  }
}
