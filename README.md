# ShipOdds — "Will we ship on time?" answered with numbers

**Codegeist 2026 entry · Category: Apps for Software Teams · Deadline: Tue 22 Dec 2026, 12:00 PT (Wed 23 Dec, 01:30 IST)**

ShipOdds puts the **probability that each epic ships by its due date** on a Jira project page.
It also adds a Rovo agent that explains *why* an epic is at risk and what to do this week.
There are no story points and no estimates: it uses only the work your team really finished.

```
Jira issues ──► daily throughput (last 6 weeks) ──► 10,000 simulated futures ──► P(on time), 50% / 85% dates
     │                                                                                   │
     └──► risk flags (blocked, stale 7d+, no owner, scope +20% in 14d) ──────────────────┴──► Project page + Rovo agent
```

## How the maths works (say this in the video and in interviews)
1. **Throughput sample**: count the issues resolved on each calendar day over the last 42 days. The window never starts before the project's first issue, so an empty pre-history does not drag the pace down.
2. **Monte Carlo**: in each of 10,000 trials, draw random days from that sample (with replacement) and subtract each from the remaining items until they reach zero. The number of days used is one possible future.
3. **Outputs**: P(on time) = share of trials that finish by the due date. The P50 and P85 dates are the 50th and 85th percentiles of the finish day.
4. **Pace per epic**: an epic with 5+ resolved items in the window uses its own pace. Otherwise it gets a fair share of team pace (its open items ÷ all open items).
5. **Bands**: ≥80% = on track, 50–79% = at risk, <50% = off track.
6. **Reproducible**: a seeded random generator (mulberry32) gives the same data the same answer.

Everything runs inside Forge with **no external calls** (no egress), so no data leaves Atlassian. (Codegeist 2026 has no "Runs on Atlassian" bonus; the bonus we enter is Best Agents.)

## Files
| File | What it does |
|---|---|
| `manifest.yml` | Declares the Rovo agent, 2 actions, the Jira project page and the permission scope (`read:jira-work` only) |
| `src/forecast.js` | The maths: throughput, Monte Carlo, percentiles, risk flags, agent text. Pure functions |
| `src/jira.js` | Reads epics and child issues with the Jira search API (`/rest/api/3/search/jql`, paginated) |
| `src/index.js` | Rovo action handlers + the resolver for the page |
| `src/frontend/index.jsx` | The project page (UI Kit): summary lozenges + sortable table |
| `scripts/seed-demo.js` | Creates demo epics/tasks on your dev site and simulates daily team work |
| `test/forecast.test.js` | 10 unit tests (run `npm test`) |

---

## Step-by-step: what YOU run (about 45 minutes the first time)

### Day 1 — set up and deploy
1. **Register on Devpost**: https://codegeist2026.devpost.com/ → "Join hackathon".
2. **Free Atlassian developer site**: https://go.atlassian.com/cloud-dev → you get `yourname.atlassian.net` with Jira (and Rovo).
3. **Install Node.js 22+** (check: `node --version`).
4. **Install the Forge CLI**: `npm install -g @forge/cli@latest`
5. **Log in**: create an API token at https://id.atlassian.com/manage-profile/security/api-tokens, then run `forge login`.
6. **Unzip this folder**, `cd shipodds`, then:
   ```
   npm install
   npm test                 # should print "10 tests passed"
   forge register           # gives the app its own ID (rewrites the id line in manifest.yml)
   forge deploy
   forge install            # pick Jira, enter yourname.atlassian.net
   ```
7. **Create the demo project**: in Jira, create a project (Kanban or Scrum) with key **SHIP**.
8. **Seed the demo data** (PowerShell shown; on Mac/Linux use `export` instead of `$env:`):
   ```
   $env:JIRA_SITE="yourname.atlassian.net"
   $env:JIRA_EMAIL="you@gmail.com"
   $env:JIRA_TOKEN="<api token>"
   $env:PROJECT_KEY="SHIP"
   node scripts/seed-demo.js create
   node scripts/seed-demo.js work 4
   ```
9. **Check it**: open project SHIP → in the left sidebar, open **Apps → ShipOdds**. Then open Rovo chat → pick the **ShipOdds** agent and ask "Will our epics ship on time? Project SHIP".

### Every day until Dec 20 — build real history (2 minutes)
`node scripts/seed-demo.js work 4`. Vary the number between 2 and 6 so the pace looks realistic. By demo day you will have about 12 days of real throughput, and the odds will move as work gets done.

### If something breaks
- `forge logs` shows errors from the functions.
- After editing code: `forge deploy` (no reinstall needed). After editing **scopes** in the manifest: `forge deploy`, then `forge install --upgrade`.
- If the agent doesn't call the action: open the agent in Rovo, ask it explicitly to "run program-forecast for project SHIP".

---

## Submission checklist (Devpost)
- [ ] **Production deploy**: `forge deploy -e production` and `forge install -e production`.
- [ ] **Installation link for judges**: developer.atlassian.com/console → ShipOdds → **Distribution** → enable sharing → copy the installation link.
- [ ] **Public repo** on GitHub (`vipuljy/shipodds`), with this README.
- [ ] **Demo video under 5 minutes**, public on YouTube, no copyrighted music (script below).
- [ ] **Text description**: copy from SUBMISSION.md.
- [ ] **Judge setup instructions**: the "Day 1" steps above, plus `seed-demo.js`.
- [ ] Tick the **Best Agents** bonus (rovo:agent + 2 actions). Text is in SUBMISSION.md.

## Demo video script (3 min 30 s)
| Time | Show | Say |
|---|---|---|
| 0:00–0:25 | You on camera | "Every program review has the same question: will we ship on time? The answer is usually a gut feeling. I'm a program manager, and I built ShipOdds to answer it with numbers." |
| 0:25–1:15 | ShipOdds project page | "Each epic gets the chance it ships by its due date. Onboarding: 92%, on track. Audit trail: 18%, off track. The 85% date says when we can safely commit." |
| 1:15–1:50 | Method line + a quick diagram | "No story points. It takes our real daily throughput and runs 10,000 simulated futures, the Monte Carlo method used in Kanban forecasting." |
| 1:50–2:50 | Rovo chat | Ask: "Which epic is most at risk and why?" → then "Draft this week's status update." |
| 2:50–3:15 | Run `seed-demo work` and click Re-run | "As the team finishes work, the odds update on their own." |
| 3:15–3:30 | You on camera | "Runs fully on Atlassian, read-only, no data leaves Jira. ShipOdds: ship with confidence." |

## What's next (for the write-up)
Story-point mode, a Confluence weekly-status macro, a Slack/Teams digest, cross-project programs, and scope-growth simulation (adding new items during each trial).
