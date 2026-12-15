// ShipOdds — forecasting core (pure functions, no Jira calls, easy to unit-test)
//
// Method: Monte Carlo simulation on historical DAILY throughput.
//   1. Build a sample of "issues resolved per calendar day" over the lookback window.
//   2. For each trial, draw a random day from that sample (with replacement),
//      subtract it from the remaining work, repeat until remaining <= 0.
//   3. The number of days it took is one possible future. Run 10,000 trials.
//   4. P(on time) = share of trials that finish on or before the due date.
// This is the standard throughput-based Monte Carlo used in Kanban forecasting.
// It needs no story points and no estimates: only real completed work.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Seeded PRNG (mulberry32) so results are reproducible for the same data. */
function makeRng(seed = 42) {
  let t = seed >>> 0;
  return function rng() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function startOfUtcDay(date) {
  const d = new Date(date);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * Daily throughput samples.
 * @param {string[]} resolvedDates ISO timestamps of issues resolved
 * @param {Date} today
 * @param {number} lookbackDays max window (default 42 = 6 weeks)
 * @param {string|null} activeSince ISO date the team/project started; the window
 *        never reaches before it, so an empty pre-history does not drag the rate down.
 * @returns {number[]} one count per calendar day in the window (oldest first)
 */
function dailyThroughput(resolvedDates, today, lookbackDays = 42, activeSince = null) {
  const end = startOfUtcDay(today); // today is excluded (partial day)
  let windowDays = lookbackDays;
  if (activeSince) {
    const daysActive = Math.floor((end - startOfUtcDay(activeSince)) / DAY_MS);
    windowDays = Math.max(1, Math.min(lookbackDays, daysActive));
  }
  const start = end - windowDays * DAY_MS;
  const counts = new Array(windowDays).fill(0);
  for (const iso of resolvedDates) {
    if (!iso) continue;
    const t = startOfUtcDay(iso);
    if (t >= start && t < end) counts[Math.floor((t - start) / DAY_MS)] += 1;
  }
  return counts;
}

function percentile(sortedArr, p) {
  if (!sortedArr.length) return null;
  const idx = Math.min(sortedArr.length - 1, Math.max(0, Math.ceil(p * sortedArr.length) - 1));
  return sortedArr[idx];
}

/**
 * Monte Carlo forecast.
 * @param {object} o
 * @param {number} o.remaining open work items
 * @param {number[]} o.samples daily throughput samples
 * @param {number} [o.share=1] fraction of team throughput this epic receives
 * @param {number|null} [o.daysToDue] calendar days until due date (null = no due date)
 * @param {number} [o.trials=10000]
 * @param {number} [o.maxDays=730] give up after 2 years
 */
function monteCarlo({ remaining, samples, share = 1, daysToDue = null, trials = 10000, maxDays = 730, seed = 42 }) {
  if (remaining <= 0) {
    return { status: 'done', pOnTime: daysToDue === null ? null : 1, p50Days: 0, p85Days: 0, trials: 0 };
  }
  const total = samples.reduce((a, b) => a + b, 0);
  if (!samples.length || total === 0 || share <= 0) {
    return { status: 'no-throughput', pOnTime: daysToDue === null ? null : 0, p50Days: null, p85Days: null, trials: 0 };
  }
  const rng = makeRng(seed);
  const results = new Array(trials);
  let onTime = 0;
  let neverFinished = 0;
  for (let i = 0; i < trials; i++) {
    let left = remaining;
    let day = 0;
    while (left > 0 && day < maxDays) {
      left -= samples[Math.floor(rng() * samples.length)] * share;
      day += 1;
    }
    if (left > 0) neverFinished += 1;
    results[i] = day;
    if (daysToDue !== null && left <= 0 && day <= daysToDue) onTime += 1;
  }
  results.sort((a, b) => a - b);
  return {
    status: neverFinished / trials > 0.5 ? 'too-slow' : 'ok',
    pOnTime: daysToDue === null ? null : onTime / trials,
    p50Days: percentile(results, 0.5),
    p85Days: percentile(results, 0.85),
    trials,
  };
}

function addDays(today, days) {
  if (days === null || days === undefined) return null;
  return new Date(startOfUtcDay(today) + days * DAY_MS).toISOString().slice(0, 10);
}

function confidenceBand(p) {
  if (p === null || p === undefined) return 'unknown';
  if (p >= 0.8) return 'high';
  if (p >= 0.5) return 'medium';
  return 'low';
}

/**
 * Risk flags for one epic, from its child issues.
 * child: { key, statusName, statusCategory ('new'|'indeterminate'|'done'), created, updated, assignee, labels[] }
 */
function riskFlags(children, today, { staleDays = 7, scopeWindowDays = 14, epicCreated = null, planGraceDays = 2 } = {}) {
  const now = new Date(today).getTime();
  const open = children.filter((c) => c.statusCategory !== 'done');
  const blocked = open.filter(
    (c) => /block/i.test(c.statusName || '') || (c.labels || []).some((l) => /block/i.test(l))
  );
  const stale = open.filter(
    (c) => c.statusCategory === 'indeterminate' && c.updated && now - new Date(c.updated).getTime() > staleDays * DAY_MS
  );
  const unassignedInProgress = open.filter((c) => c.statusCategory === 'indeterminate' && !c.assignee);
  // Items added in the first days after the epic was created are its original plan, not scope creep.
  const planEnds = epicCreated ? new Date(epicCreated).getTime() + planGraceDays * DAY_MS : null;
  const recentlyAdded = children.filter(
    (c) =>
      c.created &&
      now - new Date(c.created).getTime() <= scopeWindowDays * DAY_MS &&
      (planEnds === null || new Date(c.created).getTime() > planEnds)
  );
  const scopeGrowthPct = children.length ? recentlyAdded.length / children.length : 0;
  const flags = [];
  if (blocked.length) flags.push({ type: 'blocked', count: blocked.length, keys: blocked.map((c) => c.key) });
  if (stale.length) flags.push({ type: 'stale', count: stale.length, keys: stale.map((c) => c.key) });
  if (unassignedInProgress.length)
    flags.push({ type: 'unassigned', count: unassignedInProgress.length, keys: unassignedInProgress.map((c) => c.key) });
  if (scopeGrowthPct >= 0.2)
    flags.push({ type: 'scope-growth', pct: Math.round(scopeGrowthPct * 100), count: recentlyAdded.length });
  return flags;
}

function describeFlag(f) {
  switch (f.type) {
    case 'blocked':
      return `${f.count} blocked (${f.keys.slice(0, 3).join(', ')})`;
    case 'stale':
      return `${f.count} in progress but untouched 7+ days (${f.keys.slice(0, 3).join(', ')})`;
    case 'unassigned':
      return `${f.count} in progress with no owner`;
    case 'scope-growth':
      return `scope grew ${f.pct}% in the last 14 days`;
    default:
      return f.type;
  }
}

/**
 * Full forecast for a set of epics.
 * epics: [{ key, summary, dueDate, children: [...], resolvedChildDates: [...] }]
 * projectResolvedDates: resolution timestamps across the whole project (team throughput)
 */
function forecastEpics({ epics, projectResolvedDates, activeSince, today = new Date(), lookbackDays = 42, trials = 10000 }) {
  const teamSamples = dailyThroughput(projectResolvedDates, today, lookbackDays, activeSince);
  const remainingByEpic = epics.map((e) => e.children.filter((c) => c.statusCategory !== 'done').length);
  const totalRemaining = remainingByEpic.reduce((a, b) => a + b, 0);

  const rows = epics.map((epic, i) => {
    const remaining = remainingByEpic[i];
    const own = dailyThroughput(epic.resolvedChildDates || [], today, lookbackDays, activeSince);
    const ownTotal = own.reduce((a, b) => a + b, 0);
    // Use the epic's own pace if it has enough history; otherwise a fair share of team pace.
    const useOwn = ownTotal >= 5;
    const samples = useOwn ? own : teamSamples;
    const share = useOwn ? 1 : totalRemaining ? remaining / totalRemaining : 0;
    const daysToDue = epic.dueDate
      ? Math.floor((startOfUtcDay(epic.dueDate) - startOfUtcDay(today)) / DAY_MS)
      : null;
    const mc = monteCarlo({
      remaining,
      samples,
      share,
      daysToDue: daysToDue !== null && daysToDue < 0 ? 0 : daysToDue,
      trials,
      seed: 42 + i,
    });
    const flags = riskFlags(epic.children, today, { epicCreated: epic.created || null });
    return {
      key: epic.key,
      summary: epic.summary,
      dueDate: epic.dueDate || null,
      overdue: daysToDue !== null && daysToDue < 0 && remaining > 0,
      total: epic.children.length,
      remaining,
      paceSource: useOwn ? 'epic history' : `team pace x ${Math.round(share * 100)}% share`,
      avgPerWeek: Math.round(((samples.reduce((a, b) => a + b, 0) / samples.length) * 7 * (useOwn ? 1 : share)) * 10) / 10,
      pOnTime: mc.pOnTime,
      confidence: confidenceBand(mc.pOnTime),
      p50Date: addDays(today, mc.p50Days),
      p85Date: addDays(today, mc.p85Days),
      status: mc.status,
      flags,
      flagText: flags.map(describeFlag),
    };
  });

  const withDue = rows.filter((r) => r.pOnTime !== null && r.remaining > 0);
  const todayStart = startOfUtcDay(today);
  const finishedToday = (projectResolvedDates || []).filter((d) => startOfUtcDay(d) === todayStart).length;
  return {
    generatedAt: new Date(today).toISOString(),
    finishedToday,
    completedInWindow: teamSamples.reduce((a, b) => a + b, 0),
    method: `Monte Carlo, ${trials.toLocaleString('en-US')} trials on daily throughput (last ${teamSamples.length} days)`,
    teamAvgPerWeek: Math.round(((teamSamples.reduce((a, b) => a + b, 0) / Math.max(1, teamSamples.length)) * 7) * 10) / 10,
    summary: {
      epics: rows.length,
      onTrack: withDue.filter((r) => r.confidence === 'high').length,
      atRisk: withDue.filter((r) => r.confidence === 'medium').length,
      offTrack: withDue.filter((r) => r.confidence === 'low').length,
      noDueDate: rows.filter((r) => r.dueDate === null).length,
    },
    rows,
  };
}

/** Plain-text report the Rovo agent reads and explains. */
function toAgentText(fc) {
  const lines = [];
  lines.push(`Method: ${fc.method}. Team pace: ${fc.teamAvgPerWeek} issues/week.`);
  if (fc.finishedToday) {
    lines.push(
      `Note: ${fc.finishedToday} items were finished today. Pace counts whole days only, so they count from tomorrow.` +
        (fc.completedInWindow === 0 ? ' Forecasts are not reliable until a few full days of work are recorded; say so, and do not say the team finished nothing.' : '')
    );
  } else if (fc.completedInWindow === 0) {
    lines.push('Note: no finished work recorded yet, so dates cannot be forecast. Say that plainly instead of calling the epics off track.');
  }
  lines.push(
    `Summary: ${fc.summary.epics} open epics. On track (>=80%): ${fc.summary.onTrack}. At risk (50-79%): ${fc.summary.atRisk}. Off track (<50%): ${fc.summary.offTrack}. No due date: ${fc.summary.noDueDate}.`
  );
  for (const r of fc.rows) {
    const p = r.pOnTime === null ? 'n/a (no due date)' : `${Math.round(r.pOnTime * 100)}%`;
    lines.push(
      `- ${r.key} "${r.summary}": due ${r.dueDate || 'none'}${r.overdue ? ' (OVERDUE)' : ''}; ${r.remaining}/${r.total} items left; P(on time) ${p}; 50% likely by ${r.p50Date || 'unknown'}, 85% likely by ${r.p85Date || 'unknown'}; pace source: ${r.paceSource}; status: ${r.status}.` +
        (r.flagText.length ? ` Risks: ${r.flagText.join('; ')}.` : ' No risk flags.')
    );
  }
  return lines.join('\n');
}

module.exports = { makeRng, dailyThroughput, monteCarlo, riskFlags, forecastEpics, toAgentText, confidenceBand, addDays };
