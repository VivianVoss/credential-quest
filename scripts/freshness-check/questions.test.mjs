import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSkills, findRefs, retiredName, chooseExams, diffSkills, formatIssue, formatQuestion, serializeState } from './questions.mjs';

const guide = heading => [
  `## ${heading}`, '### Skills at a glance', '- Manage storage (20–25%)', '',
  '### Manage storage (20–25%)', '#### Configure access', '- Configure **firewalls**', '- Create [SAS tokens](https://x)', '',
  '## Study resources', '- Not a skill',
].join('\r\n');
const now = new Date('2027-01-01T06:00:00Z');

test('extractSkills reads only the skill bullets', () => {
  assert.deepEqual(extractSkills(guide('Skills measured as of April 17, 2026'), now), ['Configure firewalls', 'Create SAS tokens']);
});

test('extractSkills reads on past a topic heading at section level', () => {
  const text = guide('Domains').replace('#### Configure access', '## Configure access');
  assert.equal(extractSkills(text, now).length, 2);
});

test('extractSkills waits for a future outline and rejects an unknown page', () => {
  assert.equal(extractSkills(guide('Skills measured as of March 1, 2027'), now), null);
  assert.equal(extractSkills('# Page not found', now), null);
});

const q = (text, right = 'yes') => ({ q: text, options: ['Blueprints', right], correct: 1, explain: '' });
const exams = {
  A: { questions: [q('Use Microsoft Dev Box?'), q('Which service?')] },
  B: { questions: [q('A preview agent'), q('Pick one', 'Blueprints')] },
  C: { questions: [q('Plain')] },
};

test('findRefs ignores wrong options, partial words and ignored questions', () => {
  assert.deepEqual(findRefs(exams, 'Blueprints'), ['B #1']);
  assert.deepEqual(findRefs(exams, 'Microsoft Dev'), ['A #0']);
  assert.deepEqual(findRefs(exams, 'Dev Bo'), []);
  assert.deepEqual(findRefs(exams, /dev box/i, ['A #0']), []);
});

test('retiredName keeps only the product', () => {
  assert.equal(retiredName('Retirement: Microsoft Dev Box will be retired on September 18, 2028'), 'Microsoft Dev Box');
  assert.equal(retiredName('Retirement: Migrate from Azure Blueprints by January 31, 2027'), 'Azure Blueprints');
  assert.equal(retiredName('Retirement: Support for PowerShell 7.4 ends on November 10, 2026'), 'PowerShell 7.4');
});

test('chooseExams puts changed outlines first, then never reviewed, then oldest', () => {
  const state = { exams: { A: { reviewed: '2026-12-01' }, B: { reviewed: null }, C: { reviewed: '2026-01-01' } } };
  assert.deepEqual(chooseExams(exams, state, ['A'], 3), { chosen: ['A', 'B', 'C'], waiting: [] });
  assert.deepEqual(chooseExams(exams, state, ['A', 'C'], 1), { chosen: ['A'], waiting: ['C'] });
});

test('formatIssue shows the outline change and what could not be checked', () => {
  const body = formatIssue({
    state: { exams: { B: { reviewed: null } } },
    changes: { A: diffSkills(['old'], ['new']) },
    unreadable: ['C'], termHits: [], retirements: [{ title: 'Retirement: X', refs: ['A #0'] }],
    feedError: null, chosen: ['A', 'B'], waiting: [],
  });
  assert.match(body, /Retirement: X → A #0/);
  assert.match(body, /Added: new\n- Removed: old/);
  assert.match(body, /\*\*B\*\* \(last reviewed: never\)/);
  assert.match(body, /couldn't be read: C/);
});

test('formatQuestion marks the correct answer for every type', () => {
  assert.match(formatQuestion(q('x'), 3), /^#3 x\na\) Blueprints \*b\) yes/);
  assert.match(formatQuestion({ q: 'x', type: 'multi', options: ['a', 'b', 'c'], correct: [0, 2], explain: '' }, 0), /\*a\) a b\) b \*c\) c/);
  assert.match(formatQuestion({ q: 'x', type: 'order', items: ['1', '2'], explain: '' }, 0), /order: 1 > 2/);
  assert.match(formatQuestion({ q: 'x', type: 'code', code: 'a.{{0}}()', blanks: [{ options: ['m', 'n'], correct: 1, why: 'w' }], explain: '' }, 0), /\{\{0\}\} a\) m \*b\) n = w/);
});

test('serializeState round-trips', () => {
  const state = { retirementsCheckedThrough: '2026-12-22', exams: { A: { reviewed: null, skills: ['x'] } } };
  assert.deepEqual(JSON.parse(serializeState(state)), state);
});
