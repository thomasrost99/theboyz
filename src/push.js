// Browser side of Web Push for this device. Kept out of the component so sign-out can use it too.
export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
// "ready" | "ios-install" (iPhone/iPad in a Safari tab) | "unsupported"
export const support = () => {
  if (isIos() && !isStandalone()) return "ios-install"; // checked first: a Safari tab on iOS has no PushManager at all
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window ? "ready" : "unsupported";
};
export const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
export const post = (token, body) => fetch("/push", { method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify(body) });
export const currentSub = () => navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription());
export const times = (() => { const o = []; for (let m = 16 * 60; m <= 22 * 60; m += 30) { const h = Math.floor(m / 60), mm = m % 60; o.push([`${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`, `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`]); } return o; })();
// Sign-out: forget this device on the server and in the browser (best effort).
export async function leavePush(token) {
  try {
    if (support() !== "ready") return;
    const s = await currentSub();
    if (!s) return;
    if (token) await post(token, { action: "unsubscribe", endpoint: s.endpoint }).catch(() => {});
    await s.unsubscribe().catch(() => {});
  } catch {}
}
