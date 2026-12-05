// @ts-check
/**
 * Rule definitions for the nudge engine. This is the file to edit when adding
 * or tuning a rule (see CONTRIBUTING.md). Everything is plain regex + word
 * lists, so the same transcript always produces the same nudges.
 */

/** @typedef {'high' | 'medium' | 'low'} Severity */

/**
 * @typedef {Object} QuestionRuleContext
 * @property {number} consecutiveClosed  Closed questions in a row, including this one.
 */

/**
 * @typedef {Object} QuestionRule
 * @property {string} kind        Stable id, also used as the nudge kind.
 * @property {string} label       Human label for reports.
 * @property {Severity} severity
 * @property {RegExp[]} patterns  Any match flags the question.
 * @property {RegExp[]} [exceptions] Any match un-flags the question.
 * @property {(q: string, ctx: QuestionRuleContext) => boolean} [nudgeWhen]
 *   Optional gate: the detection is always recorded, but only becomes a live
 *   nudge when this returns true. Used to keep low-severity rules quiet.
 * @property {string} message     Short live nudge text (shown in the side panel).
 * @property {string} tip         Longer coaching tip / rewrite pattern.
 */

/**
 * Question-level rules in priority order: a question gets the FIRST rule that
 * matches as its primary kind, so it is never double-counted.
 * @type {QuestionRule[]}
 */
export const QUESTION_RULES = [
  {
    kind: 'pitch',
    label: 'Pitching',
    severity: 'high',
    patterns: [
      /\bwould you (?:use|pay|buy|switch|sign up|try|recommend|subscribe)\b/i,
      /\bhow much would you pay\b/i,
      /\b(?:do|did) you like (?:our|the|this|my) (?:idea|feature|product|app|tool|design|concept|prototype|demo|solution)\b/i,
      /\bwhat (?:do|did) you think (?:of|about) (?:our|my|this) (?:idea|feature|product|app|tool|design|concept|prototype|solution)\b/i,
      /\bwhat if (?:our|my|we) (?:app|product|tool|platform|feature|solution|team)\b/i,
      /\b(?:our|my) (?:product|app|tool|platform|solution|feature) (?:can|will|would|could|does|lets|helps|automatically)\b/i,
      /\bwe(?:'re| are)? (?:building|launching|working on) (?:a|an|this)\b/i,
    ],
    message: 'That sounded like a pitch. Get back to their world.',
    tip: 'Ask about the last time they hit the problem, not about your solution.',
  },
  {
    kind: 'leading',
    label: 'Leading question',
    severity: 'high',
    patterns: [
      /\b(?:don't|dont|wouldn't|wouldnt|doesn't|doesnt|isn't|isnt|aren't|arent|didn't|didnt|won't|wont|can't|cant) (?:you|it|that|this|they)\b/i,
      /^(?:(?:so|and|but|okay|ok|um|uh|well|now)[,\s]+)*(?:don't|wouldn't|isn't|aren't|doesn't|didn't|won't|can't|shouldn't|couldn't|haven't|hasn't)\b/i,
      /\b(?:would|do) you agree\b/i,
      /\byou'd agree\b/i,
      /[,\s](?:right|correct|yeah|no)\?\s*$/i,
      /\b(?:surely|obviously|presumably)\b/i,
      /\bI (?:assume|bet|guess|imagine|suppose)\b/i,
      /\bI'm (?:guessing|sure|assuming)\b/i,
      /\byou must\b/i,
      /\bit must be\b/i,
      /\bhow (?:frustrating|annoying|painful|great|awesome|hard|bad|much do you (?:love|hate|like|dislike))\b/i,
    ],
    exceptions: [/\bwhy (?:don't|didn't|doesn't|wouldn't|won't|can't) (?:you|it|that|they)\b/i],
    message: 'That was leading. Ask it neutrally.',
    tip: 'Try "How do you feel about…?" or "Walk me through…" so the answer is theirs, not yours.',
  },
  {
    kind: 'hypothetical',
    label: 'Hypothetical / future',
    severity: 'medium',
    patterns: [
      /\bwould you\b(?!\s+(?:mind\s+)?(?:walk|tell|describe|explain|share|show|say|elaborate|give|talk))/i,
      /\bwill you\b/i,
      /\bcould you see (?:yourself|your team|that|this)\b/i,
      /\bif (?:we|you|there) (?:built|made|had|offered|added|gave|could|were|was|did)\b/i,
      /\bimagine\b/i,
      /\bin the future\b/i,
      /\bdo you think (?:you'd|you would|you will|you'll|you might|it would|it'd)\b/i,
      /\bwould (?:it|that|this) (?:help|be (?:useful|helpful|valuable)|make)\b/i,
      /\bhow likely\b/i,
      /\b(?:suppose|hypothetically|magic wand)\b/i,
    ],
    exceptions: [
      // Usability-test task prompts are fine: "Where would you start?"
      /\b(?:where|how) would you (?:start|begin|go|look|click|find|search)\b/i,
    ],
    message: 'Hypothetical. Ask about the past instead.',
    tip: 'People are bad at predicting. Ask "When did that last happen? What did you do?"',
  },
  {
    kind: 'closed',
    label: 'Closed (yes/no) question',
    severity: 'low',
    patterns: [
      /^(?:(?:so|and|but|okay|ok|um|uh|well|now)[,\s]+)*(?:do|does|did|is|are|was|were|have|has|had|can|could|should|will|would|may|shall|am)\b/i,
    ],
    exceptions: [
      /^(?:(?:so|and|but|okay|ok|um|uh|well|now)[,\s]+)*(?:can|could|would|will) you (?:please )?(?:walk|tell|describe|explain|share|show|talk|elaborate|expand|give|say|help me)/i,
      /^(?:(?:so|and|but|okay|ok|um|uh|well|now)[,\s]+)*(?:do|does|did|is|are|was|were|have|has|had|can|could|should|will|would) .+\bor\b/i,
      // Logistics and wrap-up questions are fine as yes/no.
      /\b(?:is it|would it be|is that) (?:ok|okay|alright|all right|fine)\b/i,
      /^(?:(?:so|and|but|okay|ok|um|uh|well|now)[,\s]+)*(?:can|may|could) I\b/i,
      /\b(?:do you )?mind if\b/i,
      /\banything else\b/i,
    ],
    nudgeWhen: (_q, ctx) => ctx.consecutiveClosed >= 2,
    message: 'Several yes/no questions in a row. Open it up.',
    tip: 'Start with "how", "what" or "tell me about" to get a story instead of a yes.',
  },
];

/**
 * Turn-level rule labels and messages (logic lives in the engine).
 */
export const TURN_RULES = {
  stacked: {
    kind: 'stacked',
    label: 'Stacked questions',
    severity: /** @type {Severity} */ ('medium'),
    message: 'Stacked questions. Ask one at a time.',
    tip: 'Ask one question, then wait. Participants answer the last (or easiest) one.',
  },
  monologue: {
    kind: 'monologue',
    label: 'Long interviewer turn',
    severity: /** @type {Severity} */ ('medium'),
    message: 'Long turn. Hand it back to them.',
    tip: 'Keep your turns short; silence is a tool.',
  },
};

/**
 * Participant signals worth digging into. Weight >= SIGNAL_THRESHOLD in a turn
 * triggers an "ask why" nudge and opens a follow-up window.
 * @type {{ kind: string, weight: number, re: RegExp }[]}
 */
export const PARTICIPANT_SIGNALS = [
  { kind: 'emotion', weight: 2, re: /\b(?:frustrat\w*|annoy\w*|hate[sd]?|nightmare|painful|stress\w*|angry|furious|worried|scared|anxious|embarrass\w*|dread\w*|drives? me (?:crazy|nuts)|fed up|sick of|ugh|awful|terrible|horrible|exhausting|love[sd]?)\b/i },
  { kind: 'workaround', weight: 2, re: /\b(?:workaround|work around|hack\w*|duct tape|spreadsheet\w*|excel|copy[- ]?(?:and[- ])?past\w*|manually|by hand|cobbled)\b/i },
  { kind: 'pain', weight: 1, re: /\b(?:problem\w*|struggl\w*|difficult|hard(?:est)?|broken|waste\w*|mess(?:y)?|pain|tedious|slow|clunky|confusing|error[- ]prone|mistakes?)\b/i },
  { kind: 'cost', weight: 1, re: /(?:\$\s?\d|\b\d+\s?(?:hours?|hrs|days?|weeks?|grand|k)\b|\b(?:costs?|expensive|budget|money|overtime)\b)/i },
  { kind: 'story', weight: 1, re: /\b(?:last (?:week|month|time|quarter|year|friday|monday)|yesterday|one time|once,|this morning|the other day|recently|for example)\b/i },
  { kind: 'absolute', weight: 1, re: /\b(?:always|never|every single|constantly|all the time)\b/i },
];

/** Minimum summed weight for a participant turn to count as a signal. */
export const SIGNAL_THRESHOLD = 2;

/**
 * Interviewer phrases that count as following up on a signal.
 * @type {RegExp[]}
 */
export const FOLLOW_UP_MARKERS = [
  /\bwhy\b/i,
  /\bhow come\b/i,
  /\btell me (?:more|about that|about the)\b/i,
  /\bsay more\b/i,
  /\bwhat happened\b/i,
  /\bwalk me through\b/i,
  /\bwhat do you mean\b/i,
  /\bhow (?:did|does|do) (?:that|it|you)\b/i,
  /\bwhat (?:was|is) that like\b/i,
  /\bhow so\b/i,
  /\b(?:for|an) example\b/i,
  /\bthe last time\b/i,
  /\bwhat made\b/i,
  /\bhow often\b/i,
  /\bwhat did you do\b/i,
  /\bwhat does that look like\b/i,
  /\b(?:can|could) you (?:describe|explain|expand|elaborate|unpack)\b/i,
  /\bgo on\b/i,
  /\bin what way\b/i,
  /\bwhat part\b/i,
  /\bhow much (?:time|money)\b/i,
  /\bwhat did (?:it|that) cost\b/i,
  /\bwhat was (?:hard|difficult|frustrating|the hardest)\b/i,
];

/** Interviewer turns longer than this many words count as a monologue. */
export const MONOLOGUE_WORDS = 90;

/**
 * Words that, in a long interviewer turn, indicate the monologue is a pitch.
 */
export const PITCH_MONOLOGUE = /\b(?:our (?:product|app|tool|platform|solution|feature)|we (?:built|have built|'ve built|are building|'re building|launched|offer)|let me show you|it (?:lets|will let) you)\b/i;

/** Labels for every nudge kind, used in reports. */
export const KIND_LABELS = /** @type {Record<string, string>} */ ({
  pitch: 'Pitching',
  leading: 'Leading',
  hypothetical: 'Hypothetical',
  closed: 'Closed',
  stacked: 'Stacked',
  monologue: 'Monologue',
  'ask-why': 'Ask why',
  'missed-follow-up': 'Missed follow-up',
  'talk-ratio': 'Talk ratio',
  coverage: 'Coverage gap',
  'wrap-up': 'Wrap-up',
});
