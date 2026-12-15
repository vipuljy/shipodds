// Run: npm test   (plain Node, no Jira needed)
const assert = require('assert');
const { dailyThroughput, monteCarlo, riskFlags, forecastEpics, toAgentText } = require('../src/forecast');

const today = new Date('2026-12-20T10:00:00Z');
const daysAgo = (n) => new Date(today.getTime() - n * 86400000).toISOString();
const daysAhead = (n) => new Date(today.getTime() + n * 86400000).toISOString().slice(0, 10);
let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

t('daily throughput counts resolutions per day and excludes today', () => {
  const s = dailyThroughput([daysAgo(1), daysAgo(1), daysAgo(3), today.toISOString()], today, 7);
  assert.strictEqual(s.length, 7);
  assert.strictEqual(s.reduce((a, b) => a + b, 0), 3);
  assert.strictEqual(s[6], 2); // yesterday
});

t('window never reaches before the project started', () => {
  const s = dailyThroughput([daysAgo(2)], today, 42, daysAgo(10));
  assert.strictEqual(s.length, 10);
});

t('constant pace gives a deterministic answer', () => {
  // exactly 1 item/day, 10 left -> always 10 days
  const r = monteCarlo({ remaining: 10, samples: [1, 1, 1], daysToDue: 10, trials: 2000 });
  assert.strictEqual(r.p50Days, 10);
  assert.strictEqual(r.p85Days, 10);
  assert.strictEqual(r.pOnTime, 1);
  const late = monteCarlo({ remaining: 10, samples: [1], daysToDue: 9, trials: 2000 });
  assert.strictEqual(late.pOnTime, 0);
});

t('probability is between 0 and 1 and grows with more time', () => {
  const samples = [0, 1, 2, 0, 3, 1, 0, 2, 1, 0];
  const tight = monteCarlo({ remaining: 20, samples, daysToDue: 15 });
  const loose = monteCarlo({ remaining: 20, samples, daysToDue: 40 });
  assert.ok(tight.pOnTime >= 0 && tight.pOnTime <= 1);
  assert.ok(loose.pOnTime > tight.pOnTime, `${loose.pOnTime} should exceed ${tight.pOnTime}`);
  assert.ok(loose.p85Days >= loose.p50Days);
});

t('Monte Carlo mean matches the analytic expectation (~remaining / mean pace)', () => {
  const samples = [0, 1, 2, 0, 3, 1, 0, 2, 1, 0]; // mean 1.0/day
  const r = monteCarlo({ remaining: 50, samples, daysToDue: null, trials: 10000 });
  assert.ok(r.p50Days >= 46 && r.p50Days <= 54, `p50 ${r.p50Days} should be ~50`);
});

t('no completed work -> no-throughput, not a fake number', () => {
  const r = monteCarlo({ remaining: 5, samples: [0, 0, 0], daysToDue: 10 });
  assert.strictEqual(r.status, 'no-throughput');
  assert.strictEqual(r.pOnTime, 0);
});

t('risk flags: blocked, stale, unassigned, scope growth', () => {
  const kids = [
    { key: 'A-1', statusName: 'Blocked', statusCategory: 'indeterminate', created: daysAgo(30), updated: daysAgo(1), assignee: 'X', labels: [] },
    { key: 'A-2', statusName: 'In Progress', statusCategory: 'indeterminate', created: daysAgo(30), updated: daysAgo(12), assignee: null, labels: [] },
    { key: 'A-3', statusName: 'To Do', statusCategory: 'new', created: daysAgo(2), updated: daysAgo(2), assignee: null, labels: ['blocked'] },
    { key: 'A-4', statusName: 'Done', statusCategory: 'done', created: daysAgo(5), updated: daysAgo(1), assignee: 'Y', labels: [] },
  ];
  const types = riskFlags(kids, today).map((f) => f.type).sort();
  assert.deepStrictEqual(types, ['blocked', 'scope-growth', 'stale', 'unassigned']);
});

t('items in the epic\'s first 2 days are its plan, not scope growth', () => {
  const kids = Array.from({ length: 10 }, (_, i) => ({ key: `P-${i}`, statusName: 'To Do', statusCategory: 'new', created: daysAgo(5), updated: daysAgo(5), assignee: null, labels: [] }));
  assert.deepStrictEqual(riskFlags(kids, today, { epicCreated: daysAgo(5) }).map((f) => f.type), []);
  kids.push(...[1, 2, 3].map((i) => ({ key: `N-${i}`, statusName: 'To Do', statusCategory: 'new', created: daysAgo(1), updated: daysAgo(1), assignee: null, labels: [] })));
  const g = riskFlags(kids, today, { epicCreated: daysAgo(5) }).find((f) => f.type === 'scope-growth');
  assert.ok(g && g.count === 3, 'items added after the plan count as growth');
});

t('agent text explains work finished today instead of "zero throughput"', () => {
  const kids = [{ key: 'S-2', statusName: 'Done', statusCategory: 'done', created: daysAgo(0), updated: today.toISOString(), resolutiondate: today.toISOString(), assignee: 'X', labels: [] },
                { key: 'S-3', statusName: 'To Do', statusCategory: 'new', created: daysAgo(0), updated: daysAgo(0), assignee: null, labels: [] }];
  const fc = forecastEpics({ epics: [{ key: 'S-1', summary: 'Epic', dueDate: daysAhead(10), created: daysAgo(0), children: kids, resolvedChildDates: [today.toISOString()] }],
                             projectResolvedDates: [today.toISOString()], activeSince: daysAgo(0), today });
  assert.strictEqual(fc.finishedToday, 1);
  assert.ok(toAgentText(fc).includes('1 items were finished today'));
});

t('end-to-end forecast with fair-share pace and agent text', () => {
  const mk = (key, n, done) =>
    Array.from({ length: n }, (_, i) => ({
      key: `${key}-${i}`, statusName: i < done ? 'Done' : 'To Do', statusCategory: i < done ? 'done' : 'new',
      created: daysAgo(20), updated: daysAgo(1), assignee: 'X', labels: [], resolutiondate: i < done ? daysAgo(1 + (i % 14)) : null,
    }));
  const e1 = mk('E1', 14, 10); // 10 done in 20 days, 4 left, due in 30 days
  const e2 = mk('E2', 26, 6); // 6 done in 20 days, 20 left, due in 7 days
  const epics = [
    { key: 'SHIP-1', summary: 'Onboarding revamp', dueDate: daysAhead(30), children: e1, resolvedChildDates: e1.map((c) => c.resolutiondate).filter(Boolean) },
    { key: 'SHIP-2', summary: 'Audit trail', dueDate: daysAhead(7), children: e2, resolvedChildDates: e2.map((c) => c.resolutiondate).filter(Boolean) },
  ];
  const fc = forecastEpics({ epics, projectResolvedDates: [...e1, ...e2].map((c) => c.resolutiondate).filter(Boolean), activeSince: daysAgo(20), today });
  assert.strictEqual(fc.rows.length, 2);
  const [a, b] = fc.rows;
  assert.ok(a.pOnTime > b.pOnTime, 'later due date + less work should be safer');
  assert.strictEqual(b.confidence, 'low');
  const text = toAgentText(fc);
  assert.ok(text.includes('SHIP-2') && text.includes('P(on time)'));
  console.log('\n' + text + '\n');
});

console.log(`\n${passed} tests passed`);
