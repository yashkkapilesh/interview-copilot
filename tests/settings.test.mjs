import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings, DEFAULT_SETTINGS, resolveTopics, engineOptionsFromSettings, detectMeetingPlatform } from '../src/lib/settings.js';
import { parseTopicsText, topicsToText, normalizeTopics, compileTopics, matchTopics, keywordToRegexSource } from '../src/lib/engine/coverage.js';
import { TEMPLATES } from '../src/lib/engine/templates.js';

test('settings are validated and clamped', () => {
  assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS);
  const s = normalizeSettings({ provider: 'evil', keyStorage: 'cloud', chunkSec: 999, language: 'en"><x', quietness: 'loud', openaiModel: 'a b c' });
  assert.equal(s.provider, 'demo');
  assert.equal(s.keyStorage, 'session', 'keys default to session-only storage');
  assert.equal(s.chunkSec, 30);
  assert.equal(s.language, 'en');
  assert.equal(s.quietness, 'normal');
  assert.equal(s.openaiModel, DEFAULT_SETTINGS.openaiModel);
});

test('topics: custom text overrides template; engine options map minutes to seconds', () => {
  const s = normalizeSettings({ useCustomTopics: true, customTopicsText: '# c\nPricing: price, budget\nRisks' , coverageReminderMin: 5, talkRatioMaxPct: 50 });
  const topics = resolveTopics(s);
  assert.deepEqual(topics.map((t) => t.label), ['Pricing', 'Risks']);
  assert.deepEqual(topics[1].keywords, ['Risks']);
  const o = engineOptionsFromSettings(s);
  assert.equal(o.coverageReminderSec, 300);
  assert.equal(o.talkRatioMax, 0.5);
  assert.equal(resolveTopics(normalizeSettings({ template: 'churn' }))[0].label, 'Reason for leaving');
  assert.deepEqual(parseTopicsText(topicsToText(topics)), topics);
});

test('templates: four templates with keywords that compile', () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ['discovery', 'stakeholder', 'churn', 'usability']);
  for (const t of TEMPLATES) {
    assert.ok(t.topics.length >= 6);
    for (const c of compileTopics(t.topics)) assert.ok(c.re instanceof RegExp);
  }
});

test('keyword matching: light stemming, phrases, and regex-safe user input', () => {
  const c = compileTopics([{ label: 'Pricing', keywords: ['price', 'sign off'] }, { label: 'Weird', keywords: ['c++ (beta)', '.*'] }]);
  assert.equal(matchTopics(c, 'Pricing and prices; they priced it. Who signs off?').get('pricing'), 4);
  assert.equal(matchTopics(c, 'the sign-off step').get('pricing'), 1);
  assert.equal(matchTopics(c, 'anything at all').get('weird'), undefined, 'regex metacharacters are literal');
  assert.match(keywordToRegexSource('workflows'), /workflow/);
  assert.deepEqual(normalizeTopics([{ label: 'A' }, { label: 'A' }, null, { nope: 1 }]).map((t) => t.id), ['a', 'a-2']);
});

test('meeting platform detection', () => {
  assert.equal(detectMeetingPlatform('https://meet.google.com/abc-defg-hij'), 'Google Meet');
  assert.equal(detectMeetingPlatform('https://us02web.zoom.us/wc/123/join'), 'Zoom');
  assert.equal(detectMeetingPlatform('https://teams.microsoft.com/v2/'), 'Microsoft Teams');
  assert.equal(detectMeetingPlatform('https://meet.google.com.evil.example/'), null);
  assert.equal(detectMeetingPlatform('http://meet.google.com/'), null);
  assert.equal(detectMeetingPlatform('not a url'), null);
});
