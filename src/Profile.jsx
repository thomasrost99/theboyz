import { useEffect, useRef, useState } from "react";
import Cropper from "./Cropper.jsx";
import { useCycle, imgUrl } from "./cycle.js";
import { STATIC, thumbSrc } from "./Avatar.jsx";

// Profile sheet (like an iOS contact card): the big photo, the name, and a carousel of every photo ever set for that person.
// Rules, also enforced by the server: you can upload a new photo for anybody EXCEPT yourself; you can pick any photo in a
// person's carousel as their current one, and for yourself only photos your friends uploaded (or the original).
export default function Profile({ i, start, names, me, tok, onClose, onChanged, say }) {
  const mine = i === me;
  const [d, setD] = useState(null), [view, setView] = useState(null), [file, setFile] = useState(null), [busy, setBusy] = useState(false);
  const y0 = useRef(null), box = useRef(null), pick = useRef(null);
  const [still, setStill] = useState(false); // once you touch the photo or pick one, the big photo stops rotating and stays where you put it
  const startId = useRef(start).current;
  const load = () => fetch("/avatar?list=" + i).then((r) => r.json()).then((x) => { setD(x); setView((v) => (v && x.items.some((it) => it.id === v) ? v : x.items.some((it) => it.id === startId) ? startId : x.cur)); }).catch(() => {});
  useEffect(() => { load(); }, [i]);
  useEffect(() => { const k = (e) => e.key === "Escape" && !file && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [file]);
  const [sure, setSure] = useState(null); // photo id waiting for the delete confirm tap
  const ids = d ? d.items.map((it) => it.id) : [];
  const cyc = useCycle(ids, ids.includes(startId) ? startId : d?.cur, { kind: "full", paused: still || busy || !!file }); // opens on the photo that was showing, then rotates
  const freeze = () => { if (!still) { setView(cyc.shown || view); setStill(true); } };
  const hdr = { authorization: "Bearer " + tok };
  const done = (m) => { say?.(m); load(); onChanged?.(); };
  const choose = async (it) => {
    freeze(); setStill(true);
    if (busy || it.id === d.cur) return setView(it.id);
    setBusy(true);
    const r = await fetch("/avatar", { method: "POST", headers: hdr, body: JSON.stringify({ action: "set", target: i, id: it.id }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) { setView(it.id); done(`${names[i]}'s photo changed`); } else say?.(r?.status === 403 ? "Pick one your friends uploaded" : "Couldn't change it");
  };
  const del = async (it) => {
    if (sure !== it.id) { setSure(it.id); setTimeout(() => setSure((x) => (x === it.id ? null : x)), 3500); return; }
    setSure(null); setBusy(true);
    const r = await fetch("/avatar", { method: "POST", headers: hdr, body: JSON.stringify({ action: "delete", target: i, id: it.id }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) done("Photo deleted"); else say?.("Couldn't delete it");
  };
  const upload = async ({ full, thumb }) => {
    setFile(null); setBusy(true);
    const f = new FormData(); f.append("target", i); f.append("full", full, "full.jpg"); f.append("thumb", thumb, "thumb.jpg");
    const r = await fetch("/avatar", { method: "POST", headers: hdr, body: f }).catch(() => null);
    setBusy(false);
    if (r?.ok) { const x = await r.json(); setView(x.cur); done(`${names[i]}'s new photo is set`); } else say?.(r?.status === 413 ? "That photo is too big" : "Couldn't upload it");
  };
  const shown = (still ? view : cyc.shown || view) || d?.cur || 0;
  const big = shown > 0 ? `/avatar?id=${shown}&t=full` : shown === -1 ? null : i === 2 ? "/avatars/rob-full.jpg" : STATIC[i];
  const who = (it) => (it.by === -1 ? "Original" : `by ${names[it.by]}`);
  return (
    <div className="esheet-scrim" onClick={onClose}>
      <div ref={box} className="esheet psheet" role="dialog" aria-label={`${names[i]}'s profile photo`} onClick={(e) => e.stopPropagation()}>
        <div className="egrab" onTouchStart={(e) => { y0.current = e.touches[0].clientY; }}
          onTouchMove={(e) => { const dy = e.touches[0].clientY - y0.current; if (dy > 0) box.current.style.transform = `translateY(${dy}px)`; }}
          onTouchEnd={(e) => { if (e.changedTouches[0].clientY - y0.current > 80) onClose(); else box.current.style.transform = ""; }}><i /></div>
        <div className={"pbig" + (cyc.live && !still ? " pcycle" : "")} onPointerDown={freeze}>
          {cyc.live && !still
            ? cyc.ids.map((id, k) => id && <img key={k} className={cyc.top === k ? "on" : ""} src={imgUrl(id, "full")} alt={k === cyc.top ? `${names[i]}'s photo` : ""} />)
            : big ? <img src={big} alt={`${names[i]}'s photo`} /> : <div className="pnone">{names[i][0]}</div>}
        </div>
        <h2 className="pname">{names[i]}{mine && <span className="you">YOU</span>}</h2>
        {mine
          ? <p className="hint">Only your friends can upload a photo for you. You can pick any of theirs below.</p>
          : <><button className="send wide" disabled={busy} onClick={() => pick.current.click()}>{busy ? "Working…" : "Change photo"}</button>
              <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setFile(f); }} /></>}
        {d && d.items.length > 0 && <>
          <h3>Photos</h3>
          <div className="pcar" role="list">
            {d.items.map((it) => (
              <div key={it.id} className="pwrap" role="listitem">
                <button className={"pthumb" + (it.id === d.cur ? " cur" : "") + (it.id === shown ? " sel" : "")} onClick={() => choose(it)}
                  aria-label={`${who(it)}${it.id === d.cur ? ", current" : ", tap to use"}`}>
                  <img src={thumbSrc(i, it.id)} alt="" loading="lazy" /><span>{it.id === d.cur ? "Current" : who(it)}</span>
                </button>
                {me === 0 && <button className={"pdel" + (sure === it.id ? " sure" : "")} disabled={busy} onClick={() => del(it)} aria-label={sure === it.id ? "Tap again to delete this photo for good" : "Delete this photo"}>{sure === it.id ? "Sure?" : "Delete"}</button>}
              </div>
            ))}
          </div>
          <p className="hint left">{mine ? "Tap one to make it your photo." : `Tap one to make it ${names[i]}'s photo.`}</p>
        </>}
      </div>
      {file && <div onClick={(e) => e.stopPropagation()}><Cropper file={file} onCancel={() => setFile(null)} onDone={upload} /></div>}
    </div>
  );
}
