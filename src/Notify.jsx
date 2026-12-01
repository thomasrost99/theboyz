import { useEffect, useRef, useState } from "react";
import { support, keyBytes, post, currentSub, times } from "./push.js";

// Home-screen "Notifications" card: tap to turn on for this device, per-type switches, a daily-nudge time, and a test button.
export default function Notify({ me, token, lost }) {
  const kind = support();
  const [perm, setPerm] = useState(() => (typeof Notification !== "undefined" ? Notification.permission : "default"));
  const [on, setOn] = useState(false);
  const [prefs, setPrefs] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const key = useRef(null), reg = useRef(null); // fetched ahead: iOS wants requestPermission to be the first thing a tap does
  useEffect(() => {
    if (kind !== "ready") return;
    let live = true;
    (async () => {
      key.current = (await (await fetch("/push")).json()).key;
      reg.current = await navigator.serviceWorker.ready;
      const s = await reg.current.pushManager.getSubscription();
      const r = await post(token, { action: "state", endpoint: s?.endpoint });
      if (r.status === 401) return lost();
      const d = await r.json();
      if (live) { setOn(!!(s && d.on)); setPrefs(d.prefs); }
    })().catch(() => {});
    return () => { live = false; };
  }, [kind, token, me]);
  const wrap = (body) => (<>
    <button className="statsbtn bellbtn" onClick={() => setOpen(true)}>🔔 Alerts{on ? " ✓" : ""}</button>
    {open && (
      <div className="scrim" onClick={() => setOpen(false)}>
        <div className="sheet notif" onClick={(e) => e.stopPropagation()}>
          <div className="grab" />
          <h2>🔔 Notifications</h2>
          {body}
          <button className="back wide" onClick={() => setOpen(false)}>Close</button>
        </div>
      </div>
    )}
  </>);
  if (kind === "unsupported") return wrap(<p className="hint left">This browser can't do notifications.</p>);
  if (kind === "ios-install") return wrap(
    <p className="hint left"><b>Add to Home Screen first.</b> In Safari tap the Share button, then "Add to Home Screen", then open Boyz 100 from your Home Screen and turn notifications on here.</p>
  );
  const call = async (body) => { const r = await post(token, { ...body, endpoint: (await currentSub())?.endpoint }); if (r.status === 401) { lost(); return null; } return r.json(); };
  const enable = async () => {
    if (busy) return;
    setBusy(true); setMsg("");
    try {
      const p = await Notification.requestPermission(); // first await in the tap
      setPerm(p);
      if (p !== "granted") return setMsg(p === "denied" ? "Blocked. Turn them on for Boyz 100 in your phone's Settings." : "Not turned on.");
      const r = reg.current || (await navigator.serviceWorker.ready);
      const sub = (await r.pushManager.getSubscription()) || (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.current || (await (await fetch("/push")).json()).key) }));
      const d = await (await post(token, { action: "subscribe", sub: sub.toJSON() })).json();
      if (!d.on) return setMsg("Couldn't turn them on. Try again.");
      setOn(true); setPrefs(d.prefs); setMsg("On. Tap \"Send test notification\" to check it.");
    } catch { setMsg("Couldn't turn them on. Try again."); } finally { setBusy(false); }
  };
  const off = async () => {
    const s = await currentSub();
    await call({ action: "unsubscribe" });
    await s?.unsubscribe().catch(() => {});
    setOn(false); setMsg("Off on this phone.");
  };
  const change = async (p) => { setPrefs((x) => ({ ...x, ...p })); const d = await call({ action: "prefs", ...p }); if (d?.prefs) setPrefs(d.prefs); };
  const test = async () => {
    setMsg("Sending…");
    const d = await call({ action: "test" });
    setMsg(d?.ok ? "Sent. It should show up in a moment." : "Couldn't send. Turn notifications off and on again.");
  };
  return wrap(<>
      {!on ? (<>
        <p className="hint left">Get a ping when a friend finishes a day, and a nudge in the evening if you haven't.{perm === "denied" ? " They're blocked for this app: turn them on in your phone's Settings." : ""}</p>
        <button className="send wide" disabled={busy || perm === "denied"} onClick={enable}>{busy ? "Turning on…" : "Turn on notifications"}</button>
      </>) : prefs && (<>
        <label className="sw"><input type="checkbox" checked={prefs.finish} onChange={(e) => change({ finish: e.target.checked })} /><span>A friend finishes a day</span></label>
        <label className="sw"><input type="checkbox" checked={!!prefs.msg} onChange={(e) => change({ msg: e.target.checked })} /><span>Someone posts on the board <small>(off unless you turn it on)</small></span></label>
        <label className="sw"><input type="checkbox" checked={prefs.nudge} onChange={(e) => change({ nudge: e.target.checked })} /><span>Nudge if I haven't finished</span></label>
        {prefs.nudge && <label className="sw time"><span>Nudge me at</span>
          <select value={prefs.time} onChange={(e) => change({ time: e.target.value })}>
            {!times.some((t) => t[0] === prefs.time) && <option value={prefs.time}>{prefs.time}</option>}
            {times.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>}
        <p className="hint left">Times are {prefs.tz === "America/Chicago" ? "Central" : prefs.tz}.</p>
        <div className="nrow"><button className="back" onClick={test}>Send test notification</button><button className="back" onClick={off}>Turn off here</button></div>
      </>)}
      {msg && <p className="hint left">{msg}</p>}
  </>);
}
