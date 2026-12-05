// @ts-check
import { escapeRegExp } from './text.js';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Phone-ish: 7+ digits with optional separators, optional leading +.
const PHONE = /(?<![\w])\+?\d[\d\s().-]{6,}\d(?![\w])/g;

/**
 * Redact emails, phone numbers and an optional list of names from text.
 * @param {string} text
 * @param {{ names?: string[] }} [opts]
 * @returns {string}
 */
export function redactText(text, opts = {}) {
  let out = String(text || '').replace(EMAIL, '[EMAIL]').replace(PHONE, (m) => {
    const digits = m.replace(/\D/g, '');
    return digits.length >= 7 ? '[PHONE]' : m;
  });
  const names = (opts.names || []).map((n) => n.trim()).filter((n) => n.length >= 2);
  if (names.length) {
    const re = new RegExp(`\\b(?:${names.map(escapeRegExp).join('|')})\\b`, 'gi');
    out = out.replace(re, '[NAME]');
  }
  return out;
}

/**
 * Redact a list of turns. Speaker labels are replaced with their role.
 * @template {{ speaker: string, role: string, text: string }} T
 * @param {T[]} turns
 * @param {{ names?: string[] }} [opts]
 * @returns {T[]}
 */
export function redactTurns(turns, opts = {}) {
  return turns.map((t) => ({
    ...t,
    speaker: t.role === 'interviewer' ? 'Interviewer' : 'Participant',
    text: redactText(t.text, opts),
  }));
}
