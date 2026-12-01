import { useEffect, useRef, useState } from "react";
import { decode } from "./img.js";

// Crop a photo for a profile picture, with canvas only. Drag to move, pinch (or the slider, or the wheel) to zoom, inside a square frame
// with a round guide; or "Fit whole photo" to keep everything (the round icon then shows the whole photo small, the big view shows it
// uncropped). Gives back { full, thumb } JPEG blobs: thumb 512 square, full at most 800 px on the long side.
const MAXZ = 4;
export default function Cropper({ file, onCancel, onDone }) {
  const [bmp, setBmp] = useState(null), [err, setErr] = useState("");
  const [fit, setFit] = useState(false), [zoom, setZoom] = useState(1), [pos, setPos] = useState({ x: 0, y: 0 }), [busy, setBusy] = useState(false);
  const cv = useRef(null), ptrs = useRef(new Map()), last = useRef(null);
  const F = Math.min(window.innerWidth - 48, 320);
  useEffect(() => { decode(file).then(setBmp).catch(() => setErr("Couldn't read that photo, try another")); }, [file]);
  const w = bmp?.width || bmp?.naturalWidth || 1, h = bmp?.height || bmp?.naturalHeight || 1;
  const base = Math.max(F / w, F / h);
  const clamp = (p, z) => { const mx = Math.max(0, (w * base * z - F) / 2), my = Math.max(0, (h * base * z - F) / 2); return { x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) }; };

  // Draw the square (size px): cropped view, or the whole photo letterboxed.
  const draw = (ctx, size) => {
    const k = size / F;
    ctx.fillStyle = "#0f1226"; ctx.fillRect(0, 0, size, size);
    if (fit) { const s = Math.min(size / w, size / h); ctx.drawImage(bmp, (size - w * s) / 2, (size - h * s) / 2, w * s, h * s); return; }
    const s = base * zoom * k;
    ctx.drawImage(bmp, size / 2 + pos.x * k - (w * s) / 2, size / 2 + pos.y * k - (h * s) / 2, w * s, h * s);
  };
  useEffect(() => { if (bmp && cv.current) draw(cv.current.getContext("2d"), cv.current.width); });

  const move = (e) => {
    if (!ptrs.current.has(e.pointerId) || fit) return;
    const prev = ptrs.current.get(e.pointerId); ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) { // pinch
      const [a, b] = [...ptrs.current.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (last.current) { const z = Math.min(MAXZ, Math.max(1, zoom * (d / last.current))); setZoom(z); setPos((p) => clamp(p, z)); }
      last.current = d;
    } else { setPos((p) => clamp({ x: p.x + e.clientX - prev.x, y: p.y + e.clientY - prev.y }, zoom)); }
  };
  const down = (e) => { cv.current.setPointerCapture?.(e.pointerId); ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); last.current = null; };
  const up = (e) => { ptrs.current.delete(e.pointerId); last.current = null; };
  const setZ = (z) => { z = Math.min(MAXZ, Math.max(1, z)); setZoom(z); setPos((p) => clamp(p, z)); };

  const jpeg = async (canvas, max) => { let q = 0.88, b; do { b = await new Promise((r) => canvas.toBlob(r, "image/jpeg", q)); q -= 0.1; } while (b && b.size > max && q > 0.3); return b; };
  const save = async () => {
    setBusy(true);
    try {
      const mk = (size) => { const c = document.createElement("canvas"); c.width = c.height = size; draw(c.getContext("2d"), size); return c; };
      const thumb = await jpeg(mk(512), 140000);
      let full;
      if (fit) { // the whole photo, not squared
        const s = Math.min(1, 800 / Math.max(w, h)), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
        full = await jpeg(c, 440000);
      } else full = await jpeg(mk(800), 440000);
      if (!thumb || !full) throw new Error("x");
      onDone({ full, thumb });
    } catch { setErr("Couldn't save that photo, try another"); setBusy(false); }
  };

  return (
    <div className="crscrim" role="dialog" aria-modal="true" aria-label="Adjust photo">
      <div className="crbox">
        <h2>Adjust photo</h2>
        {err ? <p className="hint">{err}</p> : !bmp ? <p className="hint">Loading…</p> : (<>
          <div className={"crframe" + (fit ? " fit" : "")} style={{ width: F, height: F }}>
            <canvas ref={cv} width={F * 2} height={F * 2} style={{ width: F, height: F }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
              onWheel={(e) => setZ(zoom - e.deltaY / 400)} />
            <i className="crguide" />
          </div>
          <label className="crzoom">Zoom <input type="range" min="1" max={MAXZ} step="0.01" value={zoom} disabled={fit} onChange={(e) => setZ(+e.target.value)} aria-label="Zoom" /></label>
          <label className="sw"><input type="checkbox" checked={fit} onChange={(e) => { setFit(e.target.checked); setZoom(1); setPos({ x: 0, y: 0 }); }} /><span>Fit whole photo <small>(no cropping)</small></span></label>
        </>)}
        <div className="nrow">
          <button className="back" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="send" onClick={save} disabled={!bmp || busy || !!err}>{busy ? "Saving…" : "Use this photo"}</button>
        </div>
      </div>
    </div>
  );
}
