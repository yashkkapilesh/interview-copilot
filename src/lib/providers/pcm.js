// @ts-check
/**
 * Pure audio helpers used by the offscreen document. No Web Audio APIs here,
 * so everything is unit-testable in Node.
 */

/**
 * Downsample mono Float32 audio by block averaging.
 * @param {Float32Array} input
 * @param {number} inRate
 * @param {number} outRate
 * @returns {Float32Array}
 */
export function downsample(input, inRate, outRate) {
  if (outRate >= inRate) return input;
  const ratio = inRate / outRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const from = Math.floor(i * ratio);
    const to = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = from; j < to; j++) sum += input[j];
    out[i] = to > from ? sum / (to - from) : 0;
  }
  return out;
}

/**
 * Float32 [-1, 1] -> signed 16-bit PCM.
 * @param {Float32Array} input
 * @returns {Int16Array}
 */
export function floatTo16BitPcm(input) {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

/**
 * Base64-encode the bytes of a typed array (little-endian, as PCM16 expects).
 * @param {ArrayBufferView} view
 * @returns {string}
 */
export function bytesToBase64(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode.apply(null, /** @type {any} */ (bytes.subarray(i, i + step)));
  }
  return btoa(bin);
}

/**
 * Root-mean-square level of a buffer.
 * @param {Float32Array} input
 * @returns {number}
 */
export function rms(input) {
  if (!input.length) return 0;
  let sum = 0;
  for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
  return Math.sqrt(sum / input.length);
}

/** RMS below this is treated as silence. */
export const SILENCE_RMS = 0.006;

/**
 * Is a clip silent? Takes the RMS levels sampled while the clip was recorded.
 * A clip counts as speech if at least `minActive` share of samples is loud.
 * @param {number[]} levels
 * @param {{ threshold?: number, minActive?: number }} [opts]
 * @returns {boolean}
 */
export function isSilentClip(levels, opts = {}) {
  const threshold = opts.threshold ?? SILENCE_RMS;
  const minActive = opts.minActive ?? 0.05;
  if (!levels.length) return true;
  const active = levels.filter((l) => l >= threshold).length;
  return active / levels.length < minActive;
}
