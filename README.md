# theboyz

React + Cloudflare Pages Function + KV. Every push to main auto-deploys.

## Notifications (Web Push)

Home screen "Notifications" card: tap to turn on per device, switches for "a friend finishes a day" and a daily nudge (time per
person, default 8:00 PM America/Chicago), and a test button. `functions/push.js` (API), `functions/lib/push.js` (hand-rolled
WebCrypto Web Push + VAPID), `functions/lib/pushdb.js` (tables, the two notifications), `worker/` (scheduled Worker `theboyz-push`,
cron every 15 minutes), `migrations/0001_push.sql`. The VAPID private key is a secret (`VAPID_PRIVATE`), never in the repo;
`.dev.vars.example` lists the names. `npm test` runs the tests.
