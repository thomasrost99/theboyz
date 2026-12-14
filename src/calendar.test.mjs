import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { START, calIdx, dkey, calendarStats, projection } from "./calendar.js";

const at = (c, h = 12) => { const [y, m, d] = START.split("-").map(Number); return new Date(y, m - 1, d + c - 1, h).getTime(); }; // noon local on calendar day c
// A person who finished days on the given calendar days (day numbers 1..n in order), all with check-in times.
function person(cals) {
  const days = Array(100).fill(false), logs = {};
  cals.forEach((c, k) => { days[k] = true; logs[k + 1] = { at: at(c) }; });
  return { days, logs };
}
const seq = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test("calendar index and fmt are relative to a start date", () => {
  assert.equal(calIdx("2026-10-20", START), 1);
  assert.equal(calIdx("2026-11-18", START), 30);
  assert.equal(calIdx("2027-01-27", START), 100);
  assert.equal(dkey(at(5)), "2026-10-24");
});

// Tommy's real record on 2026-12-01 (read from the live API): Days 1-29 done without check-in times, Days 30-42 checked on
// Nov 18..Nov 30, one per day; today (Dec 1) not finished yet. He never missed a day.
test("real record: seeded days plus daily check-ins is one unbroken streak, 0 skipped, estimate on target", () => {
  const days = Array(100).fill(false), logs = {};
  for (let d = 1; d <= 42; d++) days[d - 1] = true;
  for (let d = 30; d <= 42; d++) logs[d] = { at: new Date(2026, 10, 18 + (d - 30), 12, 30).getTime() };
  const now = new Date(2026, 11, 1, 7, 58).getTime();
  assert.equal(START, "2026-10-20"); // Day 30 on Nov 18 => Day 1 on Oct 20, shared by everyone
  const s = calendarStats(days, logs, now);
  assert.deepEqual([s.streak, s.best, s.skipped, s.count, s.atRisk, s.doneToday], [42, 42, 0, 42, true, false]);
  assert.equal(s.behind, 0);
  assert.equal(s.estimate.kind, "ok"); assert.equal(s.estimate.finish, 100); assert.equal(s.estimate.late, 0); assert.equal(s.estimate.restPer10, 0);
  assert.equal(s.date(100), "Jan 27"); // Oct 20 + 99 days
  // finishing today extends it to 43
  days[42] = true; logs[43] = { at: new Date(2026, 11, 1, 8).getTime() };
  const t = calendarStats(days, logs, new Date(2026, 11, 1, 9).getTime());
  assert.deepEqual([t.streak, t.skipped, t.atRisk], [43, 0, false]);
});

test("real records of all four (read from the live API on 2026-12-01): one shared start and target, each person against the shared plan", () => {
  const r = JSON.parse(fs.readFileSync(new URL("../test/real-2026-12-01.json", import.meta.url), "utf8"));
  const now = new Date(2026, 11, 1, 8, 0).getTime(); // morning of Dec 1: calendar day 43, nobody has finished today yet except Hayden (07:27)
  const out = r.names.map((n, i) => {
    const days = Array(100).fill(false), logs = {};
    for (const d of r.days[i]) days[d - 1] = true;
    for (const [d, a] of Object.entries(r.at[i])) logs[d] = { at: a };
    const s = calendarStats(days, logs, now);
    return { n, count: s.count, C: s.C, streak: s.streak, skipped: s.skipped, behind: s.behind, kind: s.estimate.kind, finish: s.estimate.finish && s.date(s.estimate.finish), target: s.date(100), start: s.start };
  });

  assert.ok(out.every((o) => o.start === "2026-10-20" && o.target === "Jan 27" && o.C === 43));
  const by = Object.fromEntries(out.map((o) => [o.n, o]));
  assert.deepEqual([by.Tommy.count, by.Tommy.streak, by.Tommy.skipped, by.Tommy.behind, by.Tommy.finish], [42, 42, 0, 0, "Jan 27"]);
  for (const n of ["Hayden", "Rob", "Jack"]) { assert.ok(by[n].skipped > 0 && by[n].behind > 0, n); assert.equal(by[n].kind, "ok"); assert.notEqual(by[n].finish, "Jan 27"); }
  assert.ok(by.Hayden.streak >= 1 && by.Hayden.skipped === 43 - 36); // he finished Dec 1 already, so 43 calendar days minus 36 days finished
  assert.equal(by.Rob.skipped, 42 - 40); assert.equal(by.Jack.skipped, 42 - 38);

});

test("a real gap in dated check-ins is a skipped day; seeded days never are", () => {
  const days = Array(100).fill(false), logs = {};
  for (let d = 1; d <= 36; d++) days[d - 1] = true;
  const dates = [[30, 18], [31, 19], [32, 20], [33, 21], [34, 23], [35, 24], [36, 25]]; // nothing on Nov 22
  for (const [d, n] of dates) logs[d] = { at: new Date(2026, 10, n, 12).getTime() };
  const s = calendarStats(days, logs, new Date(2026, 10, 25, 20).getTime());
  assert.deepEqual([s.skipped, s.streak, s.best], [1, 3, 33]); // 1..33 unbroken, Nov 22 missed, then 3 in a row
  assert.ok(s.behind > 0);
});

test("streak: counts back from today or yesterday, best is the longest run, at risk only when today is still open", () => {
  const p = person([...seq(1, 10), ...seq(13, 20)]); // skipped 11 and 12
  let s = calendarStats(p.days, p.logs, at(20, 20)); // evening of calendar day 20, finished today
  assert.deepEqual([s.streak, s.best, s.atRisk, s.doneToday, s.skipped], [8, 10, false, true, 2]);
  s = calendarStats(p.days, p.logs, at(21, 9)); // morning after: still alive, today open
  assert.deepEqual([s.streak, s.best, s.atRisk, s.doneToday, s.L], [8, 10, true, false, 20]);
  s = calendarStats(p.days, p.logs, at(22, 9)); // a full day with nothing: streak gone, not "at risk" any more
  assert.deepEqual([s.streak, s.best, s.atRisk, s.skipped], [0, 10, false, 3]);
});

test("seeded days without a time count as on-plan calendar days; catching up two days in one date counts once", () => {
  const days = Array(100).fill(false), logs = {};
  for (let d = 1; d <= 28; d++) days[d - 1] = true; // seeded, no at
  days[28] = true; logs[29] = { at: at(29) };
  days[29] = true; logs[30] = { at: at(31) };       // day 30 done on calendar day 31 (30 skipped)
  days[30] = true; logs[31] = { at: at(31, 20) };   // day 31 also on calendar day 31
  const s = calendarStats(days, logs, at(31, 22));
  assert.equal(s.count, 31); assert.equal(s.skipped, 0); // caught up: 31 days done by calendar day 31 assert.equal(s.streak, 1); assert.equal(s.best, 29);
  assert.equal(s.tot, (31 * 32) / 2);
  assert.equal(s.behind, 0); // 31 days of reps by calendar day 31 = on the plan despite the catch-up
});

test("behind the plan: skipped days pull the calendar line under the curve", () => {
  const p = person([...seq(1, 10), ...seq(13, 22)]); // 20 days done by calendar day 22, two skipped
  const s = calendarStats(p.days, p.logs, at(22, 20));
  assert.equal(s.tot, 210); assert.equal(s.skipped, 2);
  assert.equal(s.behind, (22 * 23) / 2 - 210); // plan(22) - 210
  assert.deepEqual(s.line.at(-1), [22, 210]);
});

test("estimate: too little history, then pace-based over the whole history or the last 30 days, then done", () => {
  let p = person(seq(1, 5)), s = calendarStats(p.days, p.logs, at(5, 20));
  assert.equal(s.estimate.kind, "early");
  p = person([1, 2, 3, 5, 6, 7, 9, 10, 11, 13]); // 10 done over 13 calendar days
  s = calendarStats(p.days, p.logs, at(13, 20));
  const e = s.estimate;
  assert.equal(e.kind, "ok"); assert.equal(e.whole, true); assert.equal(e.windowDays, 13);
  assert.ok(Math.abs(e.rest - 3 / 13) < 1e-9);
  assert.equal(e.finish, 13 + Math.ceil(90 / (10 / 13) - 1e-9)); // 90 days left at 10 per 13 calendar days
  assert.ok(e.late > 0);
  // a perfect person finishes exactly on target
  p = person(seq(1, 20)); s = calendarStats(p.days, p.logs, at(20, 20));
  assert.equal(s.estimate.finish, 100); assert.equal(s.estimate.late, 0); assert.equal(s.estimate.restPer10, 0);
  // long history: only the last 30 calendar days count (40 perfect days, then 30 days at 1 in 2)
  const cals = [...seq(1, 40), ...seq(41, 70).filter((c) => c % 2 === 0)];
  p = person(cals); s = calendarStats(p.days, p.logs, at(70, 20));
  assert.equal(s.estimate.whole, false); assert.equal(s.estimate.windowDays, 30); assert.ok(Math.abs(s.estimate.rest - 0.5) < 1e-9);
  // nothing in the window: stalled, no date
  p = person(seq(1, 10)); s = calendarStats(p.days, p.logs, at(60, 9));
  assert.equal(s.estimate.kind, "stalled");
  // finished
  const all = person(seq(1, 100)); s = calendarStats(all.days, all.logs, at(105, 9));
  assert.equal(s.estimate.kind, "done"); assert.equal(s.atRisk, false);
});

test("projection ends at all 100 days on the estimated finish day and never decreases", () => {
  const p = person([1, 2, 3, 5, 6, 7, 9, 10, 11, 13]);
  const s = calendarStats(p.days, p.logs, at(13, 20)), pr = projection(p.days, s);
  assert.deepEqual(pr.at(-1), [s.estimate.finish, 5050]);
  assert.equal(pr[0][0], 14);
  for (let i = 1; i < pr.length; i++) assert.ok(pr[i][1] >= pr[i - 1][1] && pr[i][0] > pr[i - 1][0]);
  assert.deepEqual(projection(person(seq(1, 5)).days, calendarStats(person(seq(1, 5)).days, person(seq(1, 5)).logs, at(5, 20))), []);
});

test("card status: done today, at risk (yesterday only), missed, new user, day one, rollover", () => {
  const now = at(10, 15);
  const st = (cals, t = now) => { const p = person(cals); return calendarStats(p.days, p.logs, t).status; };
  assert.equal(st(seq(1, 10)), "done");
  assert.equal(st(seq(1, 9)), "risk");
  assert.equal(st(seq(1, 8)), "missed");
  assert.equal(st([1, 2, 3, 4, 5, 6, 7, 8, 10]), "done");      // done today but missed yesterday: unchanged
  assert.equal(st([]), "missed");                              // brand-new user, challenge underway
  assert.equal(st([], at(1, 9)), "none");                      // Day 1: no yesterday yet
  assert.equal(st(seq(1, 9), at(10, 0) + 60000), "risk");      // just after midnight
  assert.equal(st(seq(1, 9), at(11, 0) + 60000), "missed");    // rolled over: yesterday is now day 10, which he skipped
  assert.equal(st(seq(1, 10), at(11, 0) + 60000), "risk");
});
