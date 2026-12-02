import { useState } from "react";
import { useCycle, imgUrl } from "./cycle.js";

// One profile photo per person across the app. `av` = current photo ids from /api (0 = the original avatar file, before anything was
// uploaded). Tapping opens the profile sheet. Falls back to the name's initial if the image can't load.
export const STATIC = ["/avatars/tommy.jpg", "/avatars/hayden.jpg", "/avatars/rob.jpg", "/avatars/jack.jpg"];
export const COLORS = ["#7c5cff", "#22d3ee", "#ffd34d", "#ff5c8a"];
// id > 0: that photo; 0: the original file (nothing uploaded or seeded yet); -1: the photo was deleted, show the initial
export const thumbSrc = (i, id) => (id > 0 ? `/avatar?id=${id}&t=thumb` : id === -1 ? null : STATIC[i]);

// `ids` = each person's photo history (from /avatar?ids=1). With 2+ photos the picture slowly crossfades through them (display only);
// `paused` stops it for that person (their sheet is open). The first swap is staggered per person so the four don't flip together.
export default function Avatar({ i, av, ids, paused = false, name, onOpen, className = "bav" }) {
  const list = ids?.[i] || [], cur = av?.[i];
  if (list.length > 1 && cur > 0 && list.includes(cur)) return <Cycling i={i} list={list} cur={cur} paused={paused} name={name} onOpen={onOpen} className={className} />;
  return <Still i={i} av={av} name={name} onOpen={onOpen} className={className} />;
}

function Cycling({ i, list, cur, paused, name, onOpen, className }) {
  const [touch, setTouch] = useState(false);
  const c = useCycle(list, cur, { kind: "thumb", paused: paused || touch, offset: i * 2500 });
  const open = onOpen ? (e) => { e.stopPropagation(); onOpen(i, c.shown); } : undefined;
  return (
    <span className={className + " cyc" + (onOpen ? " tap" : "")} style={{ "--pc": COLORS[i] }} onClick={open} role={onOpen ? "button" : undefined} aria-label={onOpen ? `${name}'s photo` : undefined}
      onPointerDown={() => setTouch(true)} onPointerUp={() => setTouch(false)} onPointerCancel={() => setTouch(false)} onPointerLeave={() => setTouch(false)}>
      {c.ids.map((id, k) => id && <img key={k} className={c.top === k ? "on" : ""} src={imgUrl(id, "thumb")} alt="" decoding="async" draggable="false" />)}
    </span>
  );
}

function Still({ i, av, name, onOpen, className }) {
  const src = thumbSrc(i, av?.[i]);
  const [bad, setBad] = useState(null); // the src that failed
  const tap = onOpen ? (e) => { e.stopPropagation(); onOpen(i, av?.[i]); } : undefined;
  const props = { className: className + (onOpen ? " tap" : ""), style: { "--pc": COLORS[i] }, onClick: tap, role: onOpen ? "button" : undefined, "aria-label": onOpen ? `${name}'s photo` : undefined };
  return !src || bad === src
    ? <i {...props}>{name[0]}</i>
    : <img {...props} src={src} alt="" width="256" height="256" onError={() => setBad(src)} />;
}
