// Pure time logic for the daily nudge (no I/O, so it is easy to test with real instants).
export const DEFAULT_TZ = "America/Chicago";
export const DEFAULT_TIME = "20:00";
export const NUDGE_WINDOW_MIN = 180; // a missed tick can still send, but never more than 3 hours after the chosen time

export const validTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s));
export const validTz = (tz) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return typeof tz === "string" && tz.length < 60; } catch { return false; } };

// Local wall clock for an instant (ms) in a zone: { date: "2026-11-29", min: minutes since local midnight }.
export function localParts(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: parseInt(p.hour, 10) * 60 + parseInt(p.minute, 10) };
}
export const toMin = (hhmm) => parseInt(hhmm.slice(0, 2), 10) * 60 + parseInt(hhmm.slice(3), 10);
export const fmt12 = (hhmm) => { const h = parseInt(hhmm.slice(0, 2), 10); return `${h % 12 || 12}:${hhmm.slice(3)} ${h < 12 ? "AM" : "PM"}`; };

// Should this person get today's nudge now?
//  prefs: {nudge, time, tz}; now: ms; doneAts: check-in times (ms) of their days; alreadyDates: local dates already nudged;
//  daysDone: how many of the 100 they have finished.
export function nudgeDue({ prefs, now, doneAts, alreadyDates = [], daysDone = 0 }) {
  if (!prefs.nudge || daysDone >= 100) return false;
  const tz = prefs.tz, here = localParts(now, tz);
  if (alreadyDates.includes(here.date)) return false;
  const at = toMin(prefs.time);
  if (here.min < at || here.min > at + NUDGE_WINDOW_MIN) return false;
  return !doneAts.some((t) => t && localParts(t, tz).date === here.date); // finished a day today: no nudge
}

// "3 hours left" / "45 minutes left" until local midnight.
export function leftText(now, tz) {
  const m = 1440 - localParts(now, tz).min;
  return m >= 90 ? `${Math.round(m / 60)} hours left` : `${m} minutes left`;
}
