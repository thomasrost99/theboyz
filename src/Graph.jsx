// "Where are we on the plan" chart for one person. Plan: day n = n reps of each exercise, so the total after day n
// is n(n+1)/2 (5,050 at day 100). Actual: the reps of the days this person has checked, counted up by day number.
// The pink dot is the furthest day they have checked, at their real total through it.
// Calendar layer (2026-12-01): the cyan plan and the gold line are unchanged. Added: a coloured strip under the axis with one bar
// per calendar day (green = a day was finished, red = skipped), an orange line "you by calendar day" that sits under the plan
// curve by the skipped days, and a dashed orange projection to the estimated finish (the axis grows past 100 when it is later).
import { calendarStats, projection, fmtDate, plan } from "./calendar.js";
const W = 360, H = 308, L = 54, R = 14, T = 16, B = 66;
const MAXY = 5200;
const fmt = (n) => n.toLocaleString();

export default function Graph({ days, logs }) {
  const st = calendarStats(days, logs || {});
  const proj = projection(days, st), est = st.estimate;
  const MAXX = est.kind === "ok" && est.finish > 100 ? Math.min(400, Math.ceil(est.finish / 20) * 20) : 100;
  const x = (d) => L + (d / MAXX) * (W - L - R);
  const y = (v) => H - B - (v / MAXY) * (H - B - T);
  const calPts = st.line.filter(([c]) => c <= MAXX).map(([c, v]) => `${x(c).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const projPts = [[st.L, st.tot], ...proj].filter(([c]) => c <= MAXX).map(([c, v]) => `${x(c).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const bw = (W - L - R) / MAXX;
  const high = days.lastIndexOf(true) + 1; // furthest checked day, 0 if none
  const pts = [[0, 0]];
  let tot = 0;
  for (let d = 1; d <= high; d++) { if (days[d - 1]) tot += d; pts.push([d, tot]); }
  const curve = Array.from({ length: 101 }, (_, d) => `${x(d).toFixed(1)},${y(plan(d)).toFixed(1)}`).join(" ");
  const mine = pts.map(([d, v]) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const behind = plan(high) - tot;
  const missed = high - days.filter(Boolean).length;

  const dx = x(high), dy = y(tot);
  const lx = Math.min(Math.max(dx + (high > 60 ? -52 : 24), L + 52), W - R - 52); // label centre
  const ly = Math.max(dy - 62, T + 12);
  // arrow runs from just under the label to just short of the dot
  const ax = lx + (dx - lx) * 0.12, ay = ly + 12;
  const ang = Math.atan2(dy - ay, dx - ax);
  const ex = dx - Math.cos(ang) * 11, ey = dy - Math.sin(ang) * 11;

  return (
    <section className="graph">
      <h3>The plan vs. {high ? "you" : "the start"}</h3>
      <svg viewBox={`0 0 ${W} ${H}`} className="gsvg" role="img"
        aria-label={`Plan total at day 100 is 5,050. Furthest day done: ${high}, total ${tot} of each exercise.`}>
        <defs>
          <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 1 L9 5 L0 9" fill="none" stroke="#ff2d6f" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        {[0, 1000, 2000, 3000, 4000, 5000].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className="gline" />
            <text x={L - 6} y={y(g) + 3.5} textAnchor="end">{g}</text>
          </g>
        ))}
        {Array.from({ length: MAXX / 20 + 1 }, (_, k) => k * 20).map((g) => (
          <g key={g}>
            <line x1={x(g)} x2={x(g)} y1={T} y2={H - B} className="gline" />
            <text x={x(g)} y={H - B + 16} textAnchor="middle">{g}</text>
          </g>
        ))}
        <line x1={L} x2={L} y1={T} y2={H - B} className="gaxis" />
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} className="gaxis" />
        <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" className="glab">Day</text>
        <text transform={`translate(11 ${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle" className="glab">Total Sum</text>

        {/* one bar per calendar day so far: green = something finished that day, red = skipped, hollow = today still open */}
        {Array.from({ length: Math.min(st.L, MAXX) }, (_, k) => k + 1).map((c) => (
          <rect key={c} x={x(c - 1) + 0.3} y={H - B + 24} width={Math.max(0.8, bw - 0.6)} height="10" rx="0.8" fill={st.set.has(c) ? "#3ddc97" : "#ff5c7a"} opacity={st.set.has(c) ? 0.85 : 1} />
        ))}
        {!st.doneToday && st.C <= MAXX && <rect x={x(st.C - 1) + 0.3} y={H - B + 24.5} width={Math.max(0.8, bw - 0.6)} height="9" rx="0.8" fill="none" stroke="#ffffff66" strokeWidth="0.8" />}
        <text x={L - 6} y={H - B + 33} textAnchor="end" className="blab">days</text>
        <line x1={x(100)} x2={x(100)} y1={T} y2={H - B} stroke="#ffffff40" strokeDasharray="3 3" />
        <text x={x(100) - 4} y={T + 9} textAnchor="end" className="tgt">Target {fmtDate(100)}</text>
        <polyline points={curve} fill="none" stroke="#00c8f0" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {high > 0 && <polyline points={mine} fill="none" stroke="#ffd34d" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" strokeDasharray="1 0" />}

        {st.count > 0 && <>
          {st.behind > 0 && <line x1={x(st.L)} x2={x(st.L)} y1={y(plan(Math.min(st.L, 100)))} y2={y(st.tot)} stroke="#ff8a3d" strokeWidth="1.6" strokeDasharray="3 2" />}
          {proj.length > 0 && <polyline points={projPts} fill="none" stroke="#ff8a3d" strokeWidth="2" strokeDasharray="5 4" strokeLinecap="round" strokeLinejoin="round" />}
          <polyline points={calPts} fill="none" stroke="#ff8a3d" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(st.L)} cy={y(st.tot)} r="4.5" fill="#ff8a3d" stroke="#fff" strokeWidth="1.5" />
          {st.behind > 0 && <text x={x(st.L) + 7} y={(y(st.tot) + y(plan(Math.min(st.L, 100)))) / 2 + 3} className="behind">{fmt(st.behind)} behind</text>}
          {est.kind === "ok" && est.finish <= MAXX && <>
            <circle cx={x(est.finish)} cy={y(5050)} r="4.5" fill="none" stroke="#ff8a3d" strokeWidth="2" />
            <text x={Math.min(x(est.finish) + 6, W - R)} y={y(5050) + 15} textAnchor={x(est.finish) > W - 70 ? "end" : "start"} className="est">Est. {fmtDate(est.finish)}</text>
          </>}
        </>}
        <line x1={ax} y1={ay} x2={ex} y2={ey} stroke="#ff2d6f" strokeWidth="2" strokeLinecap="round" markerEnd="url(#arr)" />
        <text x={lx} y={ly - 10} textAnchor="middle" className="here">We are here</text>
        <text x={lx} y={ly + 3} textAnchor="middle" className="heresub">{high ? `Day ${high} · ${fmt(tot)} each` : "Not started yet"}</text>
        <circle cx={dx} cy={dy} r="6.5" fill="#ff2d6f" stroke="#fff" strokeWidth="2" />
      </svg>
      <div className="glegend">
        <span><i style={{ background: "#00c8f0" }} />Plan (day n = n reps)</span>
        <span><i style={{ background: "#ffd34d" }} />Actual</span>
        <span><i style={{ background: "#ff8a3d" }} />You by calendar day</span>
        <span><i style={{ background: "repeating-linear-gradient(90deg,#ff8a3d 0 5px,transparent 5px 8px)" }} />Projected</span>
        <span><i style={{ background: "#3ddc97" }} />Day done</span>
        <span><i style={{ background: "#ff5c7a" }} />Skipped</span>
      </div>
      <p className="note">
        {high === 0 ? "Check off day 1 and the dots appear."
          : st.skipped === 0 ? `No skipped days: you are on the plan (${fmt(st.tot)} of each exercise).`
          : `${st.skipped} calendar day${st.skipped > 1 ? "s" : ""} skipped so far, so by the calendar you are ${fmt(Math.max(0, st.behind))} reps of each exercise under the plan curve (the orange line sits right of the gold one by the skipped days).`}
        {" "}Totals are per exercise; the plan ends at 5,050 each.
      </p>
    </section>
  );
}
