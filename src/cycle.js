import { useEffect, useRef, useState } from "react";

// Display rotation only: steps through a person's photo history every 10 s with a crossfade. It never changes their real current photo.
// Starts on `start` (the current photo), then goes through the list in order (newest first) and loops. The next image is preloaded
// 1.5 s before the swap and is decoded before it fades in, so nothing flashes; images are immutable-cached, so a loop re-fetches nothing.
// Paused (and the timers dropped) while `paused`, while the tab is hidden, and never runs with prefers-reduced-motion.
export const INTERVAL = 10000;
const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const imgUrl = (id, kind) => `/avatar?id=${id}&t=${kind}`;

// The order the rotation walks: the history (newest first) starting at `start`, wrapping around.
export const order = (list, start) => { const l = list || [], k = l.indexOf(start); return k <= 0 ? l : [...l.slice(k), ...l.slice(0, k)]; };

export function useCycle(list, start, { kind = "thumb", paused = false, offset = 0 } = {}) {
  const key = (list || []).join(",");
  const seq = order(list, start);
  const [st, setSt] = useState({ ids: [seq[0] ?? null, null], top: 0 }); // two stacked layers; `top` is the visible one
  const [hidden, setHidden] = useState(typeof document !== "undefined" && document.hidden);
  const pos = useRef(0), first = useRef(true);
  useEffect(() => { const f = () => setHidden(document.hidden); document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
  useEffect(() => { pos.current = 0; first.current = true; setSt({ ids: [seq[0] ?? null, null], top: 0 }); }, [key, start]); // list or current photo changed
  const live = seq.length > 1 && !paused && !hidden && !reduced();
  useEffect(() => {
    if (!live) return;
    let off = false, tries = 0;
    const delay = INTERVAL + (first.current ? offset : 0);
    const next = () => (pos.current + 1 + tries) % seq.length;
    const pre = setTimeout(() => { const i = new Image(); i.src = imgUrl(seq[next()], kind); }, Math.max(0, delay - 1500));
    const go = setTimeout(async function swap() {
      if (off) return;
      const nid = seq[next()], im = new Image();
      im.src = imgUrl(nid, kind);
      try { await im.decode(); } catch { if (++tries < seq.length) return swap(); return; } // a deleted photo: skip it
      if (off) return;
      first.current = false; pos.current = (pos.current + 1 + tries) % seq.length;
      setSt((s) => { const ids = [...s.ids]; ids[1 - s.top] = nid; return { ids, top: 1 - s.top }; });
    }, delay);
    return () => { off = true; clearTimeout(pre); clearTimeout(go); };
  }, [live, key, st.top, start, offset, kind]);
  return { ...st, shown: st.ids[st.top], live };
}
