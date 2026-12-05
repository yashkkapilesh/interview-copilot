// @ts-check
/**
 * Built-in coverage checklist templates. Each topic has synonyms so coverage
 * is detected even when nobody says the topic name verbatim.
 * Add a template by adding an entry here (see CONTRIBUTING.md).
 */

/** @typedef {import('./coverage.js').Topic} Topic */
/** @typedef {{ id: string, label: string, description: string, topics: Topic[] }} Template */

/** @type {Template[]} */
export const TEMPLATES = [
  {
    id: 'discovery',
    label: 'Customer discovery',
    description: 'Understand a problem, the current workaround and buying context (Mom Test / JTBD).',
    topics: [
      { id: 'current-workflow', label: 'Current workflow', keywords: ['workflow', 'process', 'day to day', 'typical day', 'walk me through', 'step by step', 'routine'] },
      { id: 'pain-points', label: 'Pain points', keywords: ['problem', 'pain', 'frustrating', 'hardest', 'difficult', 'struggle', 'annoying', 'nightmare'] },
      { id: 'current-workaround', label: 'Current workaround', keywords: ['workaround', 'spreadsheet', 'manually', 'hack', 'currently use', 'instead', 'excel'] },
      { id: 'last-time', label: 'Last time it happened', keywords: ['last time', 'last week', 'last month', 'yesterday', 'most recent', 'recently'] },
      { id: 'impact', label: 'Frequency & impact', keywords: ['how often', 'every day', 'every week', 'each month', 'hours', 'time spent', 'impact'] },
      { id: 'alternatives', label: 'Alternatives tried', keywords: ['tried', 'alternative', 'competitor', 'switched', 'other tools', 'looked at', 'evaluated'] },
      { id: 'pricing', label: 'Pricing & budget', keywords: ['price', 'pricing', 'budget', 'cost', 'pay for', 'willing to pay', 'paying for', 'how much do you spend', 'spend on', 'spending on', 'expensive', 'afford', 'license'] },
      { id: 'decision-process', label: 'Decision process', keywords: ['decide', 'decision', 'approve', 'approval', 'sign off', 'procurement', 'buying process', 'who else', 'champion'] },
    ],
  },
  {
    id: 'stakeholder',
    label: 'Stakeholder interview',
    description: 'Align on goals, constraints and decision rights with an internal stakeholder.',
    topics: [
      { id: 'goals', label: 'Goals & success metrics', keywords: ['goal', 'objective', 'success', 'metric', 'kpi', 'okr', 'outcome'] },
      { id: 'current-state', label: 'Current state', keywords: ['today', 'currently', 'current process', 'as is', 'right now'] },
      { id: 'constraints', label: 'Constraints', keywords: ['constraint', 'limitation', 'cannot', 'must not', 'regulation', 'compliance', 'policy'] },
      { id: 'risks', label: 'Risks & concerns', keywords: ['risk', 'concern', 'worry', 'worried', 'blocker', 'what could go wrong'] },
      { id: 'dependencies', label: 'Dependencies', keywords: ['dependency', 'depends on', 'other teams', 'integration', 'upstream', 'downstream'] },
      { id: 'timeline', label: 'Timeline', keywords: ['timeline', 'deadline', 'quarter', 'launch date', 'by when', 'milestone'] },
      { id: 'decision-rights', label: 'Decision rights', keywords: ['decide', 'decision', 'approve', 'sign off', 'owner', 'accountable', 'raci'] },
      { id: 'resources', label: 'Budget & resources', keywords: ['budget', 'headcount', 'resources', 'funding', 'capacity', 'cost'] },
    ],
  },
  {
    id: 'churn',
    label: 'Churn / exit interview',
    description: 'Learn why a customer left and what would have changed the outcome.',
    topics: [
      { id: 'reason', label: 'Reason for leaving', keywords: ['cancel', 'leave', 'left', 'churn', 'stopped using', 'reason', 'why you'] },
      { id: 'trigger', label: 'Trigger event', keywords: ['trigger', 'moment', 'final straw', 'when did you decide', 'what happened', 'last straw'] },
      { id: 'replacement', label: 'Replacement / alternative', keywords: ['replace', 'switched', 'alternative', 'competitor', 'instead', 'moved to'] },
      { id: 'value', label: 'Value received', keywords: ['value', 'useful', 'worked well', 'liked', 'benefit', 'roi'] },
      { id: 'pricing', label: 'Pricing perception', keywords: ['price', 'pricing', 'cost', 'expensive', 'worth', 'budget', 'renewal'] },
      { id: 'support', label: 'Onboarding & support', keywords: ['onboarding', 'support', 'help', 'training', 'setup', 'customer success'] },
      { id: 'win-back', label: 'What would have changed it', keywords: ['would have stayed', 'changed your mind', 'could we have', 'different', 'win back', 'come back'] },
      { id: 'decision-process', label: 'Decision process', keywords: ['decide', 'decision', 'approve', 'who else', 'sign off', 'boss', 'team'] },
    ],
  },
  {
    id: 'usability',
    label: 'Usability test',
    description: 'Moderated task-based test of a prototype or product.',
    topics: [
      { id: 'context', label: 'Context & goal', keywords: ['goal', 'trying to', 'usually', 'context', 'why would you'] },
      { id: 'first-impression', label: 'First impressions', keywords: ['first impression', 'first glance', 'notice', 'stands out', 'see here'] },
      { id: 'navigation', label: 'Navigation & findability', keywords: ['find', 'navigate', 'menu', 'where would you', 'look for', 'search'] },
      { id: 'confusion', label: 'Errors & confusion', keywords: ['confus', 'unclear', 'stuck', 'error', 'mistake', 'expected', 'surprised'] },
      { id: 'expectations', label: 'Expectations vs reality', keywords: ['expect', 'thought it would', 'assumed', 'happen next'] },
      { id: 'terminology', label: 'Terminology & labels', keywords: ['label', 'wording', 'term', 'mean to you', 'call this', 'button'] },
      { id: 'completion', label: 'Task completion', keywords: ['done', 'complete', 'finished', 'succeed', 'success', 'give up'] },
      { id: 'overall', label: 'Overall ease', keywords: ['overall', 'easy', 'difficult', 'rate', 'compared to', 'summary'] },
    ],
  },
];

/**
 * @param {string} id
 * @returns {Template | undefined}
 */
export function getTemplate(id) {
  return TEMPLATES.find((t) => t.id === id);
}
