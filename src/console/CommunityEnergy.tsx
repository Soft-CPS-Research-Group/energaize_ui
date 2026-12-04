import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { readJson } from './readJson';
import { deferredView } from '../components/ui/deferredView';
import type { MeasurementPoint, MeasurementSeries, SiteCoverage, TimeWindow } from './measurementData';

const MeasurementChart = deferredView(
  () => import('./MeasurementChart').then(module => module.MeasurementChart),
  <div className="rec-chart-pending" role="status">
    <span className="entry-vehicle" aria-hidden="true" />
    Loading measurements…
  </div>,
);

const energySources = [
  { id: 'grid-import', title: 'Total grid import', color: '#566f9d', showArea: false, strokeWidth: 1.5, note: 'Energy drawn from the grid by the sites included in this interval.' },
  { id: 'grid-export', title: 'Total grid export', color: '#a34578', showArea: false, strokeWidth: 1.5, note: 'Energy sent to the grid by the sites included in this interval.' },
  { id: 'solar-generation', title: 'Solar production', color: '#ac741e', showArea: true, note: 'Total solar energy from reporting sites, shown on its own scale.' },
] as const;
const balanceSeries = [
  { id: 'external-demand', title: 'Grid demand after sharing', color: '#167779', strokeWidth: 2.6, note: 'Estimated energy still needed from the grid if sites shared their surplus.' },
  { id: 'local-sharing', title: 'Estimated local sharing', color: '#278052', note: 'Potential exchange between sites with surplus and sites with demand in the same 15-minute interval.' },
] as const;
const metrics = [...energySources, ...balanceSeries];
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
    reason?: string | null;
    status: 'linked' | 'ambiguous' | 'unbound';
  }[];
  points: (MeasurementPoint & {
    observed_subtotal_kwh: number | null;
    contributor_ids: string[];
    generated_contributor_ids?: string[];
    sensor_evidence?: SensorEvidence[] | null;
  })[];
}

type SensorReportingSeries = Pick<CommunityEnergySeries, 'metric' | 'sources'> & {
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
  const unresolvedSiteIds = [...sites].filter(([, channels]) => channels.includes(null)).map(([id]) => id);
  return points.map(({ contributor_ids, observed_subtotal_kwh, ...point }): MeasurementPoint => {
    const present = new Set(contributor_ids);
    const missingSiteIds = [...sites].filter(([, channels]) => channels.some(id => id === null || !present.has(id))).map(([id]) => id);
    return {
      ...point, id: metric + ':' + point.id, channelId: metric,
      value: point.value ?? observed_subtotal_kwh,
      siteCoverage: { reporting: sites.size - missingSiteIds.length, expected: sites.size, subtotal: point.value == null && observed_subtotal_kwh != null,
        missingSiteIds, unresolvedSiteIds },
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
  { id: 'incomplete', title: 'Incomplete readings', color: '#bd8b30', unit: 'count' },
  { id: 'missing', title: 'Missing readings', color: '#bd6459', unit: 'count' },
];
const sensorStatus = { incomplete: 'Incomplete', missing: 'Missing', unverified: 'Unverified' };
type SensorStatus = keyof typeof sensorStatus;

type SensorSource = {
  id: string;
  siteId: string;
  site: string;
  asset?: string | null;
  name: string;
};
type SensorIssue = SensorSource & { status: SensorStatus; evidence?: SensorEvidence };
type SensorPoint = MeasurementPoint & { issues: SensorIssue[]; monitoredChannels: number };
type SensorSetup = { id: string; name: string; measurements: { id: string; label: string; reason: string }[] };
type SensorScope = { monitoredChannels: number; sitesNeedingSetup: SensorSetup[]; partial?: boolean };
type SensorView = { sites: CoverageSite[]; onScope: (scope: SensorScope) => void };
const sensorMetricLabels = { 'grid-import': 'Grid import', 'grid-export': 'Grid export', 'solar-generation': 'Solar production' };
const setupReasons = new Map([
  ['no_main_meter', 'Primary grid meter missing'],
  ['multiple_main_meters', 'Multiple primary grid meters'],
  ['no_eligible_channel', 'No eligible channel linked'],
  ['multiple_channels', 'Multiple eligible channels'],
  ['duplicate_binding', 'Same source linked more than once'],
]);

export function communitySensorPoints(responses: SensorReportingSeries[], sites: CoverageSite[] = []) {
  const eligible = new Map<string, SensorSource>();
  const knownSites = new Map(sites.map(site => [site.id, site]));
  const setup = new Map<string, SensorSetup>();
  for (const response of responses) for (const source of response.sources) {
    const metricTitle = response.metric && sensorMetricLabels[response.metric];
    const site = knownSites.get(source.site_id);
    const name = source.site_name || site?.name || 'Site ' + source.site_id.slice(0, 8);
    if (source.status !== 'linked' || !source.channel_id) {
      if (response.metric === 'grid-export' && source.status === 'unbound' && site?.zeroExport) continue;
      const entry = setup.get(source.site_id) ?? { id: source.site_id, name, measurements: [] };
      entry.measurements.push({
        id: [response.metric, source.asset_id, source.channel_id].join(':'),
        label: [metricTitle || 'Energy measurement', source.asset_name].filter(Boolean).join(' · '),
        reason: setupReasons.get(source.reason || '') ?? (source.status === 'ambiguous' ? 'Source selection needs review' : 'Source not linked'),
      });
      setup.set(source.site_id, entry);
      continue;
    }
    eligible.set(source.channel_id, {
      id: source.channel_id,
      siteId: source.site_id,
      site: name,
      asset: source.asset_name,
      name: metricTitle || source.channel_name || 'Energy measurement',
    });
  }
  const scope: SensorScope = {
    monitoredChannels: eligible.size,
    sitesNeedingSetup: [...setup.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
  };
  if (!eligible.size) return { points: [], hasUnverifiedIntervals: false, scope };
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
      if (entry === 'complete' || (entry && entry !== 'missing' && entry.complete_slots === entry.expected_slots)) return [];
      const evidence = entry && entry !== 'missing' ? entry : undefined;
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
  return { points, hasUnverifiedIntervals, scope };
}

function withSensorIncidents(point: SensorPoint): MeasurementPoint[] {
  return [point, ...['incomplete', 'missing'].map(status => ({
    id: status + ':' + point.timestamp, timestamp: point.timestamp, channelId: status,
    value: point.issues.some(issue => issue.status === 'unverified') && !point.issues.some(issue => issue.status === status)
      ? null : point.issues.filter(issue => issue.status === status).length,
  }))];
}

const hour = 3_600_000;
export function communityEnergyWindow({ start, end }: TimeWindow, sensors = false) {
  const duration = end - start;
  const bucket = sensors
    ? duration <= 6 * hour ? 900 : duration <= 24 * hour ? 3600 : duration <= 7 * 24 * hour ? 21600 : 86400
    : duration <= 24 * hour ? 900 : duration <= 7 * 24 * hour ? 3600 : 86400;
  const width = bucket * 1000;
  const from = Math.ceil(start / width) * width;
  const until = Math.floor(end / width) * width;
  return { from, until, bucket };
}

const communityEnergyBase = (communityId: string) =>
  '/telemetry-api/api/measurements/communities/' + encodeURIComponent(communityId) + '/energy/';

function communityWindowQuery({ from, until, bucket }: ReturnType<typeof communityEnergyWindow>) {
  return new URLSearchParams({
    from_ts: new Date(from).toISOString(),
    until_ts: new Date(until).toISOString(),
    bucket_seconds: String(bucket),
  });
}

export function recentCommunitySensorPath(communityId: string, now = Date.now()) {
  const window = communityEnergyWindow({ start: now - 24 * hour, end: now }, true);
  return communityEnergyBase(communityId) + 'sensor-reporting/series?' + communityWindowQuery(window);
}

function useCommunityMeasurements(communityId: string, read: typeof readJson, sensors?: SensorView) {
  return useCallback(async (path: string, signal: AbortSignal) => {
    const params = new URL(path, 'http://console.local').searchParams;
    const latest = path === '/latest';
    const end = latest ? Date.now() : Date.parse(params.get('until_ts')!);
    const start = latest ? end - 24 * hour : Date.parse(params.get('from_ts')!);
    const { from, until, bucket } = communityEnergyWindow({ start, end }, !!sensors);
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
    if (sensors) {
      const available = await read<SensorReportingSeries[]>(base + 'sensor-reporting/series?' + query, signal)
        .catch(error => {
          signal.throwIfAborted();
          if (!/\((404|422)\)/.test((error as Error).message)) throw error;
          query.set('include_sensor_evidence', 'true');
          return sources(energySources.map(({ id }) => id));
        });
      if (!available.length) throw new Error(errors.join(' · ') || 'No sensor source catalogue was returned.');
      if (errors.length) errors.unshift('Counts cover available sources only.');
      const reporting = communitySensorPoints(available, sensors.sites);
      if (!latest) sensors.onScope({ ...reporting.scope, partial: !!errors.length || available.length < energySources.length });
      if (reporting.hasUnverifiedIntervals) errors.push('Some channels could not be verified. The line counts only channels with complete readings.');
      points = reporting.points.flatMap(withSensorIncidents);
    } else {
      const [solar, balance] = await Promise.all([
        sources(['solar-generation']),
        read<{ points: GridBalancePoint[] }>(base + 'grid-balance/series?' + query, signal).catch(() => null),
      ]);
      signal.throwIfAborted();
      const hasMatchedFlows = balance?.points.some(point => point.grid_import_kwh !== undefined);
      const legacy = hasMatchedFlows ? [] : await sources(['grid-import', 'grid-export']);
      if (!balance && !solar.length && !legacy.length) throw new Error(errors.join(' · '));
      if (!balance) errors.push('Grid demand and local sharing are unavailable.');
      points = [...communityBalancePoints(balance?.points ?? []),
        ...[...solar, ...legacy].flatMap(data => communityEnergyPoints(data.metric, data))];
    }
    points.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    if (latest) {
      const observed = points.filter(point => point.value != null);
      return { points: [], point: observed[observed.length - 1] };
    }
    return { points, bucket_seconds: bucket, errors };
  }, [communityId, read, sensors]);
}

interface CoverageSite { id: string; name: string; zeroExport?: boolean }
type CoverageDestination = 'issues' | 'sensors';

export function gridCoverageEvidence(incoming: CommunityEnergySeries, outgoing: CommunityEnergySeries, at: number, sites: CoverageSite[]) {
  const assumedZero = new Set(sites.filter(site => site.zeroExport).map(site => site.id));
  const contributorIds = (series: CommunityEnergySeries) => new Set(series.points.find(point => Date.parse(point.timestamp) === at)?.contributor_ids);
  const imports = contributorIds(incoming), exports = contributorIds(outgoing);
  const exportSources = new Map(outgoing.sources.map(source => [source.site_id, source]));
  return incoming.sources.flatMap(source => {
    const exportSource = exportSources.get(source.site_id);
    const importLinked = source.status === 'linked' && !!source.channel_id;
    const exportLinked = exportSource?.status === 'linked' && !!exportSource.channel_id;
    const zeroExport = exportSource?.status === 'unbound' && assumedZero.has(source.site_id);
    const shared = !!source.channel_id && source.channel_id === exportSource?.channel_id;
    const notes = [
      importLinked ? imports.has(source.channel_id!) ? '' : 'Import readings incomplete or missing' : 'Import source unresolved',
      exportLinked ? exports.has(exportSource.channel_id!) ? '' : 'Export readings incomplete or missing' : zeroExport ? '' : 'Export source unresolved',
      shared ? 'Same channel configured for import and export' : '',
    ].filter(Boolean);
    const unresolved = !importLinked || !exportLinked && !zeroExport || shared;
    return notes.length ? [{ id: source.site_id, name: source.site_name, notes, unresolved }] : [];
  });
}

function IntervalCoverage({ communityId, sites, at, bucket, coverages, read, onSite }: {
  communityId: string; sites: CoverageSite[]; at: number; bucket: number;
  coverages: { label: string; coverage: SiteCoverage }[]; read: typeof readJson; onSite: (id: string, view: CoverageDestination) => void;
}) {
  const [detail, setDetail] = useState<{ evidence?: ReturnType<typeof gridCoverageEvidence>; error?: true }>();
  const needsGridEvidence = coverages.some(({ coverage }) => coverage.reporting < coverage.expected && !coverage.missingSiteIds);
  useEffect(() => {
    if (!needsGridEvidence) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    const query = communityWindowQuery({ from: at - bucket * 1000, until: at, bucket });
    const base = communityEnergyBase(communityId);
    const direction = (metric: SourceMetric) => read<CommunityEnergySeries>(base + metric + '/series?' + query, signal);
    void Promise.all([direction('grid-import'), direction('grid-export')]).then(([incoming, outgoing]) => {
      if (!controller.signal.aborted) setDetail({ evidence: gridCoverageEvidence(incoming, outgoing, at, sites) });
    }).catch(() => { if (!controller.signal.aborted) setDetail({ error: true }); });
    return () => controller.abort();
  }, [needsGridEvidence, communityId, at, bucket, sites, read]);
  const siteNames = new Map(sites.map(site => [site.id, site.name]));
  const time = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  return <section className="telemetry-sensor-detail telemetry-site-coverage" aria-label="Site coverage for selected interval">
    <header><h3>Site coverage</h3><small>{time.formatRange(at - bucket * 1000, at)}</small></header>
    {coverages.map(({ label, coverage }) => {
      const missing = coverage.expected - coverage.reporting;
      const evidence = coverage.missingSiteIds?.map(id => {
        const unresolved = coverage.unresolvedSiteIds?.includes(id) ?? false;
        return { id, name: undefined, unresolved, notes: [unresolved ? 'Source unresolved' : 'Readings incomplete or missing'] };
      }) ?? detail?.evidence;
      return <div key={label} className="telemetry-coverage-group">
        <strong>{label}</strong> <span>{coverage.reporting} of {coverage.expected} sites reporting</span>
        {missing > 0 && <div aria-live="polite">
          {!evidence ? <small>{detail?.error ? 'Site details could not be loaded.' : 'Checking which sites were missing…'}</small> : <>
            {!coverage.missingSiteIds && evidence.length !== missing && <small>The grid total excludes {missing} {missing === 1 ? 'site' : 'sites'}. The available channel evidence {evidence.length ? 'is listed below' : 'does not identify them'}.</small>}
            {!!evidence.length && <ul>{[...evidence].sort((a, b) => (a.name || siteNames.get(a.id) || a.id).localeCompare(b.name || siteNames.get(b.id) || b.id, 'en', { numeric: true })).map(site => <li key={site.id}>
              <button type="button" className="btn text" title={site.unresolved ? 'Review measurement sources' : 'Open current reading issues'}
                onClick={() => onSite(site.id, site.unresolved ? 'sensors' : 'issues')}>{site.name || siteNames.get(site.id) || 'Site ' + site.id.slice(0, 8)}</button>
              {!!site.notes.length && <small>{site.notes.join(' · ')}</small>}
            </li>)}</ul>}
          </>}
        </div>}
      </div>;
    })}
  </section>;
}

export function CommunityEnergy({ communityId, sites, read = readJson, clearCache, onSite }: {
  communityId: string; sites?: CoverageSite[]; read?: typeof readJson; clearCache?: () => void; onSite: (id: string, view: CoverageDestination) => void;
}) {
  const [visible, setVisible] = useState<Metric[]>(['grid-import', 'grid-export', 'solar-generation']);
  const series = useMemo(() => metrics.filter(metric => visible.includes(metric.id)).map(metric => {
    const solar = metric.id === 'solar-generation';
    return {
      ...metric, unit: 'kWh', expectedSeconds: 900,
      pairedAxis: solar ? 'secondary' as const : 'primary' as const,
      axisGroup: solar ? 'community-solar' : 'community-grid',
      axisLabel: solar ? 'Solar (kWh)' : 'Grid & sharing (kWh)',
    };
  }), [visible]);
  const request = useCommunityMeasurements(communityId, read);
  const inspectIntervals = useMemo(() => ({
    allowZoom: true,
    buttonLabel: 'Site coverage',
    renderDetail(result: MeasurementSeries, timestamp: number) {
      if (!sites) return <p role="status">Site coverage is waiting for the site inventory.</p>;
      const rows = result.points.filter(point => Date.parse(point.timestamp) === timestamp && point.siteCoverage && visible.includes(point.channelId as Metric));
      const coverages = rows.flatMap(point => {
        const coverage = point.siteCoverage!;
        const label = coverage.missingSiteIds ? metrics.find(metric => metric.id === point.channelId)?.title : 'Grid balance';
        return label ? [{ label, coverage }] : [];
      }).filter((entry, index, list) => list.findIndex(item => item.label === entry.label) === index);
      const bucket = result.bucket_seconds || 900;
      return <IntervalCoverage key={timestamp + ':' + bucket} at={timestamp} bucket={bucket} coverages={coverages}
        communityId={communityId} sites={sites} read={read} onSite={onSite}/>;
    },
  }), [visible, sites, communityId, read, onSite]);
  return <section className="surface chart-section">
    <div className="telemetry-series-legend" role="group" aria-label="Visible measurements">
      {metrics.map(metric => <button key={metric.id} type="button" aria-pressed={visible.includes(metric.id)} title={metric.note}
        onClick={() => setVisible(ids => ids.includes(metric.id) ? ids.filter(id => id !== metric.id) : [...ids, metric.id])}>
        <i style={{ background: metric.color }} />{metric.title}
      </button>)}
    </div>
    <MeasurementChart title="Community energy" series={series} compactHeader shaded startLive markLastReading inspectIntervals={inspectIntervals} onRefresh={clearCache}
      liveRefreshSeconds={60} initialDurationMs={24 * hour} incremental={false} expectedSeconds={900}
      queryKey={communityId} request={request} endpoint="/series" latestEndpoint="/latest" />
  </section>;
}

function renderSensorDetail({ points, bucket_seconds }: MeasurementSeries, timestamp: number, onSite: (id: string, view: CoverageDestination) => void) {
  const point = points.find(row => row.channelId === 'reporting-channels' && Date.parse(row.timestamp) === timestamp) as SensorPoint | undefined;
  if (!point) return null;
  const { issues } = point;
  const format = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  return <section className="telemetry-sensor-detail" aria-label="Selected sensor interval" aria-live="polite">
    <header>
      <h3>{point.value} of {point.monitoredChannels} monitored channels reporting</h3>
      <small>{format.formatRange(timestamp - (bucket_seconds ?? 900) * 1000, timestamp)}</small>
    </header>
    {!!issues.length && <ul>{issues.map(sensor => <li key={sensor.id}>
      <div><button type="button" className="btn text" onClick={() => onSite(sensor.siteId, 'issues')} title="Open current reading issues">{sensor.site}</button>
        <span>{[sensor.asset, sensor.name].filter(Boolean).join(' · ')}</span></div>
      <div className="telemetry-sensor-status">
        <strong data-status={sensor.status}>{sensorStatus[sensor.status]}</strong>
        {sensor.status === 'incomplete' && sensor.evidence && <small>{sensor.evidence.complete_slots} of {sensor.evidence.expected_slots} complete readings</small>}
        {sensor.status === 'missing' && <small>No measured readings</small>}
        {sensor.evidence?.filled && <small>Values filled by Percepta</small>}
      </div>
    </li>)}</ul>}
  </section>;
}

export function CommunitySensors({ communityId, sites, read = readJson, clearCache, onSite }: {
  communityId: string; sites: CoverageSite[]; read?: typeof readJson; clearCache?: () => void;
  onSite: (id: string, view: CoverageDestination) => void;
}) {
  const [scope, setScope] = useState<SensorScope>();
  const view = useMemo(() => ({ sites, onScope: setScope }), [sites]);
  const request = useCommunityMeasurements(communityId, read, view);
  const sensorIntervals = useMemo(() => ({
    renderDetail: (result: MeasurementSeries, timestamp: number) => renderSensorDetail(result, timestamp, onSite),
    barSeries: ['incomplete', 'missing'],
  }), [onSite]);
  const setup = scope?.sitesNeedingSetup ?? [];
  return <section className="surface chart-section">
    {scope && <div className="telemetry-sensor-scope">
      <span>{scope.monitoredChannels} monitored energy {scope.monitoredChannels === 1 ? 'channel' : 'channels'}{scope.partial ? ' · partial source list' : ''}</span>
      {!!setup.length && <details>
        <summary>{setup.length} {setup.length === 1 ? 'site needs' : 'sites need'} setup <ChevronDown size={14} aria-hidden="true"/></summary>
        <div className="telemetry-sensor-detail telemetry-setup-list">
          <ul>{setup.map(site => <li key={site.id}>
            <button type="button" className="btn text" onClick={() => onSite(site.id, 'sensors')} title="Review measurement sources">{site.name}</button>
            <div>{site.measurements.map(measurement => <span key={measurement.id}>{measurement.label} · {measurement.reason}</span>)}</div>
          </li>)}</ul>
        </div>
      </details>}
    </div>}
    <div className="telemetry-series-legend telemetry-sensor-legend" role="group" aria-label="Energy sensor channels">
      {channelSeries.map(series => <span key={series.id}><i className={series.id === 'reporting-channels' ? 'reporting-series-key' : ''} style={{ color: series.color }} />{series.title}</span>)}
    </div>
    <MeasurementChart title="Sensor reporting" series={channelSeries} compactHeader inspectIntervals={sensorIntervals} startLive onRefresh={clearCache}
      liveRefreshSeconds={60} initialDurationMs={24 * hour} incremental={false} expectedSeconds={900}
      queryKey={communityId + ':sensors'} request={request} endpoint="/series" latestEndpoint="/latest" />
  </section>;
}
