import { useEffect, useRef, useState } from "react";

// Board reactions, iMessage-tapback style: tap or long-press a message to get a small floating bar; the reactions already on a
// message are small chips under it (mine highlighted, tap to add or remove yours). The server still accepts the two retired emoji
// (😢 🙏) so older reactions keep showing as chips and can be removed; they just are not in the bar any more.
export const SET = [["❤️", "Love"], ["👍", "Like"], ["😂", "Haha"], ["🔥", "Fire"], ["💪", "Strong"], ["😮", "Wow"]];
// First emoji in what was typed (the phone's own emoji keyboard types it), or "" if there is none. Same rule as the server.
const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter() : null;
export const firstEmoji = (t) => {
  for (const { segment: x } of seg ? seg.segment(t) : [...t].map((c) => ({ segment: c })))
    if (/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)/u.test(x) && !/\p{L}/u.test(x)) return x;
  return "";
};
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

// The floating pill. `at` = { top, bottom, left, width } of the message in viewport pixels; it sits above the message, or
// below it when there is no room. Closes on outside tap, Escape or scroll.
export function Bar({ m, at, me, react, onClose }) {
  const ref = useRef(null), inp = useRef(null);
  const [typing, setTyping] = useState(false); // the "+" opens a one-emoji text box so the phone's own emoji keyboard can pick any emoji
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
        {/* The input is always in the DOM and on screen (tiny and transparent until "+" is tapped) because iOS only opens the keyboard
            when focus() runs synchronously inside the tap on an input that already exists and is visible, at 16px or more. */}
        <input ref={inp} className={"rtype" + (typing ? " on" : "")} inputMode="text" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} maxLength={16}
          placeholder="type or pick an emoji" aria-label="Type or pick one emoji" tabIndex={typing ? 0 : -1}
          onChange={(e) => { const x = firstEmoji(e.target.value); if (x) { navigator.vibrate?.(10); react(m.id, x); onClose(); } else e.target.value = ""; }} />
        {typing ? (
          <button aria-label="Cancel" onClick={() => { inp.current?.blur(); setTyping(false); }}>✕</button>
        ) : (
          <>
            {SET.map(([e, label]) => {
              const mine = (m.re?.[e] || []).includes(me);
              return <button key={e} className={mine ? "mine" : ""} aria-label={mine ? `Remove ${label}` : label} aria-pressed={mine}
                onClick={() => { navigator.vibrate?.(10); react(m.id, e); onClose(); }}>{e}</button>;
            })}
            <button className="more" aria-label="More emoji: open the emoji keyboard" onClick={() => { inp.current?.focus(); setTyping(true); }}>+</button>
            {m.text && <button className="copy" aria-label="Copy message text" onClick={() => { navigator.clipboard?.writeText(m.text).catch(() => {}); onClose(); }}>Copy</button>}
          </>
        )}
      </div>
    </div>
  );
}
