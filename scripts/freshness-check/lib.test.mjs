import test from 'node:test';
import assert from 'node:assert/strict';
import { diffExam, newestOutlineDate, normalizeCertName, scrapeExam } from './lib.mjs';

const stored = {
  code: 'DP-420',
  cert: 'Microsoft Certified: Azure Cosmos DB AI Developer Associate',
  certUrl: 'https://learn.microsoft.com/en-us/credentials/certifications/azure-cosmos-db-developer-specialty/',
  level: 'Intermediate',
  beta: false,
  domains: [],
};
const live = { certName: stored.cert, level: null, beta: null, domains: null, effectiveDate: null, error: null };

test('names that differ only in case, punctuation or a beta suffix are the same name', () => {
  const same = [
    ['Microsoft Certified: Azure AI Fundamentals', 'MICROSOFT CERTIFIED AZURE AI FUNDAMENTALS'],
    ['Security, Compliance, and Identity Fundamentals', 'Security Compliance and Identity Fundamentals'],
    ['Multi-Agent AI Solutions Expert', 'Multi–Agent AI Solutions Expert'],
    ['Dynamics 365 Sales AI Consultant Associate (beta)', 'Dynamics 365 Sales AI Consultant Associate'],
    ['Dynamics 365 Sales AI Consultant Associate (Beta) ', 'Dynamics 365 Sales AI Consultant Associate'],
  ];
  for (const [a, b] of same) assert.equal(normalizeCertName(a), normalizeCertName(b));
});

test('a matching name files nothing', () => {
  const { nameIssues, unverified } = diffExam(stored, { ...live, certName: `${stored.cert} (beta)` });
  assert.deepEqual(nameIssues, []);
  assert.ok(!unverified.includes('cert name'));
});

test('a renamed certification files an issue and no patch', () => {
  const renamed = 'Microsoft Certified: Azure Cosmos DB Developer Specialty';
  const { nameIssues, patches } = diffExam(stored, { ...live, certName: renamed });
  assert.equal(patches.length, 0);
  assert.equal(nameIssues.length, 1);
  assert.equal(nameIssues[0].title, `Freshness check: DP-420 certification name changed to "${renamed}"`);
  assert.match(nameIssues[0].body, /Stored: Microsoft Certified: Azure Cosmos DB AI Developer Associate/);
  assert.match(nameIssues[0].body, /Live: Microsoft Certified: Azure Cosmos DB Developer Specialty/);
  assert.match(nameIssues[0].body, /`CATALOG`/);
});

test('an unreadable name is unverified, not a rename', () => {
  const { nameIssues, unverified } = diffExam(stored, { ...live, certName: null });
  assert.deepEqual(nameIssues, []);
  assert.ok(unverified.includes('cert name'));
});

function fakePage({ status, h1 }) {
  return {
    goto: async () => ({ status: () => status }),
    locator: selector => ({
      first: () => ({
        waitFor: async () => {},
        innerText: async () => 'page text',
        textContent: async () => {
          assert.equal(selector, 'main h1');
          return h1;
        },
      }),
    }),
  };
}

test('the scrape reads the h1 of a page that exists', async () => {
  const result = await scrapeExam(fakePage({ status: 200, h1: `  ${stored.cert}\n` }), stored);
  assert.equal(result.certName, stored.cert);
});

test('the h1 of a 404 page is not taken for a name', async () => {
  const result = await scrapeExam(fakePage({ status: 404, h1: '404 - Page not found' }), stored);
  assert.equal(result.certName, null);
});

// The real MB-310 case: the weight on the site was right, and an old copy of
// the guide said otherwise.
const day = iso => new Date(`${iso}T00:00:00Z`);
const now = day('2026-12-01');
const domains = weight => [
  { name: 'Implement financial management', weight },
  { name: 'Manage the rest', weight: '60-65%' },
];
const mb310 = { ...stored, code: 'MB-310', studyGuideUrl: 'https://example.com/mb-310', domains: domains('35-40%') };
const guide = (weight, date) => ({ ...live, domains: domains(weight), effectiveDate: date && day(date) });

test('a study guide older than the last one seen files an issue and no patch', () => {
  const result = diffExam(mb310, guide('40-45%', '2026-02-10'), now, '2026-08-18');
  assert.deepEqual(result.patches, []);
  assert.deepEqual(result.issues, []);
  assert.equal(result.outlineIssues.length, 1);
  assert.equal(result.outlineIssues[0].title, 'Freshness check: MB-310 study guide shows an older outline');
  assert.match(result.outlineIssues[0].body, /2026-02-10.*2026-08-18/);
  assert.match(result.outlineIssues[0].body, /`35-40%` → `40-45%`/);
});

test('an older guide also holds back domain structure changes', () => {
  const older = { ...guide('40-45%', '2026-02-10'), domains: [{ name: 'Old domain', weight: '95-100%' }] };
  const result = diffExam(mb310, older, now, '2026-08-18');
  assert.deepEqual(result.issues, []);
  assert.match(result.outlineIssues[0].body, /Added on live page: Old domain/);
});

test('an older guide that matches the site files nothing', () => {
  assert.deepEqual(diffExam(mb310, guide('35-40%', '2026-02-10'), now, '2026-08-18').outlineIssues, []);
});

test('a guide with the same date, a newer one, no date or no history still patches', () => {
  const cases = [['2026-08-18', '2026-08-18'], ['2026-11-20', '2026-08-18'], [null, '2026-08-18'], ['2026-02-10', null]];
  for (const [date, last] of cases) {
    const result = diffExam(mb310, guide('40-45%', date), now, last);
    assert.equal(result.patches.length, 1);
    assert.deepEqual(result.outlineIssues, []);
  }
});

test('only a newer outline that is in effect moves the remembered date', () => {
  assert.equal(newestOutlineDate(day('2026-08-18'), null, now), '2026-08-18');
  assert.equal(newestOutlineDate(day('2026-11-20'), '2026-08-18', now), '2026-11-20');
  assert.equal(newestOutlineDate(day('2026-02-10'), '2026-08-18', now), '2026-08-18');
  assert.equal(newestOutlineDate(day('2027-01-11'), '2026-08-18', now), '2026-08-18');
  assert.equal(newestOutlineDate(null, '2026-08-18', now), '2026-08-18');
  assert.equal(newestOutlineDate(null, null, now), null);
});
