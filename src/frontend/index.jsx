// ShipOdds — Jira project page (UI Kit)
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const APPEARANCE = { high: 'success', medium: 'moved', low: 'removed', unknown: 'default' };

function pct(p) {
  return p === null || p === undefined ? '—' : `${Math.round(p * 100)}%`;
}

const head = {
  cells: [
    { key: 'epic', content: 'Epic', isSortable: true },
    { key: 'due', content: 'Due', isSortable: true },
    { key: 'left', content: 'Left', isSortable: true },
    { key: 'p', content: 'Chance on time', isSortable: true },
    { key: 'p85', content: '85% sure by', isSortable: true },
    { key: 'risks', content: 'Risks' },
  ],
};

function toRows(rows) {
  return rows.map((r) => ({
    key: r.key,
    cells: [
      { key: r.key, content: <Text><Strong>{r.key}</Strong> {r.summary}</Text> },
      { key: r.dueDate || 'zzzz', content: <Text>{r.dueDate || 'No due date'}{r.overdue ? ' (overdue)' : ''}</Text> },
      { key: r.remaining, content: <Text>{`${r.remaining} / ${r.total}`}</Text> },
      { key: r.pOnTime ?? -1, content: <Lozenge appearance={APPEARANCE[r.confidence]} isBold>{pct(r.pOnTime)}</Lozenge> },
      { key: r.p85Date || 'zzzz', content: <Text>{r.p85Date || (r.status === 'no-throughput' ? 'No completed work yet' : '—')}</Text> },
      { key: `${r.key}-risk`, content: <Text>{r.flagText.length ? r.flagText.join(' · ') : 'None'}</Text> },
    ],
  }));
}

const App = () => {
  const [state, setState] = useState({ loading: true });
  const [projectKey, setProjectKey] = useState('SHIP');

  const load = (key = projectKey) => {
    setState({ loading: true });
    invoke('getForecast', { projectKey: key }).then((data) => setState({ loading: false, data }));
  };
  useEffect(() => load(), []);

  if (state.loading) return <Spinner label="Running 10,000 simulations" />;
  const fc = state.data;
  const picker = (
    <Inline space="space.100" alignBlock="center">
      <Text>Jira project key</Text>
      <Textfield name="projectKey" defaultValue={projectKey} onChange={(e) => setProjectKey(e.target.value)} />
      <Button appearance="primary" onClick={() => load(projectKey)}>Forecast</Button>
    </Inline>
  );
  if (fc?.needProject) {
    return (
      <Stack space="space.200">
        <Heading as="h2">Will we ship on time?</Heading>
        <Text>Type the key of the Jira project to forecast, for example SHIP.</Text>
        {picker}
      </Stack>
    );
  }
  if (fc?.error) return <SectionMessage appearance="error" title="Could not forecast"><Text>{fc.error}</Text></SectionMessage>;
  if (fc?.empty) return <SectionMessage title="No open epics"><Text>Create an epic with child work items and a due date to see its odds.</Text></SectionMessage>;

  const s = fc.summary;
  return (
    <Stack space="space.200">
      <Heading as="h2">Will we ship on time?</Heading>
      <Inline space="space.200" alignBlock="center">
        <Lozenge appearance="success" isBold>{`${s.onTrack} on track`}</Lozenge>
        <Lozenge appearance="moved" isBold>{`${s.atRisk} at risk`}</Lozenge>
        <Lozenge appearance="removed" isBold>{`${s.offTrack} off track`}</Lozenge>
        <Text>{`Team pace: ${fc.teamAvgPerWeek} items/week`}</Text>
        <Button onClick={() => load(projectKey)}>Re-run</Button>
      </Inline>
      {fc.finishedToday ? (
        <Text>{`${fc.finishedToday} items finished today. Pace counts whole days, so they count from tomorrow.`}</Text>
      ) : null}
      <DynamicTable head={head} rows={toRows(fc.rows)} />
      <Text>{`${fc.method}. On track = 80%+ chance of finishing by the due date. Ask the ShipOdds agent in Rovo why an epic is at risk.`}</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
