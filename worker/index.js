// theboyz-push: a Cron Trigger every 15 minutes sends the daily "Day N is still open" nudge. Pages Functions can't run
// on a schedule, so this tiny Worker shares the same D1 database and the same sending code.
import { db } from "../functions/lib/db.js";
import { runNudges } from "../functions/lib/pushdb.js";

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(db(env).then((D) => runNudges(env, D, event.scheduledTime)));
  },
  async fetch() { return new Response("theboyz-push: scheduled only", { status: 404 }); },
};
