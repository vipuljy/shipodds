# ShipOdds: Devpost submission text (Codegeist 2026)
Paste each block into the matching Devpost field. Lines in [brackets] are for you to fill or check.

**Project name:** ShipOdds
**Elevator pitch (under 200 characters):**
The % chance each Jira epic ships by its due date, from your team's real throughput and 10,000 simulated futures, with a Rovo agent that explains the risk.

**Category:** Apps for Software Teams
**Bonus prize:** Best Agents (Rovo). Evidence is in the section "Rovo agent" below and in the manifest (`rovo:agent` + 2 `action` modules).

---

## Inspiration
I'm a program manager. Every program review asks the same question: *will we ship on time?* The usual answer is a gut feeling or a story-point burndown that nobody trusts. Kanban teams have known the better answer for years: forecast from the throughput you actually achieved, using Monte Carlo simulation. Almost nobody does it, though, because it lives in spreadsheets outside Jira. I wanted that answer one click away, inside Jira, in plain language.

## What it does
- **A ShipOdds page on every Jira project:** for each epic with a due date, it shows the **probability of shipping on time** plus a 50% and an 85% completion date. Epics are banded *on track* (≥ 80%), *at risk* (50–79%) or *off track* (< 50%).
- **Risk flags on each epic:** blocked items, items untouched for 7+ days, items with no owner, and scope that grew more than 20% in 14 days.
- **A Rovo agent** you can ask "Which epic is most at risk and why?" or "Draft this week's status update". It calls ShipOdds actions and answers with the numbers and the specific items to act on.
- **No estimates needed:** no story points and no time estimates, only the work the team really finished.

## How we built it
- **Forge** app with a **UI Kit** project page, a **Rovo agent** and **2 Rovo actions**. The only permission scope is `read:jira-work`, and the app makes **no external calls**: all data stays inside Atlassian.
- **Jira REST API** (`/rest/api/3/search/jql`, paginated) to read epics and their child issues.
- **The forecasting engine** (`src/forecast.js`, pure functions, 10 unit tests):
  1. Counts issues resolved on each calendar day over the last 42 days. This is the throughput sample.
  2. Runs 10,000 trials. Each trial draws random days from that sample (with replacement) until the epic's remaining items reach zero.
  3. P(on time) is the share of trials that finish by the due date. The 50% and 85% dates are percentiles of the finish day.
  4. An epic with 5+ recently resolved items uses its own pace. Otherwise it gets a fair share of team pace (its open items ÷ all open items).
  5. A seeded random generator (mulberry32) makes results reproducible: the same data always gives the same answer.
- **A demo-data seeder** (`scripts/seed-demo.js`) creates a realistic project. Run daily, it simulates the team doing work, so the history in the demo is real Jira activity.

## Challenges we ran into
- **Thin history:** a new project has few resolved items, so the throughput window never starts before the project's first issue. Otherwise empty "pre-history" days would drag the pace down.
- **Small epics:** an epic with 2 resolved items has no stable pace of its own, so it shares team pace in proportion to its open work.
- **Plan vs scope creep:** a new epic's whole breakdown is "recent", which made every new epic look like it had doubled. Items added in an epic's first 2 days now count as its plan, and only later additions count as growth.
- **Making probability readable:** a percentage alone is hard to act on. Pairing it with the 85% date ("safe to commit to") and specific risk flags made it useful in a review.

## Accomplishments that we're proud of
- A real Monte Carlo forecast running entirely inside Forge, with no outside service and read-only access. Forge marks the app as eligible for the **Runs on Atlassian** program.
- A Rovo agent that answers program-review questions with numbers instead of guesses.
- Unit-tested maths with reproducible results.

## What we learned
- Forge UI Kit, Rovo agent and action modules, and Jira search pagination.
- Throughput-based forecasting beats estimate-based forecasting when estimates are missing or unreliable, which is most teams.

## What's next for ShipOdds
Optional story-point mode, a Confluence weekly-status macro, a Slack/Teams digest, forecasts across several projects, and simulated scope growth (new items arriving during each trial).

## Built with
forge, jira, rovo, ui-kit, javascript, node.js, monte-carlo-simulation

---

## How it meets the main technology requirement
ShipOdds is a Forge app that integrates with **Jira** (project page module, Jira REST API) and **Rovo** (`rovo:agent` with 2 actions). See `manifest.yml` in the repo.

## Rovo agent (for the Best Agents bonus)
- **Module:** `rovo:agent` "ShipOdds", with actions `program-forecast` (all epics in a project) and `epic-forecast` (one epic in depth).
- **What it adds:** the agent turns the forecast into decisions. It names the riskiest epic, the items behind the risk (blocked, stale, unowned) and what to do this week, and drafts a status update.
- **Try it:** open Rovo chat → choose **ShipOdds** → "Will our epics ship on time? Project SHIP".

## Instructions for judges
1. Install with this link: [PASTE the installation link from developer.console → ShipOdds → Distribution].
2. In any Jira project with epics that have due dates and child issues, open **Apps → ShipOdds** in the project sidebar.
3. No epics? Run `node scripts/seed-demo.js create` from the repo (see README) to create a demo project, then `node scripts/seed-demo.js work 4` to simulate a day of work.
4. In Rovo chat, pick the **ShipOdds** agent and ask: "Which epic is most at risk and why? Project SHIP".

**Repo:** [https://github.com/<your-github>/shipodds] · **Video:** [YouTube link] · Demo data was created with the included seeder on a developer site and evolved daily from 11 to 20 Dec.
