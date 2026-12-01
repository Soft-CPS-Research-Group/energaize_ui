import { useCallback } from 'react';
import { runtimeRequest } from '../api/runtimeApi';
import { useObservation } from './DeploymentFlow';
import type {ChannelHealth} from './PerceptaTelemetryStatus';
import { fieldName } from './CycleReadings';

type Status = { state: string; channels?: ChannelHealth[] };

export function HouseAttention({ siteId, details = false }: { siteId: string; details?: boolean }) {
  const load = useCallback((signal: AbortSignal) =>
    runtimeRequest<Status>('/api/runtime/percepta/sites/' + siteId + '/telemetry', { signal }), [siteId]);
  const status = useObservation(siteId, load, 60000);
  const channels = status?.value?.channels || [];
  const issues = channels.filter(channel => ['missing', 'partial', 'stale', 'invalid', 'fallback'].includes(channel.state));
  if (!details) {
    if (!issues.length && status?.value?.state !== 'stale') return null;
    return <a className="btn text reading-issue" href={'/app/community/inventory?site=' + siteId + '&tab=deployment&deploymentView=issues'}>
      {issues.length ? issues.length + ' reading issues' : 'Collection delayed'}
    </a>;
  }
  if (status?.error) return <p role="alert">Reading status unavailable.</p>;
  if (!status?.value) return <p>Checking recent readings…</p>;
  const byEquipment = new Map<string, ChannelHealth[]>();
  for (const channel of issues) {
    const equipment = byEquipment.get(channel.owner) || [];
    equipment.push(channel);
    byEquipment.set(channel.owner, equipment);
  }
  return <>
    <p>{issues.length ? 'Measurements requiring attention in the applied Percepta configuration.'
      : channels.length ? 'No confirmed gaps in the most recent channel check.' : 'No channel evidence available.'}</p>
    {!!byEquipment.size && <div className="evidence-stack">
      {[...byEquipment].map(([owner, equipment]) => <section key={owner} className="evidence-group">
        <header><h4>{owner}</h4></header>
        <ul className="reading-issue-list">{equipment.map(channel => <li key={channel.channel_id}>
          <div><strong>{fieldName(channel.name)}</strong><small>{channel.state} · {channel.message}</small></div>
          <small>{channel.last_received_at ? <>Last recorded <time dateTime={channel.last_received_at}>
            {new Date(channel.last_received_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}
          </time></> : 'No recorded time'}</small>
        </li>)}</ul>
      </section>)}
    </div>}
  </>;
}
