-- Opt-in pings for board messages (2026-11-30). A row = that person turned them on; no rows = off for everyone. Safe to run twice.
CREATE TABLE IF NOT EXISTS push_msgs(i INTEGER PRIMARY KEY);
