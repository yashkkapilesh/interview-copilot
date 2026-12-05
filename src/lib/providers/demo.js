// @ts-check
/**
 * Demo provider: replays a parsed transcript on a (scaled) clock so the live UI
 * can be tried without any key or audio. Timers are injectable for tests.
 */

/**
 * @param {import('../transcript/parse.js').Turn[]} turns
 * @param {{
 *   speed?: number,
 *   onTurn: (turn: import('../transcript/parse.js').Turn) => void,
 *   onDone?: () => void,
 *   setTimer?: (fn: () => void, ms: number) => any,
 *   clearTimer?: (id: any) => void,
 * }} opts
 * @returns {{ stop: () => void }}
 */
export function createReplay(turns, opts) {
  const speed = Math.max(1, opts.speed || 20);
  const setT = opts.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearT = opts.clearTimer || ((id) => clearTimeout(id));
  let i = 0;
  let stopped = false;
  /** @type {any} */
  let timer = null;
  const origin = turns.length ? turns[0].start : 0;
  const scheduleNext = () => {
    if (stopped) return;
    if (i >= turns.length) {
      opts.onDone?.();
      return;
    }
    const prev = i === 0 ? origin : turns[i - 1].start;
    const delay = Math.max(0, ((turns[i].start - prev) * 1000) / speed);
    timer = setT(() => {
      if (stopped) return;
      opts.onTurn(turns[i]);
      i++;
      scheduleNext();
    }, delay);
  };
  scheduleNext();
  return {
    stop() {
      stopped = true;
      if (timer !== null) clearT(timer);
    },
  };
}
