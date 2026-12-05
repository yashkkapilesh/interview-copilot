// @ts-check
/**
 * Deterministic rate limiter that keeps the co-pilot quiet. Time is whatever
 * clock the caller passes (transcript seconds), never the wall clock.
 */

/**
 * @typedef {Object} RateLimitOptions
 * @property {number} globalGapSec      Minimum seconds between any two surfaced nudges.
 * @property {number} perKindCooldownSec Default minimum seconds between nudges of the same kind.
 * @property {Record<string, number>} [kindCooldownSec] Per-kind overrides.
 * @property {number} maxPerWindow      Maximum surfaced nudges per rolling window.
 * @property {number} windowSec         Rolling window length.
 */

/** @type {Record<'quiet' | 'normal' | 'chatty', RateLimitOptions>} */
export const QUIETNESS_PRESETS = {
  quiet: { globalGapSec: 90, perKindCooldownSec: 240, maxPerWindow: 2, windowSec: 300, kindCooldownSec: { coverage: 300, 'talk-ratio': 600 } },
  normal: { globalGapSec: 45, perKindCooldownSec: 120, maxPerWindow: 4, windowSec: 300, kindCooldownSec: { coverage: 180, 'talk-ratio': 300 } },
  chatty: { globalGapSec: 15, perKindCooldownSec: 45, maxPerWindow: 8, windowSec: 300, kindCooldownSec: { coverage: 90, 'talk-ratio': 180 } },
};

export class RateLimiter {
  /** @param {Partial<RateLimitOptions>} [opts] */
  constructor(opts = {}) {
    /** @type {RateLimitOptions} */
    this.opts = { ...QUIETNESS_PRESETS.normal, ...opts };
    /** @type {number[]} */
    this.history = [];
    /** @type {Map<string, number>} */
    this.lastByKind = new Map();
    this.lastAt = -Infinity;
  }

  /**
   * Would a nudge of this kind be allowed at time `at`? High-priority nudges
   * (leading, pitching) only need a third of the global gap so they can cut in.
   * @param {string} kind
   * @param {number} at
   * @param {boolean} [priority]
   * @returns {boolean}
   */
  check(kind, at, priority = false) {
    const o = this.opts;
    const gap = priority ? o.globalGapSec / 3 : o.globalGapSec;
    if (at - this.lastAt < gap) return false;
    const cd = o.kindCooldownSec?.[kind] ?? o.perKindCooldownSec;
    const lastKind = this.lastByKind.get(kind);
    if (lastKind !== undefined && at - lastKind < cd) return false;
    const recent = this.history.filter((t) => at - t < o.windowSec);
    return recent.length < o.maxPerWindow;
  }

  /**
   * Try to surface a nudge; records it when allowed.
   * @param {string} kind
   * @param {number} at
   * @param {boolean} [priority]
   * @returns {boolean}
   */
  allow(kind, at, priority = false) {
    if (!this.check(kind, at, priority)) return false;
    this.lastAt = at;
    this.lastByKind.set(kind, at);
    this.history.push(at);
    this.history = this.history.filter((t) => at - t < this.opts.windowSec);
    return true;
  }
}
