// ShipOdds — Jira data access (runs inside Forge, uses the app's own identity)
import api, { route } from '@forge/api';

const LOOKBACK_DAYS = 42;

/** Run a JQL search with the enhanced search endpoint, following nextPageToken. */
async function searchAll(jql, fields, cap = 2000) {
  const issues = [];
  let nextPageToken;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Jira search failed (${res.status}): ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    issues.push(...(data.issues || []));
    nextPageToken = data.isLast ? undefined : data.nextPageToken;
  } while (nextPageToken && issues.length < cap);
  return issues;
}

function toChild(issue) {
  const f = issue.fields || {};
  return {
    key: issue.key,
    statusName: f.status?.name || '',
    statusCategory: f.status?.statusCategory?.key || 'new',
    created: f.created || null,
    updated: f.updated || null,
    // Some workflows never set a resolution. For finished work, fall back to the date the item
    // moved into the Done category, so throughput is still counted.
    resolutiondate: f.resolutiondate
      || (f.status?.statusCategory?.key === 'done' ? f.statuscategorychangedate || null : null),
    assignee: f.assignee ? f.assignee.displayName : null,
    labels: f.labels || [],
    parentKey: f.parent?.key || null,
  };
}

/**
 * Collect everything the forecaster needs for one project.
 * @param {string} projectKey
 * @param {string|null} epicKey optional: only this epic
 */
export async function loadProjectData(projectKey, epicKey = null) {
  const safeProject = String(projectKey).replace(/[^A-Za-z0-9_]/g, '');
  const epicJql = epicKey
    ? `key = "${String(epicKey).replace(/[^A-Za-z0-9_-]/g, '')}"`
    : `project = "${safeProject}" AND issuetype = Epic AND statusCategory != Done ORDER BY duedate ASC`;
  const epicIssues = await searchAll(epicJql, ['summary', 'duedate', 'status', 'created']);
  if (!epicIssues.length) return { epics: [], projectResolvedDates: [], activeSince: null };

  // All non-epic issues in the project: children of epics + team throughput history
  const workIssues = await searchAll(
    `project = "${safeProject}" AND issuetype != Epic AND (statusCategory != Done OR resolved >= -${LOOKBACK_DAYS}d OR statusCategoryChangedDate >= -${LOOKBACK_DAYS}d) ORDER BY created ASC`,
    ['status', 'created', 'updated', 'resolutiondate', 'statuscategorychangedate', 'assignee', 'labels', 'parent']
  );
  const children = workIssues.map(toChild);

  // Earliest issue in the project = when the team became active (keeps the window honest)
  const firstIssue = await searchAll(`project = "${safeProject}" ORDER BY created ASC`, ['created'], 1);
  const activeSince = firstIssue[0]?.fields?.created || null;

  const epics = epicIssues.map((e) => {
    const own = children.filter((c) => c.parentKey === e.key);
    return {
      key: e.key,
      summary: e.fields?.summary || e.key,
      dueDate: e.fields?.duedate || null,
      created: e.fields?.created || null,
      children: own,
      resolvedChildDates: own.map((c) => c.resolutiondate).filter(Boolean),
    };
  });
  const projectResolvedDates = children.map((c) => c.resolutiondate).filter(Boolean);
  return { epics, projectResolvedDates, activeSince };
}
