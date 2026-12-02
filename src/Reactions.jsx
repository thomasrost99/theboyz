import { useEffect, useRef } from "react";

// Board reactions, iMessage-tapback style: tap or long-press a message to get a small floating bar; the reactions already on a
// message are small chips under it (mine highlighted, tap to add or remove yours). The server still accepts the two retired emoji
// (😢 🙏) so older reactions keep showing as chips and can be removed; they just are not in the bar any more.
export const SET = [["⬆️", "Upvote"], ["❤️", "Love"], ["👍", "Like"], ["😂", "Haha"], ["🔥", "Fire"], ["💪", "Strong"]];
const NAME = { "😢": "Sad", "🙏": "Thanks" };

export function Chips({ m, names, me, react }) {
  const chips = Object.entries(m.re || {}).filter(([, who]) => who.length);
  if (!chips.length) return null;
  return (
    <div className="rchips" role="group" aria-label="Reactions">
      {chips.map(([e, who]) => {
        const mine = who.includes(me), label = (SET.find((s) => s[0] === e)?.[1] || NAME[e] || e);
        return (
          <button key={e} className={"rchip" + (mine ? " mine" : "")} aria-pressed={mine}
            aria-label={`${label}, ${who.length}${mine ? ", yours. Tap to remove" : ". Tap to add yours"}`}
            title={who.map((i) => names[i]).join(", ")} onClick={() => react(m.id, e)}>
            <i>{e}</i>{who.length > 1 && <span>{who.length}</span>}
          </button>
        );
      })}
    </div>
  );
}

// "+" opens this bottom sheet: one scrollable grid of popular emoji (all Unicode 12 or older, so no phone shows a missing-glyph box),
// plus the last few you used (kept on this phone). Plain emoji characters, so each phone draws its own. Tap outside or swipe down to close.
const MORE = "⬆️😀😁😂🤣😅😊😍🥰😘😎🤩🤔😏😴😭😢😡🤯😱🥳🙄😬🤗🥺🤮😈💀🤡💩 👍👎👏🙌🙏💪👊✌️🤞🤝👀 ❤️🧡💛💚💙💜🖤💔💯 🔥⚡✨🎉🎊🏆🥇💥🚀👑💸🎯🏋️ 🍺🍻🍕🍔🍟🌮🍗🥩🍩☕".replace(/ /g, "");
const seg = new Intl.Segmenter();
export const MORE_LIST = [...seg.segment(MORE)].map((x) => x.segment);
const RK = "recentEmoji";
export const recent = () => { try { return JSON.parse(localStorage.getItem(RK) || "[]").slice(0, 8); } catch { return []; } };
export const remember = (e) => { try { localStorage.setItem(RK, JSON.stringify([e, ...recent().filter((x) => x !== e)].slice(0, 8))); } catch {} };

export function EmojiSheet({ m, me, react, onClose }) {
  const y0 = useRef(null), box = useRef(null);
  useEffect(() => { const k = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  const pick = (e) => { navigator.vibrate?.(10); remember(e); react(m.id, e); onClose(); };
  const btn = (e, k) => { const mine = (m.re?.[e] || []).includes(me); return <button key={k} className={mine ? "mine" : ""} aria-label={e} aria-pressed={mine} onClick={() => pick(e)}>{e}</button>; };
  const rec = recent();
  return (
    <div className="esheet-scrim" onClick={onClose}>
      <div ref={box} className="esheet" role="dialog" aria-label="Pick an emoji" onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
        <div className="egrab" onTouchStart={(e) => { y0.current = e.touches[0].clientY; }}
          onTouchMove={(e) => { const dy = e.touches[0].clientY - y0.current; if (dy > 0) box.current.style.transform = `translateY(${dy}px)`; }}
          onTouchEnd={(e) => { const dy = e.changedTouches[0].clientY - y0.current; if (dy > 70) onClose(); else box.current.style.transform = ""; }}>
          <i />
        </div>
        {rec.length > 0 && <><h3>Recent</h3><div className="egrid">{rec.map((e) => btn(e, "r" + e))}</div><h3>All</h3></>}
        <div className="egrid">{MORE_LIST.map((e) => btn(e, e))}</div>
      </div>
    </div>
  );
}

// The floating pill. `at` = { top, bottom, left, width } of the message in viewport pixels; it sits above the message, or
// below it when there is no room. Closes on outside tap, Escape or scroll.
export function Bar({ m, at, me, react, onClose, onMore }) {
  const ref = useRef(null);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k); window.addEventListener("scroll", onClose, { passive: true, once: true });
    ref.current?.querySelector("button")?.focus({ preventScroll: true });
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("scroll", onClose); };
  }, []);
  const W = 7 * 44 + 12 + (m.text ? 58 : 0), vw = window.innerWidth;
  const left = Math.min(Math.max(8, at.left + at.width / 2 - W / 2), vw - W - 8);
  const above = at.top > 70;
  const style = { left, top: above ? at.top - 56 : at.bottom + 8, transformOrigin: above ? "50% 100%" : "50% 0%" };
  return (
    <div className="rscrim" onClick={onClose}>
      <div ref={ref} className="rbar" style={style} role="toolbar" aria-label="React to this message" onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
        {SET.map(([e, label]) => {
          const mine = (m.re?.[e] || []).includes(me);
          return <button key={e} className={mine ? "mine" : ""} aria-label={mine ? `Remove ${label}` : label} aria-pressed={mine}
            onClick={() => { navigator.vibrate?.(10); remember(e); react(m.id, e); onClose(); }}>{e}</button>;
        })}
        <button className="more" aria-label="More emoji" onClick={onMore}>+</button>
        {m.text && <button className="copy" aria-label="Copy message text" onClick={() => { navigator.clipboard?.writeText(m.text).catch(() => {}); onClose(); }}>Copy</button>}
      </div>
    </div>
  );
}
