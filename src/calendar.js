// Calendar side of the challenge: streaks, skipped days and the estimated finish. Pure functions, no I/O.
//
// Day numbers (1..100) are the exercises; calendar days are real dates. Everyone started together, so there is ONE shared
// start date (START = Day 1) and ONE target date (calendar day 100); calendar day c is START + (c - 1) days and the plan expects
// Day n to be finished on calendar day n. START is Tommy's Day 1 as derived from his record on 2026-12-01 (his first timed
// check-in, Day 30, was on Nov 18, and Days 1-29 before it had no times, so Day 1 = Oct 20). The other three records agree
// within a day or two (Jack matches, Hayden is one day behind, Rob two ahead on Nov 18).
export const START = "2026-10-20";
export const DAY = 86400000;
export const TARGET_DAYS = 100;
export const EST_MIN_HISTORY = 7;   // calendar days of history needed before an estimate is shown
export const EST_WINDOW = 30;       // use only the last 30 calendar days once the history is longer than this
const utc = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));

// Local calendar date of an instant as "YYYY-MM-DD" (phone local time, so "today" is the person's today).
export const dkey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const calIdx = (key, start = START) => Math.round((utc(key) - utc(start)) / DAY) + 1;
export const fmtDate = (c, start = START) => new Date(utc(start) + (c - 1) * DAY + 12 * 3600e3).toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" });
export const plan = (n) => (n * (n + 1)) / 2;

// Calendar day on which each finished day counts. A day with a check-in time counts on that date; a day without one
// (seeded) is assumed done on plan, i.e. on calendar day = its day number.
export function calOf(days, logs, start) {
  const out = [];
  days.forEach((on, j) => {
    if (!on) return;
    const at = logs?.[j + 1]?.at;
    out.push({ day: j + 1, c: at ? Math.max(1, calIdx(dkey(at), start)) : j + 1 });
  });
  return out;
}

// Everything the person page, the home card and the graph need.
export function calendarStats(days, logs, now = Date.now()) {
  const start = START;
  const done = calOf(days, logs, start);
  const date = (c) => fmtDate(c, start);
  const C = Math.max(1, calIdx(dkey(now), start)); // today's calendar day
  const set = new Set(done.map((x) => x.c));
  const doneToday = set.has(C);
  const L = doneToday ? C : C - 1;          // last calendar day that is over (or finished today)
  // streak: consecutive calendar days with a check-off
  let best = 0, run = 0, prev = -9;
  for (const c of [...set].sort((a, b) => a - b)) { run = c === prev + 1 ? run + 1 : 1; best = Math.max(best, run); prev = c; }
  let streak = 0;
  for (let c = L; c >= 1 && set.has(c); c--) streak++;
  const count = days.filter(Boolean).length;
  const next = days.indexOf(false) + 1; // first unfinished day, 0 when all 100 are done
  const atRisk = streak > 0 && !doneToday && count < TARGET_DAYS;
  // Card tint on the home page: "done" (finished today, or all 100 done), "risk" (not today, but yesterday), "missed" (neither),
  // "none" (Day 1 of the challenge: no yesterday exists yet, so nothing to flag).
  const status = doneToday || count >= TARGET_DAYS ? "done" : C <= 1 ? "none" : set.has(C - 1) ? "risk" : "missed";
  const cum = (c) => done.reduce((t, x) => (x.c <= c ? t + x.day : t), 0); // reps of one exercise finished by the end of calendar day c
  const skipped = Math.max(0, L - count); // calendar days passed minus days finished = days behind the shared plan (catching up makes them up)
  // line of "you by calendar day" up to the last finished calendar day
  const upto = Math.min(L, 400);
  const line = [[0, 0]];
  for (let c = 1; c <= upto; c++) line.push([c, cum(c)]);
  const tot = cum(L);
  return { start, date, set, C, L, doneToday, status, streak, best, atRisk, count, next, skipped, line, tot, behind: plan(Math.min(L, 100)) - tot, estimate: estimate({ done, L, count }) };
}

// Estimated finish from the person's own rest rate: skipped days / calendar days over the whole history, or only the last 30
// calendar days when the history is longer. Each future calendar day finishes a day with probability 1 - rest, so the days
// left need left / (1 - rest) calendar days. Returns { kind: "done" | "early" | "stalled" | "ok", ... }.
export function estimate({ done, L, count }) {
  const target = TARGET_DAYS; // original target: calendar day 100
  if (count >= TARGET_DAYS) return { kind: "done", target };
  const from = L > EST_WINDOW ? L - EST_WINDOW + 1 : 1;
  const span = L - from + 1;
  if (span < EST_MIN_HISTORY || count < 3) return { kind: "early", target };
  const did = done.filter((x) => x.c >= from && x.c <= L).length; // days finished in the window (a catch-up day counts)
  const rest = Math.max(0, (span - did) / span);    // share of calendar days with no finished day
  if (did === 0) return { kind: "stalled", target, restPer10: 10 };
  const left = TARGET_DAYS - count;
  const need = Math.ceil(left / (1 - rest) - 1e-9);        // calendar days still needed, counting from the day after L
  const finish = L + need;
  return { kind: "ok", target, finish, rest, restPer10: rest * 10, windowDays: span, whole: from === 1, late: finish - target };
}

// Future line for the graph: from (L, tot) onward, finishing the next unfinished day numbers at the steady rate.
export function projection(days, st) {
  const e = st.estimate;
  if (e.kind !== "ok") return [];
  const todo = []; days.forEach((on, j) => { if (!on) todo.push(j + 1); });
  const pts = []; let acc = 0, tot = st.tot, k = 0;
  for (let c = st.L + 1; c <= e.finish && k < todo.length; c++) {
    acc += 1 - e.rest;
    while (acc >= 1 - 1e-9 && k < todo.length) { acc -= 1; tot += todo[k++]; }
    pts.push([c, tot]);
  }
  if (pts.length && k < todo.length) { while (k < todo.length) tot += todo[k++]; pts.push([e.finish, tot]); }
  return pts;
}
