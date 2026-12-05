// @ts-check
/**
 * The nudge engine. Feed it speaker segments (live or from a saved transcript)
 * and it returns the nudges that should be surfaced right now. It is pure and
 * deterministic: time is the transcript clock you pass in, never Date.now().
 *
 *   const engine = new InterviewEngine({ topics });
 *   engine.addSegment({ speaker: 'Priya', role: 'interviewer', text: 'Don't you hate invoices?', start: 12, end: 14 });
 *   engine.tick(20);
 *   engine.end();
 *   const snapshot = engine.snapshot();
 */
import { isQuestion, truncate, wordCount, splitSentences } from '../util/text.js';
import { compileTopics, matchTopics } from './coverage.js';
import { RateLimiter, QUIETNESS_PRESETS } from './ratelimit.js';
import {
  QUESTION_RULES,
  TURN_RULES,
  PARTICIPANT_SIGNALS,
  SIGNAL_THRESHOLD,
  FOLLOW_UP_MARKERS,
  MONOLOGUE_WORDS,
  PITCH_MONOLOGUE,
} from './rules.js';

/** @typedef {import('../transcript/parse.js').Role} Role */
/** @typedef {import('./coverage.js').Topic} Topic */
/** @typedef {import('./rules.js').QuestionRule} QuestionRule */
/** @typedef {import('./rules.js').Severity} Severity */

/**
 * @typedef {Object} Segment
 * @property {string} [speaker]
 * @property {Role} role
 * @property {string} text
 * @property {number} [start]  Seconds since interview start.
 * @property {number} [end]
 */

/**
 * @typedef {Object} Detection
 * @property {number} id
 * @property {string} kind
 * @property {Severity} severity
 * @property {number} at          Transcript time (s) the detection refers to.
 * @property {number} turnIndex   Index into snapshot().turns.
 * @property {string} quote       Exact transcript text that triggered it.
 * @property {string} message     Short nudge text.
 * @property {string} tip         Coaching tip.
 * @property {boolean} surfaced   True if it was shown live (passed the rate limiter).
 * @property {string} [term]      Signal word for ask-why / missed follow-ups.
 * @property {string} [topicId]   For coverage nudges.
 */

/**
 * @typedef {Object} EngineTurn
 * @property {number} index
 * @property {string} speaker
 * @property {Role} role
 * @property {string} text
 * @property {number} start
 * @property {number} end
 * @property {number} questions
 * @property {number} stackable  Questions that are real interrogatives (not "Tell me about...").
 * @property {number} signalScore
 * @property {string[]} signalTerms
 * @property {string} signalQuote
 * @property {boolean} askedWhy
 * @property {boolean} pitched
 */

/**
 * @typedef {Object} EngineOptions
 * @property {Topic[]} topics
 * @property {'quiet' | 'normal' | 'chatty'} quietness
 * @property {Partial<import('./ratelimit.js').RateLimitOptions>} [rateLimit]
 * @property {number} mergeGapSec          Same-speaker segments closer than this merge into one turn.
 * @property {number} talkRatioTarget      Shown as the "good" zone in the gauge.
 * @property {number} talkRatioMax         Above this the engine nudges.
 * @property {number} talkRatioMinWords    Don't judge the ratio before this many words.
 * @property {number} talkRatioMinSec      ...or before this many seconds.
 * @property {number} coverageReminderSec  Start "you haven't covered X" nudges after this.
 * @property {number} plannedDurationSec   Planned interview length (0 = unknown).
 * @property {number} wrapUpSec            Wrap-up reminder this long before the planned end.
 * @property {number} monologueWords
 * @property {QuestionRule[]} questionRules
 */

/** @type {EngineOptions} */
export const DEFAULT_ENGINE_OPTIONS = {
  topics: [],
  quietness: 'normal',
  mergeGapSec: 2.5,
  talkRatioTarget: 0.3,
  talkRatioMax: 0.45,
  talkRatioMinWords: 150,
  talkRatioMinSec: 120,
  coverageReminderSec: 600,
  plannedDurationSec: 1800,
  wrapUpSec: 300,
  monologueWords: MONOLOGUE_WORDS,
  questionRules: QUESTION_RULES,
};

const MAX_DETECTIONS = 5000;

/**
 * Classify one interviewer question against the rules.
 * @param {string} question
 * @param {QuestionRule[]} rules
 * @returns {QuestionRule | null}
 */
export function classifyQuestion(question, rules = QUESTION_RULES) {
  for (const rule of rules) {
    if (!rule.patterns.some((re) => re.test(question))) continue;
    if (rule.exceptions?.some((re) => re.test(question))) continue;
    return rule;
  }
  return null;
}

/**
 * Score participant signals in a piece of text.
 * @param {string} text
 * @returns {{ score: number, terms: string[], quote: string }}
 */
export function detectSignals(text) {
  let score = 0;
  /** @type {{ term: string, weight: number, pos: number }[]} */
  const found = [];
  for (const s of PARTICIPANT_SIGNALS) {
    const re = new RegExp(s.re.source, s.re.flags.includes('g') ? s.re.flags : s.re.flags + 'g');
    let first = true;
    for (const m of text.matchAll(re)) {
      if (first) score += s.weight;
      first = false;
      found.push({ term: m[0].toLowerCase().trim(), weight: s.weight, pos: m.index ?? 0 });
    }
  }
  found.sort((a, b) => b.weight - a.weight || a.pos - b.pos);
  const terms = [...new Set(found.map((f) => f.term))];
  let quote = '';
  if (terms.length) {
    const top = terms[0];
    quote = splitSentences(text).find((s) => s.toLowerCase().includes(top)) || text;
  }
  return { score, terms, quote: truncate(quote, 200) };
}

/**
 * Does an interviewer turn follow up on the given signal terms?
 * @param {string} text
 * @param {string[]} terms
 * @returns {boolean}
 */
export function isFollowUp(text, terms = []) {
  if (FOLLOW_UP_MARKERS.some((re) => re.test(text))) return true;
  const lower = text.toLowerCase();
  return terms.some((t) => t.length >= 4 && !/^\$|\d/.test(t) && lower.includes(t));
}

export class InterviewEngine {
  /** @param {Partial<EngineOptions>} [options] */
  constructor(options = {}) {
    /** @type {EngineOptions} */
    this.opts = { ...DEFAULT_ENGINE_OPTIONS, ...options };
    const preset = QUIETNESS_PRESETS[this.opts.quietness] || QUIETNESS_PRESETS.normal;
    this.limiter = new RateLimiter({ ...preset, ...(this.opts.rateLimit || {}) });
    this.topics = compileTopics(this.opts.topics || []);
    /** @type {EngineTurn[]} */
    this.turns = [];
    /** @type {EngineTurn | null} */
    this.open = null;
    this.words = { interviewer: 0, participant: 0 };
    /** @type {Detection[]} */
    this.detections = [];
    /** @type {{ topicId: string, at: number, count: number }[]} */
    this.coverageHits = [];
    /** @type {Map<string, number>} */
    this.firstCoveredAt = new Map();
    /** @type {Map<string, number>} */
    this.coverageNudgedAt = new Map();
    /** @type {{ turnIndex: number, at: number, quote: string, terms: string[], nudged: boolean } | null} */
    this.pendingSignal = null;
    this.followUps = { asked: 0, missed: 0 };
    this.consecutiveClosed = 0;
    this.questionCount = 0;
    /** @type {Set<string>} */
    this.askedWhyTerms = new Set();
    this.clock = 0;
    this.wrapUpDone = false;
    this.ended = false;
    this.nextId = 1;
  }

  /**
   * Add a transcribed segment. Returns nudges to show now.
   * @param {Segment} seg
   * @returns {Detection[]}
   */
  addSegment(seg) {
    if (this.ended) return [];
    const text = String(seg.text || '').replace(/\s+/g, ' ').trim();
    if (!text) return [];
    const role = seg.role === 'interviewer' ? 'interviewer' : 'participant';
    const speaker = String(seg.speaker || (role === 'interviewer' ? 'Interviewer' : 'Participant'));
    const wc = wordCount(text);
    const start = Number.isFinite(seg.start) ? Number(seg.start) : this.clock;
    const end = Number.isFinite(seg.end) ? Math.max(start, Number(seg.end)) : start + Math.max(1, wc / 2.5);
    /** @type {Detection[]} */
    const out = [];

    const o = this.open;
    if (o && o.speaker === speaker && o.role === role && start - o.end <= this.opts.mergeGapSec) {
      o.text = `${o.text} ${text}`;
      o.end = Math.max(o.end, end);
    } else {
      if (o) out.push(...this._finalize(o));
      this.open = {
        index: this.turns.length,
        speaker,
        role,
        text,
        start,
        end,
        questions: 0,
        stackable: 0,
        signalScore: 0,
        signalTerms: [],
        signalQuote: '',
        askedWhy: false,
        pitched: false,
      };
    }
    const turn = /** @type {EngineTurn} */ (this.open);
    this.clock = Math.max(this.clock, end);
    this.words[role] += wc;

    for (const [topicId, count] of matchTopics(this.topics, text)) {
      this.coverageHits.push({ topicId, at: start, count });
      if (!this.firstCoveredAt.has(topicId)) this.firstCoveredAt.set(topicId, start);
    }

    if (role === 'interviewer') {
      const sentences = splitSentences(text);
      for (const q of sentences.filter(isQuestion)) {
        turn.questions++;
        if (!/^(?:tell me|walk me|talk me|help me understand|like|such as|for example|e\.g\.|say|i mean|or)\b/i.test(q)) turn.stackable++;
        this.questionCount++;
        const rule = classifyQuestion(q, this.opts.questionRules);
        this.consecutiveClosed = rule?.kind === 'closed' ? this.consecutiveClosed + 1 : 0;
        if (!rule) continue;
        if (rule.kind === 'pitch') turn.pitched = true;
        const wantsNudge = rule.nudgeWhen ? rule.nudgeWhen(q, { consecutiveClosed: this.consecutiveClosed }) : true;
        out.push(...this._detect({ kind: rule.kind, severity: rule.severity, at: start, turnIndex: turn.index, quote: truncate(q, 240), message: rule.message, tip: rule.tip }, wantsNudge));
      }
      // Pitching also happens in statements ("Our tool can...", "We're building a...").
      const pitchRule = this.opts.questionRules.find((r) => r.kind === 'pitch');
      if (pitchRule && !turn.pitched) {
        const pitchStatement = sentences.find((st) => !isQuestion(st) && classifyQuestion(st, [pitchRule]));
        if (pitchStatement) {
          turn.pitched = true;
          out.push(...this._detect({ kind: 'pitch', severity: pitchRule.severity, at: start, turnIndex: turn.index, quote: truncate(pitchStatement, 240), message: pitchRule.message, tip: pitchRule.tip }, true));
        }
      }
    } else {
      const sig = detectSignals(text);
      if (sig.score) {
        turn.signalScore += sig.score;
        for (const t of sig.terms) if (!turn.signalTerms.includes(t)) turn.signalTerms.push(t);
        if (!turn.signalQuote || sig.score >= SIGNAL_THRESHOLD) turn.signalQuote = sig.quote;
      }
      if (turn.signalScore >= SIGNAL_THRESHOLD && !turn.askedWhy) {
        turn.askedWhy = true;
        const term = turn.signalTerms[0];
        // Never suggest digging into the same word twice in one interview.
        const repeat = this.askedWhyTerms.has(term);
        this.askedWhyTerms.add(term);
        const d = this._detect(
          {
            kind: 'ask-why',
            severity: 'low',
            at: start,
            turnIndex: turn.index,
            quote: turn.signalQuote,
            term,
            message: `Ask why: they said "${term}".`,
            tip: 'Try "Tell me more about that" or "What happened the last time?"',
          },
          !repeat,
        );
        out.push(...d);
      }
    }
    out.push(...this._timeChecks(this.clock));
    return out;
  }

  /**
   * Advance the clock (call every second or so in live mode).
   * @param {number} now Seconds since interview start.
   * @returns {Detection[]}
   */
  tick(now) {
    if (this.ended) return [];
    this.clock = Math.max(this.clock, Number(now) || 0);
    /** @type {Detection[]} */
    const out = [];
    if (this.open && this.clock - this.open.end > Math.max(this.opts.mergeGapSec, 4)) {
      out.push(...this._finalize(this.open));
      this.open = null;
    }
    out.push(...this._timeChecks(this.clock));
    return out;
  }

  /**
   * Finish the session.
   * @param {number} [now]
   */
  end(now) {
    if (this.ended) return;
    if (now !== undefined) this.clock = Math.max(this.clock, now);
    if (this.open) {
      this._finalize(this.open);
      this.open = null;
    }
    this.ended = true;
  }

  /** Interviewer share of words, 0..1. */
  talkRatio() {
    const total = this.words.interviewer + this.words.participant;
    return total ? this.words.interviewer / total : 0;
  }

  /**
   * Current state for UIs and reports.
   */
  snapshot() {
    const turns = this.open ? [...this.turns, { ...this.open }] : [...this.turns];
    const totals = new Map();
    for (const h of this.coverageHits) totals.set(h.topicId, (totals.get(h.topicId) || 0) + h.count);
    const coverage = this.topics.map((t) => ({
      id: t.id,
      label: t.label,
      keywords: t.keywords,
      covered: totals.has(t.id),
      hits: totals.get(t.id) || 0,
      firstAt: this.firstCoveredAt.get(t.id) ?? null,
    }));
    const covered = coverage.filter((c) => c.covered).length;
    return {
      elapsedSec: this.clock,
      words: { ...this.words },
      talkRatio: this.talkRatio(),
      talkRatioTarget: this.opts.talkRatioTarget,
      talkRatioMax: this.opts.talkRatioMax,
      questions: this.questionCount,
      coverage,
      coveragePct: coverage.length ? covered / coverage.length : 1,
      coverageHits: [...this.coverageHits],
      detections: [...this.detections],
      nudges: this.detections.filter((d) => d.surfaced),
      followUps: { ...this.followUps },
      turns: turns.map((t) => ({ speaker: t.speaker, role: t.role, text: t.text, start: t.start, end: t.end })),
      plannedDurationSec: this.opts.plannedDurationSec,
      ended: this.ended,
    };
  }

  /**
   * @param {EngineTurn} turn
   * @returns {Detection[]}
   */
  _finalize(turn) {
    this.turns.push(turn);
    /** @type {Detection[]} */
    const out = [];
    const at = turn.start;
    if (turn.role === 'interviewer') {
      if (turn.stackable >= 2) {
        const r = TURN_RULES.stacked;
        out.push(...this._detect({ kind: r.kind, severity: r.severity, at, turnIndex: turn.index, quote: truncate(turn.text, 240), message: r.message, tip: r.tip }, true));
      }
      const wc = wordCount(turn.text);
      if (wc >= this.opts.monologueWords) {
        if (turn.pitched) {
          // Already counted as a pitch; don't double-count the same turn.
        } else if (PITCH_MONOLOGUE.test(turn.text)) {
          const pitch = QUESTION_RULES.find((r) => r.kind === 'pitch');
          out.push(...this._detect({ kind: 'pitch', severity: 'high', at, turnIndex: turn.index, quote: truncate(turn.text, 240), message: pitch?.message || 'Pitch.', tip: pitch?.tip || '' }, true));
        } else {
          const r = TURN_RULES.monologue;
          out.push(...this._detect({ kind: r.kind, severity: r.severity, at, turnIndex: turn.index, quote: truncate(turn.text, 240), message: r.message, tip: r.tip }, true));
        }
      }
      const ps = this.pendingSignal;
      const backchannel = wc <= 3 && turn.questions === 0;
      if (ps && !backchannel) {
        if (isFollowUp(turn.text, ps.terms)) {
          this.followUps.asked++;
        } else {
          this.followUps.missed++;
          const term = ps.terms[0];
          out.push(
            ...this._detect(
              {
                kind: 'missed-follow-up',
                severity: 'medium',
                at: ps.at,
                turnIndex: ps.turnIndex,
                quote: ps.quote,
                term,
                message: `Missed follow-up on "${term}".`,
                tip: `Go back to it: "You mentioned ${term}. What happened the last time?"`,
              },
              !ps.nudged,
            ),
          );
        }
        this.pendingSignal = null;
      }
    } else if (turn.signalScore >= SIGNAL_THRESHOLD) {
      const nudged = this.detections.some((d) => d.kind === 'ask-why' && d.turnIndex === turn.index && d.surfaced);
      this.pendingSignal = { turnIndex: turn.index, at: turn.start, quote: turn.signalQuote, terms: turn.signalTerms, nudged };
    }
    return out;
  }

  /**
   * Time-based nudges: talk ratio, coverage gaps, wrap-up.
   * @param {number} now
   * @returns {Detection[]}
   */
  _timeChecks(now) {
    /** @type {Detection[]} */
    const out = [];
    const o = this.opts;
    const total = this.words.interviewer + this.words.participant;
    const ratio = this.talkRatio();
    if (total >= o.talkRatioMinWords && now >= o.talkRatioMinSec && ratio > o.talkRatioMax && this.limiter.allow('talk-ratio', now)) {
      const pct = Math.round(ratio * 100);
      out.push(this._push({ kind: 'talk-ratio', severity: 'medium', at: now, turnIndex: this.turns.length, quote: '', message: `You're talking ${pct}% of the time. Let them fill the silence.`, tip: `Aim for under ${Math.round(o.talkRatioTarget * 100)}%. Ask, then wait.` }, true));
    }
    const uncovered = this.topics.filter((t) => !this.firstCoveredAt.has(t.id));
    if (!uncovered.length) return out;
    if (o.plannedDurationSec > 0 && !this.wrapUpDone && now >= o.plannedDurationSec - o.wrapUpSec && this.limiter.allow('wrap-up', now)) {
      this.wrapUpDone = true;
      const mins = Math.max(1, Math.round((o.plannedDurationSec - now) / 60));
      const names = uncovered.slice(0, 3).map((t) => t.label).join(', ');
      out.push(this._push({ kind: 'wrap-up', severity: 'medium', at: now, turnIndex: this.turns.length, quote: '', message: `About ${mins} min left. Still uncovered: ${names}.`, tip: 'Pick the one that matters most for your decision.' }, true));
      return out;
    }
    if (now >= o.coverageReminderSec) {
      const cd = (this.limiter.opts.kindCooldownSec?.coverage ?? this.limiter.opts.perKindCooldownSec) * 2;
      const next = uncovered.find((t) => {
        const last = this.coverageNudgedAt.get(t.id);
        return last === undefined || now - last >= cd;
      });
      if (next && this.limiter.allow('coverage', now)) {
        this.coverageNudgedAt.set(next.id, now);
        out.push(this._push({ kind: 'coverage', severity: 'medium', at: now, turnIndex: this.turns.length, quote: '', topicId: next.id, message: `You haven't covered ${next.label} yet.`, tip: `Keywords that would count: ${next.keywords.slice(0, 4).join(', ')}.` }, true));
      }
    }
    return out;
  }

  /**
   * Record a detection; surface it if wanted and the rate limiter allows.
   * @param {Omit<Detection, 'id' | 'surfaced'>} d
   * @param {boolean} wantsNudge
   * @returns {Detection[]} the detection if surfaced, else []
   */
  _detect(d, wantsNudge) {
    const surfaced = wantsNudge && this.limiter.allow(d.kind, this.clock, d.severity === 'high');
    const det = this._push(d, surfaced);
    return surfaced ? [det] : [];
  }

  /**
   * @param {Omit<Detection, 'id' | 'surfaced'>} d
   * @param {boolean} surfaced
   * @returns {Detection}
   */
  _push(d, surfaced) {
    const det = { id: this.nextId++, ...d, surfaced };
    if (this.detections.length < MAX_DETECTIONS) this.detections.push(det);
    return det;
  }
}

/**
 * Run the engine over a complete transcript, simulating the live clock with a
 * tick every `tickSec` seconds so time-based nudges fire as they would live.
 * @param {import('../transcript/parse.js').Turn[]} turns
 * @param {Partial<EngineOptions> & { tickSec?: number }} [options]
 */
export function analyzeTurns(turns, options = {}) {
  const tickSec = options.tickSec ?? 5;
  const engine = new InterviewEngine(options);
  let lastTick = 0;
  for (const t of turns) {
    for (let s = lastTick + tickSec; s < t.start; s += tickSec) {
      engine.tick(s);
      lastTick = s;
    }
    engine.addSegment({ speaker: t.speaker, role: t.role, text: t.text, start: t.start, end: t.end });
  }
  const last = turns.length ? turns[turns.length - 1].end : 0;
  engine.end(last);
  return engine.snapshot();
}
