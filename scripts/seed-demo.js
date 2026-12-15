#!/usr/bin/env node
// ShipOdds demo seeder — fills a Jira project with realistic epics and work, so the
// forecast has real history by demo day. Runs on YOUR laptop, not inside Forge.
//
// Setup (once):
//   1. In your Jira dev site, create a project (Scrum or Kanban). Note its key, e.g. SHIP.
//   2. Create an API token: https://id.atlassian.com/manage-profile/security/api-tokens
//   3. Set env vars (PowerShell: $env:JIRA_SITE="..."; bash: export JIRA_SITE=...)
//        JIRA_SITE   = yoursite.atlassian.net
//        JIRA_EMAIL  = the email you log in with
//        JIRA_TOKEN  = the API token
//        PROJECT_KEY = SHIP
//
// Usage:
//   node scripts/seed-demo.js create     # once: 4 epics with due dates + child tasks
//   node scripts/seed-demo.js work 4     # every day: finish 4 tasks, start 2 more
//   node scripts/seed-demo.js status     # quick count of open/done per epic

const { JIRA_SITE, JIRA_EMAIL, JIRA_TOKEN, PROJECT_KEY } = process.env;
if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_TOKEN || !PROJECT_KEY) {
  console.error('Set JIRA_SITE, JIRA_EMAIL, JIRA_TOKEN and PROJECT_KEY first (see top of this file).');
  process.exit(1);
}
const BASE = `https://${JIRA_SITE.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
const AUTH = 'Basic ' + Buffer.from(`${JIRA_EMAIL}:${JIRA_TOKEN}`).toString('base64');

async function jira(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error(`${opts.method || 'GET'} ${path} -> ${res.status}: ${(await res.text()).slice(0, 400)}`);
  return res.status === 204 ? null : res.json();
}

function isoDate(daysFromNow) {
  const d = new Date(Date.now() + daysFromNow * 86400000);
  return d.toISOString().slice(0, 10);
}

const PLAN = [
  { summary: 'Customer onboarding revamp', dueIn: 16, tasks: 14 },
  { summary: 'Payments retry engine', dueIn: 30, tasks: 22 },
  { summary: 'Partner portal v2', dueIn: 45, tasks: 18 },
  { summary: 'Compliance audit trail', dueIn: 21, tasks: 26 },
];

async function create() {
  for (const epic of PLAN) {
    const e = await jira('/rest/api/3/issue', {
      method: 'POST',
      body: JSON.stringify({
        fields: { project: { key: PROJECT_KEY }, issuetype: { name: 'Epic' }, summary: epic.summary, duedate: isoDate(epic.dueIn) },
      }),
    });
    console.log(`Epic ${e.key}: ${epic.summary} (due ${isoDate(epic.dueIn)})`);
    for (let i = 1; i <= epic.tasks; i++) {
      const labels = i === 3 || i === 7 ? ['blocked'] : [];
      await jira('/rest/api/3/issue', {
        method: 'POST',
        body: JSON.stringify({
          fields: {
            project: { key: PROJECT_KEY },
            issuetype: { name: 'Task' },
            summary: `${epic.summary} — task ${i}`,
            parent: { key: e.key },
            labels,
          },
        }),
      });
    }
    console.log(`  + ${epic.tasks} tasks`);
  }
  console.log('Done. Now run "node scripts/seed-demo.js work 4" once a day until the demo.');
}

async function search(jql, fields) {
  const out = [];
  let nextPageToken;
  do {
    const data = await jira('/rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({ jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }),
    });
    out.push(...data.issues);
    nextPageToken = data.isLast ? undefined : data.nextPageToken;
  } while (nextPageToken);
  return out;
}

async function moveTo(issueKey, categoryKey) {
  const { transitions } = await jira(`/rest/api/3/issue/${issueKey}/transitions`);
  const t = transitions.find((x) => x.to?.statusCategory?.key === categoryKey);
  if (!t) return false;
  await jira(`/rest/api/3/issue/${issueKey}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: t.id } }) });
  return true;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function work(n) {
  // Finish in-progress work first (like a real team), then pull new work.
  const inProgress = await search(`project = "${PROJECT_KEY}" AND issuetype != Epic AND statusCategory = "In Progress" AND (labels is EMPTY OR labels != blocked)`, ['summary']);
  const todo = await search(`project = "${PROJECT_KEY}" AND issuetype != Epic AND statusCategory = "To Do" AND (labels is EMPTY OR labels != blocked)`, ['summary']);
  const toFinish = [...shuffle(inProgress), ...shuffle(todo)].slice(0, n);
  for (const i of toFinish) {
    // Some workflows need To Do -> In Progress before Done
    let ok = await moveTo(i.key, 'done');
    if (!ok) {
      await moveTo(i.key, 'indeterminate');
      ok = await moveTo(i.key, 'done');
    }
    console.log(`${ok ? 'Done' : 'Could not finish'}: ${i.key}`);
  }
  const remainingTodo = todo.filter((t) => !toFinish.includes(t)).slice(0, 2);
  for (const i of remainingTodo) {
    if (await moveTo(i.key, 'indeterminate')) console.log(`Started: ${i.key}`);
  }
}

async function status() {
  const epics = await search(`project = "${PROJECT_KEY}" AND issuetype = Epic`, ['summary', 'duedate']);
  for (const e of epics) {
    const kids = await search(`parent = ${e.key}`, ['status']);
    const done = kids.filter((k) => k.fields.status.statusCategory.key === 'done').length;
    console.log(`${e.key} ${e.fields.summary}: ${done}/${kids.length} done, due ${e.fields.duedate}`);
  }
}

const [cmd, arg] = process.argv.slice(2);
const run = { create, work: () => work(Number(arg) || 4), status }[cmd];
if (!run) {
  console.log('Usage: node scripts/seed-demo.js create | work <n> | status');
  process.exit(1);
}
run().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
