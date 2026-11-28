/** Pure: has enough time passed to send this alert again? */
export const shouldSend = (last: number | undefined, now: number, repeatMs: number) => last === undefined || now - last >= repeatMs;
