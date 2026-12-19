import { useCallback, useMemo, useState } from 'react';
import { readJson } from './readJson';
import { communityEnergyBase, communityEnergyWindow, communityWindowQuery, liveQuarter } from './communityEnergyWindow';
export { communityEnergyWindow, recentCommunitySensorPath } from './communityEnergyWindow';
import { MeasurementChart } from './MeasurementChart';
import type { MeasurementPoint, MeasurementSeries } from './measurementData';

const energySources = [
  { id: 'grid-import', title: 'Total grid import', color: '#566f9d', showArea: false, strokeWidth: 1.5, note: 'Total energy the sites drew from the grid.' },
  { id: 'grid-export', title: 'Total grid export', color: '#a34578', showArea: false, strokeWidth: 1.5, note: 'Total energy the sites sent to the grid.' },
  { id: 'solar-generation', title: 'Solar production', color: '#ac741e', note: 'Total solar energy produced by the sites that reported.' },
] as const;
const balanceSeries = [
  { id: 'external-demand', title: 'Grid demand after sharing', color: '#167779', strokeWidth: 2.6, note: 'How much energy would still be needed from the grid after sharing.' },
  { id: 'local-sharing', title: 'Estimated local sharing', color: '#278052', note: 'How much surplus other sites could use in the same 15 minutes.' },
] as const;
const metrics = [...energySources.slice(0, 2), ...balanceSeries, energySources[2]];
type SourceMetric = typeof energySources[number]['id'];
type Metric = typeof metrics[number]['id'];

interface GridBalancePoint {
  timestamp: string;
  grid_import_kwh?: number | null;
  grid_export_kwh?: number | null;
  external_demand_kwh?: number | null;
  estimated_shared_kwh: number | null;
  reporting_sites: number;
  expected_sites: number;
  generated: boolean;
}

interface SensorEvidence {
  channel_id: string;
  complete_slots: number;
  expected_slots: number;
  received: boolean;
  filled: boolean;
  recovery_status?: 'redistributed_energy' | 'unresolved_energy' | null;
}

export interface CommunityEnergySeries {
  metric?: SourceMetric;
  sources: {
    site_id: string;
    asset_id?: string | null;
    channel_id: string | null;
    site_name?: string | null;
    asset_name?: string | null;
    channel_name?: string | null;
    status: 'linked' | 'ambiguous' | 'unbound';
  }[];
  points: (MeasurementPoint & {
    observed_subtotal_kwh: number | null;
    contributor_ids: string[];
    generated_contributor_ids?: string[];
    sensor_evidence?: SensorEvidence[] | null;
  })[];
}

type CollectorState = {
  state: 'missing' | 'unverified' | 'receiving' | 'pending';
  checked_until: string;
  shared_since?: string | null;
};

export function collectorNotices(health: Record<string, CollectorState> | undefined, names: Record<string,string> = {}, now = Date.now()) {
  const groups = { shared: [] as string[], missing: [] as string[], unverified: [] as string[] };
  let at = 0;
  for (const [site, item] of Object.entries(health || {})) {
    const checked = Date.parse(item.checked_until);
    if (!Number.isFinite(checked) || checked > now || now - checked > 300000) continue;
    if (item.state !== 'unverified' && item.state !== 'missing') continue;
    const group = item.state === 'missing' && item.shared_since ? 'shared' : item.state;
    groups[group].push(names[site] || site);
    at = Math.max(at, checked);
  }
  if (!at) return [];
  const time = new Date(at).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit',timeZone:'Europe/Lisbon'});
  return [
    'Collector check at ' + time + ' Lisbon time',
    groups.shared.length ? 'Simultaneous input loss at ' + groups.shared.sort().join(', ') : '',
    groups.missing.length ? 'No recent input at ' + groups.missing.sort().join(', ') : '',
    groups.unverified.length ? 'Archive unverified at ' + groups.unverified.sort().join(', ') : '',
  ].filter(Boolean);
}

type SensorReportingSeries = Pick<CommunityEnergySeries, 'metric' | 'sources'> & {
  input_health?: Record<string, CollectorState>;
  points: {
    timestamp: string;
    sensor_issues?: SensorEvidence[];
    sensor_evidence?: SensorEvidence[] | null;
    contributor_ids?: string[];
    generated_contributor_ids?: string[];
    generated?: boolean | null;
  }[];
};

export function communityEnergyPoints(metric: SourceMetric, { points, sources }: CommunityEnergySeries) {
  const sites = new Map<string, (string | null)[]>();
  for (const source of sources) {
    const channels = sites.get(source.site_id) ?? [];
    channels.push(source.status === 'linked' ? source.channel_id : null);
    sites.set(source.site_id, channels);
  }
  return points.map(({ contributor_ids, observed_subtotal_kwh, ...point }): MeasurementPoint => {
    const present = new Set(contributor_ids);
    const reporting = [...sites.values()].filter(channels => channels.every(id => id !== null && present.has(id))).length;
    return {
      ...point, id: metric + ':' + point.id, channelId: metric,
      value: point.value ?? observed_subtotal_kwh,
      siteCoverage: { reporting, expected: sites.size, subtotal: point.value == null && observed_subtotal_kwh != null },
    };
  });
}

export function communityBalancePoints(rows: GridBalancePoint[]): MeasurementPoint[] {
  return rows.flatMap(row => [
    { channelId: 'grid-import', value: row.grid_import_kwh },
    { channelId: 'grid-export', value: row.grid_export_kwh },
    { channelId: 'external-demand', value: row.external_demand_kwh },
    { channelId: 'local-sharing', value: row.estimated_shared_kwh },
  ].flatMap(({ channelId, value }) => value === undefined ? [] : [{
    channelId, value, id: channelId + ':' + row.timestamp, timestamp: row.timestamp, generated: row.generated,
    siteCoverage: {
      reporting: row.reporting_sites,
      expected: row.expected_sites,
      subtotal: value !== null && row.reporting_sites < row.expected_sites,
    },
  }]));
}

const channelSeries = [
  { id: 'reporting-channels', title: 'Channels reporting', color: '#34806b', unit: 'count', curve: 'stepAfter' as const, breakAtZero: true },
  { id: 'incomplete', title: 'Incomplete channels', color: '#bd8b30', unit: 'count' },
  { id: 'missing', title: 'Missing channels', color: '#bd6459', unit: 'count' },
];
const sensorStatus = { incomplete: 'Incomplete', missing: 'Missing', unverified: 'Unverified', unresolved: 'Needs review' };
type SensorStatus = keyof typeof sensorStatus;

type SensorSource = {
  id: string;
  site: string;
  asset?: string | null;
  name: string;
};
type SensorIssue = SensorSource & { status: SensorStatus; evidence?: SensorEvidence };
type SensorPoint = MeasurementPoint & { issues: SensorIssue[]; monitoredChannels: number };

export function communitySensorPoints(responses: SensorReportingSeries[], siteNames: Record<string, string> = {}) {
  const eligible = new Map<string, SensorSource>();
  for (const response of responses) for (const source of response.sources) {
    if (source.status !== 'linked' || !source.channel_id) continue;
    const metricTitle = energySources.find(metric => metric.id === response.metric)?.title.replace('Total ', '');
    eligible.set(source.channel_id, {
      id: source.channel_id,
      site: source.site_name || siteNames[source.site_id] || 'Site ' + source.site_id.slice(0, 8),
      asset: source.asset_name,
      name: metricTitle || source.channel_name || 'Energy measurement',
    });
  }
  const reviewSites = new Set<string>();
  if (!eligible.size) return { points: [], hasUnverifiedIntervals: false, reviewSites: [] };
  const byTimestamp = new Map<string, Map<string, SensorEvidence | 'complete' | 'missing'>>();
  for (const { points, sources } of responses) {
    const mapped = sources.flatMap(source => source.status === 'linked' && source.channel_id ? [source.channel_id] : []);
    for (const point of points) {
      const interval = byTimestamp.get(point.timestamp) ?? new Map();
      byTimestamp.set(point.timestamp, interval);
      if (point.sensor_issues) {
        const issues = new Map(point.sensor_issues.map(entry => [entry.channel_id, entry]));
        for (const id of mapped) interval.set(id, issues.get(id) ?? 'complete');
      } else if (point.sensor_evidence) {
        const evidence = new Map(point.sensor_evidence.map(entry => [entry.channel_id, entry]));
        for (const id of mapped) interval.set(id, evidence.get(id) ?? 'missing');
      } else if (point.generated_contributor_ids || point.generated === false) {
        const generated = new Set(point.generated_contributor_ids);
        for (const id of point.contributor_ids ?? []) if (!generated.has(id) && !interval.has(id)) interval.set(id, 'complete');
      }
    }
  }
  const sources = [...eligible.values()].sort((a, b) => a.site.localeCompare(b.site, 'en', { numeric: true }) || a.name.localeCompare(b.name));
  let hasUnverifiedIntervals = false;
  const points: SensorPoint[] = [...byTimestamp].map(([timestamp, interval]) => {
    const issues = sources.flatMap((source): SensorIssue[] => {
      const entry = interval.get(source.id);
      const evidence = typeof entry === 'object' ? entry : undefined;
      if (evidence?.recovery_status === 'unresolved_energy') {
        reviewSites.add(source.site);
        return [{ ...source, status: 'unresolved', evidence }];
      }
      if (entry === 'complete' || (evidence && evidence.complete_slots === evidence.expected_slots)) return [];
      const status = !entry ? 'unverified' : evidence?.received ? 'incomplete' : 'missing';
      if (status === 'unverified') hasUnverifiedIntervals = true;
      return [{ ...source, status, evidence }];
    });
    return {
      id: 'reporting-channels:' + timestamp, channelId: 'reporting-channels',
      timestamp, value: eligible.size - issues.length,
      issues, monitoredChannels: eligible.size,
    };
  });
  return { points, hasUnverifiedIntervals, reviewSites: [...reviewSites].sort() };
}

function withSensorIncidents(point: SensorPoint): MeasurementPoint[] {
  return [point, ...['incomplete', 'missing'].map(status => ({
    id: status + ':' + point.timestamp, timestamp: point.timestamp, channelId: status,
    value: point.issues.some(issue => issue.status === 'unverified') && !point.issues.some(issue => issue.status === status)
      ? null : point.issues.filter(issue => issue.status === status || (status === 'incomplete' && issue.status === 'unresolved')).length,
  }))];
}

const hour = 3_600_000;
function useCommunityMeasurements(communityId: string, sensors: boolean, read: typeof readJson, siteNames?: Record<string, string>) {
  return useCallback(async (path: string, signal: AbortSignal) => {
    const params = new URL(path, 'http://console.local').searchParams;
    const latest = path === '/latest';
    const end = latest ? Date.now() : Date.parse(params.get('until_ts')!);
    const start = latest ? end - 24 * hour : Date.parse(params.get('from_ts')!);
    const { from, until, bucket } = communityEnergyWindow({ start, end }, sensors);
    if (from >= until) return { points: [] };
    const query = communityWindowQuery({ from, until, bucket });
    const base = communityEnergyBase(communityId);
    const errors: string[] = [];
    const source = (id: SourceMetric) => read<CommunityEnergySeries>(base + id + '/series?' + query, signal);
    const sources = async (ids: readonly SourceMetric[]) => {
      const responses = await Promise.allSettled(ids.map(source));
      signal.throwIfAborted();
      return responses.flatMap((response, index) => {
        const metric = ids[index];
        if (response.status === 'fulfilled') return [{ ...response.value, metric }];
        const label = energySources.find(entry => entry.id === metric)?.title || metric;
        errors.push(label + ' unavailable');
        return [];
      });
    };
    let points: MeasurementPoint[];
    let previewUntil: number | undefined;
    if (sensors) {
      const available = await read<SensorReportingSeries[]>(base + 'sensor-reporting/series?' + query, signal)
        .catch(error => {
          signal.throwIfAborted();
          if (!/\((404|422)\)/.test((error as Error).message)) throw error;
          query.set('include_sensor_evidence', 'true');
          return sources(energySources.map(({ id }) => id));
        });
      if (!available.length) throw new Error(errors.join(' · '));
      if (errors.length) errors.unshift('Counts cover available sources only.');
      const reporting = communitySensorPoints(available, siteNames);
      if (Math.abs(Date.now() - end) <= 300000) {
        const grid: SensorReportingSeries | undefined = available.find(item => item.metric === 'grid-import');
        const names = Object.fromEntries((grid?.sources ?? []).flatMap(row => row.site_name ? [[row.site_id, row.site_name]] : []));
        errors.push(...collectorNotices(grid?.input_health, {...names, ...siteNames}));
      }
      if (reporting.reviewSites.length) errors.push(`Unusual energy readings at ${reporting.reviewSites.join(', ')} could not be recovered automatically. Select an interval for details.`);
      if (reporting.hasUnverifiedIntervals) errors.push('Some channels could not be verified. The line counts only channels with complete readings.');
      points = reporting.points.flatMap(withSensorIncidents);
    } else {
      const preview = params.has('live') && liveQuarter(end, until, bucket);
      const [solar, balance, recentGrid, recentSolar] = await Promise.all([
        sources(['solar-generation']),
        read<{ points: GridBalancePoint[] }>(base + 'grid-balance/series?' + query, signal).catch(() => null),
        preview ? read<{points: GridBalancePoint[]}>(base + 'grid-balance/series?' + preview.query, signal).catch(() => null) : null,
        preview ? read<CommunityEnergySeries>(base + 'solar-generation/series?' + preview.query, signal).catch(() => null) : null,
      ]);
      signal.throwIfAborted();
      const hasMatchedFlows = balance?.points.some(point => point.grid_import_kwh !== undefined);
      const legacy = hasMatchedFlows ? [] : await sources(['grid-import', 'grid-export']);
      if (!balance && !solar.length && !legacy.length) throw new Error(errors.join(' · '));
      if (!balance) errors.push('Grid demand and local sharing are unavailable.');
      points = [...communityBalancePoints(balance?.points ?? []),
        ...[...solar, ...legacy].flatMap(data => communityEnergyPoints(data.metric, data))];
      if (preview) {
        const readings = [
          ...communityBalancePoints(recentGrid?.points ?? []),
          ...(recentSolar ? communityEnergyPoints('solar-generation', recentSolar) : []),
        ].filter(p => Date.parse(p.timestamp) === preview.until);
        if (readings.some(p => p.value != null)) {
          previewUntil = preview.until;
          points.push(...readings.map(p => ({...p, id: 'preview:' + p.id})));
        }
        if (!recentGrid || !recentSolar) errors.push('Some live estimates are unavailable. Closed intervals are shown where available.');
      }
    }
    points.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    if (latest) {
      const observed = points.filter(point => point.value != null);
      return { points: [], point: observed[observed.length - 1] };
    }
    return { points, bucket_seconds: bucket, errors, previewUntil };
  }, [communityId, read, sensors, siteNames]);
}

export function CommunityEnergy({ communityId, read = readJson, clearCache }: { communityId: string; read?: typeof readJson; clearCache?: () => void }) {
  const [visible, setVisible] = useState<Metric[]>(['external-demand', 'local-sharing', 'solar-generation']);
  const series = useMemo(() => metrics.filter(metric => visible.includes(metric.id)).map(metric => ({
    ...metric, unit: 'kWh', expectedSeconds: 900,
  })), [visible]);
  const request = useCommunityMeasurements(communityId, false, read);
  return <section className="surface chart-section">
    <div className="telemetry-series-legend" role="group" aria-label="Visible measurements">
      {metrics.map(metric => <button key={metric.id} type="button" aria-pressed={visible.includes(metric.id)} title={metric.note}
        onClick={() => setVisible(ids => ids.includes(metric.id) ? ids.filter(id => id !== metric.id) : [...ids, metric.id])}>
        <i style={{ background: metric.color }} />{metric.title}
      </button>)}
    </div>
    <MeasurementChart title="Community energy" series={series} compactHeader shaded startLive markLastReading liveEndpoint="/series?live=1" onRefresh={clearCache}
      liveRefreshSeconds={60} initialDurationMs={24 * hour} incremental={false} expectedSeconds={900}
      queryKey={communityId} request={request} endpoint="/series" latestEndpoint="/latest" />
  </section>;
}

function renderSensorDetail({ points, bucket_seconds }: MeasurementSeries, timestamp: number) {
  const point = points.find(row => row.channelId === 'reporting-channels' && Date.parse(row.timestamp) === timestamp) as SensorPoint | undefined;
  if (!point) return null;
  const { issues } = point;
  const format = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  return <section className="telemetry-sensor-detail" aria-label="Selected sensor interval" aria-live="polite">
    <header>
      <h3>{point.value} of {point.monitoredChannels} channels reporting</h3>
      <small>{format.formatRange(timestamp - (bucket_seconds ?? 900) * 1000, timestamp)}</small>
    </header>
    {!!issues.length && <ul>{issues.map(sensor => <li key={sensor.id}>
      <div><strong>{sensor.site}</strong><span>{[sensor.asset, sensor.name].filter(Boolean).join(' · ')}</span></div>
      <div className="telemetry-sensor-status">
        <strong data-status={sensor.status}>{sensorStatus[sensor.status]}</strong>
        {sensor.status === 'incomplete' && sensor.evidence && <small>{sensor.evidence.complete_slots} of {sensor.evidence.expected_slots} complete readings</small>}
        {sensor.status === 'missing' && <small>No measured readings</small>}
        {sensor.status === 'unresolved' && <small>Energy spike excluded from datasets pending review</small>}
        {sensor.evidence?.recovery_status === 'redistributed_energy' && <small>Energy estimated across a gap in readings</small>}
        {sensor.evidence?.filled && !sensor.evidence.recovery_status && <small>Values filled by Percepta</small>}
      </div>
    </li>)}</ul>}
  </section>;
}

const sensorIntervals = { renderDetail: renderSensorDetail, barSeries: ['incomplete', 'missing'] };

export function CommunitySensors({ communityId, siteNames, read = readJson, clearCache }: { communityId: string; siteNames?: Record<string, string>; read?: typeof readJson; clearCache?: () => void }) {
  const request = useCommunityMeasurements(communityId, true, read, siteNames);
  return <section className="surface chart-section">
    <div className="telemetry-series-legend telemetry-sensor-legend" role="group" aria-label="Energy sensor channels">
      {channelSeries.map(series => <span key={series.id}><i className={series.id === 'reporting-channels' ? 'reporting-series-key' : ''} style={{ color: series.color }} />{series.title}</span>)}
    </div>
    <MeasurementChart title="Sensor reporting" series={channelSeries} compactHeader inspectIntervals={sensorIntervals} startLive markLastReading onRefresh={clearCache}
      liveRefreshSeconds={60} initialDurationMs={24 * hour} incremental={false} expectedSeconds={900}
      queryKey={communityId + ':sensors'} request={request} endpoint="/series" latestEndpoint="/latest" />
  </section>;
}
