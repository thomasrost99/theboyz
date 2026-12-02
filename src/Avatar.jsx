import { useState } from "react";

// One profile photo per person across the app. `av` = current photo ids from /api (0 = the original avatar file, before anything was
// uploaded). Tapping opens the profile sheet. Falls back to the name's initial if the image can't load.
export const STATIC = ["/avatars/tommy.jpg", "/avatars/hayden.jpg", "/avatars/rob.jpg", "/avatars/jack.jpg"];
export const COLORS = ["#7c5cff", "#22d3ee", "#ffd34d", "#ff5c8a"];
// id > 0: that photo; 0: the original file (nothing uploaded or seeded yet); -1: the photo was deleted, show the initial
export const thumbSrc = (i, id) => (id > 0 ? `/avatar?id=${id}&t=thumb` : id === -1 ? null : STATIC[i]);

export default function Avatar({ i, av, name, onOpen, className = "bav" }) {
  const src = thumbSrc(i, av?.[i]);
  const [bad, setBad] = useState(null); // the src that failed
  const tap = onOpen ? (e) => { e.stopPropagation(); onOpen(i); } : undefined;
  const props = { className: className + (onOpen ? " tap" : ""), style: { "--pc": COLORS[i] }, onClick: tap, role: onOpen ? "button" : undefined, "aria-label": onOpen ? `${name}'s photo` : undefined };
  return !src || bad === src
    ? <i {...props}>{name[0]}</i>
    : <img {...props} src={src} alt="" width="256" height="256" onError={() => setBad(src)} />;
}
