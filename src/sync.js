// Keeps the screen from jumping back after a tap. A tap shows its result at once, then the server's answer
// replaces it. Without a guard, a poll that left BEFORE the tap landed (or an earlier tap's reply while a later
// tap is still on its way) carries the old numbers and overwrites the new ones: up, back, up again.
// Rule: an answer is applied only if no write is still pending and nothing was written since it was requested.
let pending = 0, epoch = 0;
export const beginWrite = () => { pending++; epoch++; };
export const endWrite = () => { pending--; epoch++; return pending === 0; }; // true: this reply is the newest word
export const beginRead = () => epoch;
export const readOk = (e) => pending === 0 && e === epoch;
export const _reset = () => { pending = 0; epoch = 0; };
