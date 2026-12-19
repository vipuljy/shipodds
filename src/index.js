// ShipOdds — Forge entry points: Rovo agent actions + UI resolver
import Resolver from '@forge/resolver';
import { loadProjectData } from './jira';
import { forecastEpics, toAgentText } from './forecast';

async function runForecast(projectKey, epicKey = null) {
  const data = await loadProjectData(projectKey, epicKey);
  if (!data.epics.length) return null;
  return forecastEpics({ ...data, today: new Date() });
}

function projectKeyFrom(payload) {
  return payload?.projectKey || payload?.context?.jira?.projectKey || null;
}

// ---------- Rovo action: forecast all open epics in a project ----------
export async function programForecast(payload) {
  const projectKey = projectKeyFrom(payload);
  if (!projectKey) {
    return 'I need a Jira project key (for example "SHIP"). Ask the user which project to forecast, or open the agent from inside a Jira project.';
  }
  try {
    const fc = await runForecast(projectKey);
    if (!fc) return `No open epics found in project ${projectKey}.`;
    return toAgentText(fc);
  } catch (e) {
    console.error(e);
    return `Forecast failed: ${e.message}`;
  }
}

// ---------- Rovo action: forecast one epic ----------
export async function epicForecast(payload) {
  const epicKey = payload?.epicKey || payload?.context?.jira?.issueKey;
  if (!epicKey) return 'I need an epic key (for example "SHIP-12").';
  const projectKey = projectKeyFrom(payload) || String(epicKey).split('-')[0];
  try {
    // Forecast the whole project, then pick this epic, so its numbers match the
    // ShipOdds page exactly (the team's pace is shared across all open epics).
    const fc = await runForecast(projectKey);
    const key = String(epicKey).trim().toUpperCase();
    const row = fc && fc.rows.find((r) => r.key === key);
    if (!row) return `Epic ${epicKey} was not found among the open epics in ${projectKey}.`;
    const live = row.pOnTime !== null && row.remaining > 0;
    const summary = {
      epics: 1,
      onTrack: live && row.confidence === 'high' ? 1 : 0,
      atRisk: live && row.confidence === 'medium' ? 1 : 0,
      offTrack: live && row.confidence === 'low' ? 1 : 0,
      noDueDate: row.dueDate === null ? 1 : 0,
    };
    return toAgentText({ ...fc, summary, rows: [row] });
  } catch (e) {
    console.error(e);
    return `Forecast failed: ${e.message}`;
  }
}

// ---------- UI resolver for the Jira project page ----------
const resolver = new Resolver();

resolver.define('getForecast', async ({ payload, context }) => {
  // Project page: Jira tells us the project. Global page (left sidebar > Apps): the user types it.
  const typed = String(payload?.projectKey || '').trim().toUpperCase();
  const projectKey = context?.extension?.project?.key || (/^[A-Z][A-Z0-9_]{1,9}$/.test(typed) ? typed : null);
  if (!projectKey) return { needProject: true };
  try {
    const fc = await runForecast(projectKey);
    return fc || { empty: true, projectKey };
  } catch (e) {
    console.error(e);
    return { error: e.message };
  }
});

export const handler = resolver.getDefinitions();
