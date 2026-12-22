// Finds which questions are worth re-checking. No AI is used here, so the
// monthly run costs nothing. It files one issue listing what to review, and
// QUESTION-REVIEW.md explains how to do that review.
//
//   node questions.mjs plan                  – what the monthly run would report
//   node questions.mjs packet AI-900         – an exam's questions as compact text
//   node questions.mjs reviewed AI-900 ...   – record a finished review
//
// question-review.json only changes when a review is recorded, so a finding
// that nobody acted on is reported again next month instead of being lost.

import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_JS_PATH = path.join(__dirname, '..', '..', 'data.js');
const STATE_PATH = path.join(__dirname, 'question-review.json');
const TERMS_PATH = path.join(__dirname, 'retired-terms.json');
const RETIREMENTS_URL = 'https://www.microsoft.com/releasecommunications/api/v2/azure';

// All 53 exams get a full read about once a year at this rate.
const EXAMS_PER_MONTH = 4;
const MAX_REFS = 12;

export const REVIEW_ISSUE_TITLE = 'Freshness check: questions to review';

// ---- Reading the sources ----

// The bullets of the outline in force. A guide can publish a future outline
// first; that one is skipped (null) until its date, like the weight check does.
export function extractSkills(markdown, now = new Date()) {
  markdown = markdown.replace(/\r/g, '');
  const start = markdown.search(/^## (Skills measured|Domains)/m);
  if (start === -1) return null;
  const heading = markdown.slice(start).split('\n', 1)[0];
  const date = heading.match(/as of\s+([A-Z][a-z]+ \d{1,2}, \d{4})/);
  if (date && new Date(`${date[1]} UTC`) > now) return null;

  const rest = markdown.slice(start + heading.length);
  // Some guides also use "##" for topics inside the outline, so end at the next known section.
  const end = rest.search(/^## (Skills measured|Study resources|Change log)/m);
  const section = end === -1 ? rest : rest.slice(0, end);
  const detail = section.search(/^#{3,4} .*\(\d{1,2}[-–]\d{1,2}%\)/m);
  if (detail === -1) return null;
  const skills = section.slice(detail).split('\n')
    .map(line => line.match(/^\s*[-*]\s+(.+)$/)?.[1])
    .filter(Boolean)
    .map(cleanSkill);
  return skills.length ? [...new Set(skills)] : null;
}

function cleanSkill(text) {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchOk(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

async function fetchSkills(exam) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const text = await (await fetchOk(`${exam.studyGuideUrl}?accept=text/markdown`)).text();
      return { skills: extractSkills(text), error: null };
    } catch (e) {
      if (attempt === 3) return { skills: null, error: e.message };
      await new Promise(r => setTimeout(r, attempt * 2000));
    }
  }
}

async function fetchAllSkills(exams) {
  const queue = Object.values(exams);
  const result = {};
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const exam = queue.shift();
      result[exam.code] = await fetchSkills(exam);
    }
  }));
  return result;
}

async function fetchRetirements(since) {
  const query = new URLSearchParams({
    $filter: `tags/any(t: t eq 'Retirements') and created gt ${since}T00:00:00Z`,
    $orderby: 'created desc',
    $top: '100',
  });
  const { value } = await (await fetchOk(`${RETIREMENTS_URL}?${query}`)).json();
  return value.map(v => v.title.replace(/\s+/g, ' ').trim());
}

// ---- Matching against the questions ----

export function correctAnswer(q) {
  if (q.type === 'order') return q.items.join(' > ');
  if (q.type === 'code') return q.blanks.map(b => b.options[b.correct]).join(' / ');
  return [q.correct].flat().map(i => q.options[i]).join(' / ');
}

// Wrong options are left out: a retired product is still a fair wrong answer.
function questionText(q) {
  return [q.q, q.code, correctAnswer(q), q.explain].filter(Boolean).join('\n');
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function findRefs(exams, pattern, ignore = []) {
  const re = pattern instanceof RegExp ? pattern : new RegExp(`(?<![\\w-])${escapeRe(pattern)}(?![\\w-])`, 'i');
  const refs = [];
  for (const [code, exam] of Object.entries(exams)) {
    exam.questions.forEach((q, i) => {
      const ref = `${code} #${i}`;
      if (!ignore.includes(ref) && re.test(questionText(q))) refs.push(ref);
    });
  }
  return refs;
}

// "Retirement: Microsoft Dev Box will be retired on ..." -> "Microsoft Dev Box"
export function retiredName(title) {
  return title
    .replace(/^.*?\bRetirement( Update)?:\s*/i, '')
    .replace(/^(Migrate from|Support for)\s+/i, '')
    .replace(/\s+(will be retired|will retire|is retiring|will end|ends|is ending|selected features|by [A-Z][a-z]+ \d|on [A-Z][a-z]+ \d).*$/i, '')
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .trim();
}

// ---- Choosing the exams ----

// How much of a pool is about products that change every few months.
function volatility(exam) {
  return (exam.questions.map(questionText).join('\n').match(/\b(preview|copilot|foundry|agents?)\b/gi) || []).length
    / exam.questions.length;
}

export function chooseExams(exams, state, changedCodes, count = EXAMS_PER_MONTH) {
  const changed = Object.keys(exams).filter(c => changedCodes.includes(c));
  const others = Object.keys(exams).filter(c => !changedCodes.includes(c)).sort((a, b) => {
    const [ra, rb] = [a, b].map(c => state.exams[c]?.reviewed || '');
    return ra.localeCompare(rb) || volatility(exams[b]) - volatility(exams[a]);
  });
  return { chosen: [...changed, ...others].slice(0, count), waiting: changed.slice(count) };
}

export function diffSkills(stored, live) {
  return {
    added: live.filter(s => !stored.includes(s)),
    removed: stored.filter(s => !live.includes(s)),
  };
}

// ---- Report ----

const readJson = file => fs.readFile(file, 'utf8').then(JSON.parse);

const list = refs => refs.slice(0, MAX_REFS).join(', ') + (refs.length > MAX_REFS ? ` and ${refs.length - MAX_REFS} more` : '');

export async function checkQuestions(exams) {
  const state = await readJson(STATE_PATH);
  const terms = await readJson(TERMS_PATH);
  const live = await fetchAllSkills(exams);

  const changes = {};
  const unreadable = [];
  for (const code of Object.keys(exams)) {
    if (live[code].error) { unreadable.push(code); continue; }
    if (!live[code].skills) continue;
    const stored = state.exams[code]?.skills;
    if (!stored) {
      // Only a future outline was published when the snapshot was taken, and it's now in force.
      changes[code] = { added: [], removed: [] };
      continue;
    }
    const diff = diffSkills(stored, live[code].skills);
    if (diff.added.length || diff.removed.length) changes[code] = diff;
  }

  const termHits = terms
    .map(t => ({ ...t, refs: findRefs(exams, new RegExp(t.pattern, 'i'), t.ignore) }))
    .filter(t => t.refs.length);

  let retirements = [];
  let feedError = null;
  try {
    retirements = (await fetchRetirements(state.retirementsCheckedThrough))
      .map(title => ({ title, refs: findRefs(exams, retiredName(title)) }));
  } catch (e) {
    feedError = e.message;
  }

  const { chosen, waiting } = chooseExams(exams, state, Object.keys(changes));
  return { state, changes, unreadable, termHits, retirements, feedError, chosen, waiting };
}

export function formatIssue(result) {
  const { state, changes, unreadable, termHits, retirements, feedError, chosen, waiting } = result;
  const out = ['Follow [QUESTION-REVIEW.md](https://github.com/VivianVoss/credential-quest/blob/main/scripts/freshness-check/QUESTION-REVIEW.md).'];

  out.push('## Questions to check first');
  const matched = retirements.filter(r => r.refs.length);
  const first = [
    ...termHits.map(t => `- ${t.change} → ${list(t.refs)}`),
    ...matched.map(r => `- ${r.title} → ${list(r.refs)}`),
  ];
  out.push(first.length ? first.join('\n') : 'None found.');

  out.push('## Exams to read in full');
  out.push(chosen.map(code => {
    const why = changes[code] ? 'skills outline changed' : `last reviewed: ${state.exams[code]?.reviewed || 'never'}`;
    return `- **${code}** (${why})`;
  }).join('\n'));
  if (waiting.length) out.push(`Outline also changed, for the next review: ${waiting.join(', ')}`);

  for (const code of chosen.filter(c => changes[c])) {
    const { added, removed } = changes[code];
    if (!added.length && !removed.length) {
      out.push(`### ${code} outline changes\n\nA new outline took effect. See the change log in its study guide.`);
      continue;
    }
    out.push(`### ${code} outline changes\n\n${[...added.map(s => `- Added: ${s}`), ...removed.map(s => `- Removed: ${s}`)].join('\n')}`);
  }

  const unmatched = retirements.filter(r => !r.refs.length);
  if (unmatched.length) {
    out.push(`## Other new Azure retirements\n\nNo question uses these exact names.\n\n${unmatched.map(r => `- ${r.title}`).join('\n')}`);
  }
  const problems = [
    unreadable.length && `- Study guides that couldn't be read: ${unreadable.join(', ')}`,
    feedError && `- The Azure retirement feed couldn't be read: ${feedError}`,
  ].filter(Boolean);
  if (problems.length) out.push(`## Not checked this time\n\n${problems.join('\n')}`);
  return out.join('\n\n');
}

// ---- Command line ----

const LETTERS = 'abcdefgh';

export function formatQuestion(q, i) {
  const correct = [q.correct].flat();
  const mark = (o, k, right) => `${right ? '*' : ''}${LETTERS[k]}) ${o}`;
  let body;
  if (q.type === 'order') body = `order: ${q.items.join(' > ')}`;
  else if (q.type === 'code') {
    body = `${q.code}\n${q.blanks.map((b, n) => `{{${n}}} ${b.options.map((o, k) => mark(o, k, k === b.correct)).join(' ')}${b.why ? ` = ${b.why}` : ''}`).join('\n')}`;
  } else body = q.options.map((o, k) => mark(o, k, correct.includes(k))).join(' ');
  return `#${i} ${q.q}\n${body}\n= ${q.explain}`;
}

async function loadExams() {
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${await fs.readFile(DATA_JS_PATH, 'utf8')};this.EXAMS = EXAMS;`, context);
  return context.EXAMS;
}

// One exam per line keeps the diff of a review small.
export function serializeState(state) {
  const lines = Object.entries(state.exams).map(([code, e]) => `    ${JSON.stringify(code)}: ${JSON.stringify(e)}`);
  return `{\n  "retirementsCheckedThrough": ${JSON.stringify(state.retirementsCheckedThrough)},\n  "exams": {\n${lines.join(',\n')}\n  }\n}\n`;
}

async function markReviewed(exams, codes) {
  const state = await readJson(STATE_PATH);
  const today = new Date().toISOString().slice(0, 10);
  const live = await fetchAllSkills(Object.fromEntries(codes.map(c => [c, exams[c]])));
  for (const code of codes) {
    if (live[code].error) throw new Error(`Could not read the ${code} study guide (${live[code].error}). Nothing was recorded.`);
    state.exams[code] = { reviewed: today, skills: live[code].skills ?? state.exams[code]?.skills ?? null };
  }
  state.retirementsCheckedThrough = today;
  await fs.writeFile(STATE_PATH, serializeState(state));
  console.log(`Recorded ${codes.join(', ')} as reviewed on ${today}.`);
}

async function cli([command, ...codes]) {
  const exams = await loadExams();
  codes = codes.map(c => c.toUpperCase());
  const unknown = codes.filter(c => !exams[c]);
  if (unknown.length) throw new Error(`Unknown exam: ${unknown.join(', ')}`);
  if (command === 'plan') console.log(formatIssue(await checkQuestions(exams)));
  else if (command === 'packet' && codes.length) {
    for (const code of codes) console.log(`${code}\n\n${exams[code].questions.map(formatQuestion).join('\n\n')}\n`);
  } else if (command === 'reviewed' && codes.length) await markReviewed(exams, codes);
  else throw new Error('Usage: node questions.mjs plan | packet CODE... | reviewed CODE...');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
}
