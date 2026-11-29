-- Web Push (2026-11-29). Additive and safe to run twice; functions/lib/db.js creates the same tables on first request.
CREATE TABLE IF NOT EXISTS push(endpoint TEXT PRIMARY KEY, i INTEGER NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created INTEGER, last_ok INTEGER);
CREATE TABLE IF NOT EXISTS push_prefs(i INTEGER PRIMARY KEY, finish INTEGER NOT NULL DEFAULT 1, nudge INTEGER NOT NULL DEFAULT 1, time TEXT NOT NULL DEFAULT '20:00', tz TEXT NOT NULL DEFAULT 'America/Chicago');
CREATE TABLE IF NOT EXISTS nudged(i INTEGER NOT NULL, date TEXT NOT NULL, PRIMARY KEY(i,date));
