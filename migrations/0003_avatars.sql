-- Profile photos (2026-12-01): every photo ever set is kept in `avatars`; `avatar_cur` points at each person's current one.
-- Safe to run twice; the app also creates these on first request, and seeds the existing avatar files on first view.
CREATE TABLE IF NOT EXISTS avatars(id INTEGER PRIMARY KEY AUTOINCREMENT, i INTEGER NOT NULL, full BLOB, thumb BLOB, ts INTEGER, by INTEGER);
CREATE TABLE IF NOT EXISTS avatar_cur(i INTEGER PRIMARY KEY, id INTEGER NOT NULL);
