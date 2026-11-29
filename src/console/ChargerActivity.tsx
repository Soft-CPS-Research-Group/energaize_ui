import { useEffect, useMemo, useRef, useState } from 'react';
import { observedSessions, type ChargerObservation } from './chargerObservations';
import type { MeasurementRequest, TimeWindow } from './measurementData';

interface Activity { samples: ChargerObservation[]; previous: ChargerObservation | null; expected_seconds: number }
const emptyActivity: Activity = { samples: [], previous: null, expected_seconds: 15 };
const day = 86400000;
const date = (t: number) => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export function useChargerActivity(endpoint: string | undefined, request: MeasurementRequest, range: TimeWindow | null) {
  const [snapshot, setSnapshot] = useState<{ endpoint: string; start: number; end: number; data: Activity }>();
  const [error, setError] = useState('');
  const cache = useRef<typeof snapshot>();
  const requestRef = useRef(request);
  requestRef.current = request;
  const start = range ? Math.max(range.start, range.end - day) : null;
  const end = range?.end;
  useEffect(() => {
    if (!endpoint || start == null || end == null) return;
    const abort = new AbortController();
    const before = cache.current;
    const incremental = before?.endpoint === endpoint && before.start <= start && start < before.end && end > before.end && end - before.end <= 60000;
    const from = incremental ? Math.max(start, before.end - 30000) : start;
    setError('');
    const params = new URLSearchParams({ from_ts: new Date(from).toISOString(), until_ts: new Date(end).toISOString() });
    void requestRef.current(`${endpoint}?${params}`, abort.signal).then(raw => {
      if (abort.signal.aborted) return;
      let data = raw as unknown as Activity;
      if (!Array.isArray(data.samples)) throw Error('Activity response is incomplete.');
      if (incremental) {
        const merged = new Map(before.data.samples.map(sample => [sample.id, sample]));
        data.samples.forEach(sample => merged.set(sample.id, sample));
        const sorted = [...merged.values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id.localeCompare(b.id));
        data = { ...data, previous: sorted.filter(sample => Date.parse(sample.timestamp) < start).at(-1) || before.data.previous,
          samples: sorted.filter(sample => Date.parse(sample.timestamp) >= start && Date.parse(sample.timestamp) < end) };
      }
      cache.current = { endpoint, start, end, data };
      setSnapshot(cache.current);
    }).catch(err => { if (!abort.signal.aborted) setError((err as Error).message); });
    return () => abort.abort();
  }, [endpoint, start, end]);
  const sameWindow = snapshot?.endpoint === endpoint && snapshot && snapshot.start === start && snapshot.end === end;
  const rolling = snapshot?.endpoint === endpoint && snapshot && start != null && end != null &&
    snapshot.start <= start && start < snapshot.end && snapshot.end < end && end - snapshot.end <= 60000;
  const data = sameWindow || rolling ? snapshot!.data : emptyActivity;
  return { data, error, loading: !!endpoint && !!range && !sameWindow && !error };
}

export function ChargerActivity({ activity, range, rightAxis }: {
  activity: ReturnType<typeof useChargerActivity>; range: TimeWindow; rightAxis: boolean;
}) {
  const { data, error, loading } = activity;
  const sessions = useMemo(() => observedSessions(data.samples, data.previous, data.expected_seconds)
    .filter(session => (session.departure ?? session.lastSeen) >= range.start), [data, range.start]);
  const latest = data.samples.at(-1);
  const power = latest?.power_kw;
  const width = range.end - range.start;
  const position = (timestamp: number) => Math.min(100, Math.max(0, (timestamp - range.start) / width * 100));
  return <section className="charger-observations" aria-label="Observed charging activity">
    <div className="sectionhead"><h3>Charging sessions</h3>{power != null && <span className="charger-latest-power" title={`Last reading · ${date(Date.parse(latest!.timestamp))}${latest?.generated ? ' · source-generated' : ''}`}>
      {power.toLocaleString('en-GB', { maximumFractionDigits: 2 })} kW · {power > 0 ? 'Charging' : power < 0 ? 'Discharging' : 'Idle'}
    </span>}</div>
    {width > day && <p className="muted">Session observations cover the last 24 hours of this window.</p>}
    {error ? <p role="alert">{error}</p> : sessions.length ? <>
      <div className="charger-session-scale" data-right-axis={rightAxis}>
        <div className="charger-observed-timeline" aria-label="Reported vehicle connections">
          {sessions.map((session, index) => <span key={`${session.firstSeen}:${index}`} className={session.generated ? 'is-generated' : ''}
            style={{ left: `${position(session.firstSeen)}%`, width: `${position(session.departure ?? session.lastSeen) - position(session.firstSeen)}%` }}
            title={`Vehicle ${session.vehicle} · ${date(session.firstSeen)} – ${date(session.departure ?? session.lastSeen)}${session.generated ? ' · source-generated' : ''}`} />)}
        </div>
        <div className="charger-timeline-axis"><span>{date(range.start)}</span><span>{date(range.end)}</span></div>
      </div>
      <div className="tablewrap"><table><thead><tr><th>Vehicle</th><th>Arrival observed</th><th>Departure observed</th><th>Peak charge / discharge</th><th>Source</th></tr></thead>
        <tbody>{sessions.slice(-20).map((session, index) => <tr key={`${session.firstSeen}:${index}`}><td>{session.vehicle}</td>
          <td>{session.arrival ? date(session.arrival) : 'Already present / start unknown'}</td>
          <td>{session.departure ? date(session.departure) : session.gap ? 'Observation gap' : 'Not observed'}</td>
          <td>{session.peakCharge == null ? '—' : session.peakCharge.toFixed(2)} / {session.peakDischarge == null ? '—' : session.peakDischarge.toFixed(2)} kW</td>
          <td>{session.generated ? 'Includes generated values' : 'Reported'}</td></tr>)}</tbody></table></div>
      {sessions.length > 20 && <p className="muted">Showing the last 20 of {sessions.length} observed sessions.</p>}
    </> : loading ? <div className="charger-session-scale" data-right-axis={rightAxis}>
      <div className="charger-observed-timeline charger-timeline-pending" aria-hidden="true" /><span className="chart-sr-only" role="status">Loading charging sessions</span>
    </div> : <p className="muted">No vehicle connections were reported in this window.</p>}
  </section>;
}
