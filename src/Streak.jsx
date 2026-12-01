import { calendarStats, fmtDate } from "./calendar.js";

// Workout streak (consecutive calendar days with a finished day), the at-risk warning, and the estimated finish date.
export default function Streak({ days, logs, mine, name, next }) {
  const s = calendarStats(days, logs || {}), e = s.estimate;
  return (
    <section className="streak">
      <div className="srow">
        <div><b>{s.streak} 🔥</b><span>current streak</span></div>
        <div><b>{s.best}</b><span>best streak</span></div>
        <div><b>{s.skipped}</b><span>days skipped</span></div>
      </div>
      {s.atRisk && <p className="risk">⚠️ {mine ? `Streak at risk: finish Day ${next} today to keep your ${s.streak}-day streak.` : `${name}'s ${s.streak}-day streak is at risk: no day finished yet today.`}</p>}
      <p className="eta">
        {e.kind === "done" ? <>🏁 All 100 days finished.</>
          : e.kind === "ok" ? <>Estimated finish: <b>{fmtDate(e.finish)}</b> · Target: {fmtDate(e.target)}
              {e.late > 0 ? ` (${e.late} day${e.late > 1 ? "s" : ""} later)` : e.late < 0 ? ` (${-e.late} day${e.late < -1 ? "s" : ""} early)` : " (on target)"}
              <small>Resting about {e.restPer10.toFixed(1)} day{e.restPer10.toFixed(1) === "1.0" ? "" : "s"} per 10, {e.whole ? `over all ${e.windowDays} days so far` : `over the last ${e.windowDays} days`}.</small></>
          : e.kind === "stalled" ? <>No finished days in the last {Math.min(30, s.L)} days, so no estimate yet. Target: {fmtDate(e.target)}.</>
          : <>Estimate appears after a week of history. Target: {fmtDate(e.target)}.</>}
      </p>
    </section>
  );
}
