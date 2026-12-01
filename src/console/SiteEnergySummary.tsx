import { useEffect, useState } from 'react';
import { readJson } from './DeploymentFlow';
import { incomplete, type MeasurementSeries, type TimeWindow } from './measurementData';

type Channel = { id: string; seconds: number };
type Inputs = { incoming?: Channel; outgoing?: Channel; zeroExport?: boolean; solar?: (Channel | null)[] };
type Reading = { values: Map<number, number>; expected: number };
type Energy = { value: number; partial: boolean; zeroExport?: boolean };
type Summary = { grid?: Energy; solar?: Energy; gridError?: boolean; solarError?: boolean };

async function measuredIntervals(read: typeof readJson, channel: Channel, range: TimeWindow, signal: AbortSignal, direction: 'import' | 'export' | 'solar'): Promise<Reading> {
  const step = channel.seconds * 1000;
  const expected = Math.floor(range.end / step) - Math.ceil((range.start + step) / step) + 1;
  const values = new Map<number, number>();
  const ambiguous = new Set<number>();
  if (expected <= 0) return { values, expected: 0 };
  const query = new URLSearchParams({
    from_ts: new Date(range.start + 1).toISOString(),
    until_ts: new Date(range.end + 1).toISOString(),
    limit: '1000',
  });
  const path = '/telemetry-api/api/measurements/capabilities/' + encodeURIComponent(channel.id) + '/series?';
  const seen = new Set<string>();
  let page: MeasurementSeries;
  do {
    page = await read<MeasurementSeries>(path + query, signal);
    if (page.unit && page.unit !== 'kWh') throw new Error('Unsupported energy unit');
    for (const point of page.points) {
      const end = Date.parse(point.timestamp), value = point.value;
      if (!Number.isFinite(end) || end % step !== 0 || end - step < range.start || end > range.end ||
        typeof value !== 'number' || !Number.isFinite(value) || (direction !== 'export' && value < 0) ||
        point.generated || incomplete(point) || point.source?.status === 'reused') continue;
      const magnitude = Math.abs(value);
      if (ambiguous.has(end)) continue;
      if (values.has(end) && values.get(end) !== magnitude) {
        values.delete(end);
        ambiguous.add(end);
      } else values.set(end, magnitude);
    }
    if ((page.truncated && !page.next_cursor) || (page.next_cursor && (seen.has(page.next_cursor) || seen.size >= 24))) throw new Error('Incomplete energy history');
    if (page.next_cursor) {
      seen.add(page.next_cursor);
      query.set('cursor', page.next_cursor);
    }
  } while (page.next_cursor);
  return { values, expected };
}

export async function readSiteEnergySummary(inputs: Inputs, range: TimeWindow, signal: AbortSignal, read = readJson): Promise<Summary> {
  const { incoming, outgoing, zeroExport, solar } = inputs;
  async function grid(): Promise<Energy | undefined> {
    if (!incoming || (outgoing ? outgoing.seconds !== incoming.seconds : !zeroExport)) return;
    const [imports, exports] = await Promise.all([
      measuredIntervals(read, incoming, range, signal, 'import'),
      outgoing && measuredIntervals(read, outgoing, range, signal, 'export'),
    ]);
    const paired = [...imports.values].filter(([end]) => !exports || exports.values.has(end));
    if (paired.length) return {
      value: paired.reduce((sum, [end, value]) => sum + value - (exports?.values.get(end) ?? 0), 0),
      partial: paired.length < imports.expected,
      zeroExport: !outgoing && zeroExport,
    };
  }
  async function production(): Promise<Energy | undefined> {
    const readings = await Promise.all((solar || []).map(source => source && measuredIntervals(read, source, range, signal, 'solar')));
    if (!readings.some(result => result && result.values.size)) return;
    return {
      value: readings.reduce((total, result) => total + (result ? [...result.values.values()].reduce((sum, value) => sum + value, 0) : 0), 0),
      partial: readings.some(result => !result || result.values.size < result.expected),
    };
  }
  const [net, pv] = await Promise.allSettled([grid(), production()]);
  signal.throwIfAborted();
  return {
    grid: net.status === 'fulfilled' ? net.value : undefined,
    solar: pv.status === 'fulfilled' ? pv.value : undefined,
    gridError: net.status === 'rejected',
    solarError: pv.status === 'rejected',
  };
}

export function SiteEnergySummary({ inputs, read = readJson }: { inputs: Inputs; read?: typeof readJson }) {
  const [summary, setSummary] = useState<Summary>();
  const { incoming, outgoing, zeroExport, solar } = inputs;
  useEffect(() => {
    const controller = new AbortController();
    const end = Math.floor(Date.now() / 60000) * 60000;
    const start = new Date(end);
    start.setHours(0, 0, 0, 0);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]);
    void readSiteEnergySummary(inputs, { start: +start, end }, signal, read).then(result => {
      if (!controller.signal.aborted) setSummary(result);
    }).catch(() => { if (!controller.signal.aborted) setSummary({ gridError: true, solarError: true }); });
    return () => controller.abort();
  }, [inputs, read]);
  const gridConfigured = !!incoming && (outgoing ? incoming.seconds === outgoing.seconds : !!zeroExport);
  const value = (energy: Energy) => Math.abs(energy.value).toLocaleString('en-GB', { maximumFractionDigits: 2 }) + ' kWh';
  const gridDirection = summary?.grid && (Math.abs(summary.grid.value) < .005 ? 'Balanced' : summary.grid.value > 0 ? 'Net import' : 'Net export');
  const render = (energy: Energy | undefined, configured: boolean, failed?: boolean, direction?: string, unavailable = 'Source not linked') => {
    if (!energy) return <small>{!configured ? unavailable : !summary ? 'Checking readings…' : failed ? 'Readings unavailable' : 'No measured intervals today'}</small>;
    const notes = [direction, energy.partial && 'Partial readings', energy.zeroExport && 'Export assumed zero'].filter(Boolean).join(' · ');
    return <><strong>{value(energy)}</strong>{notes && <small>{notes}</small>}</>;
  };
  return <dl className="ceramic-facts ceramic-energy-today" aria-label="Today's measured energy" aria-live="polite">
    <div><dt>Grid balance today</dt><dd>{render(summary?.grid, gridConfigured, summary?.gridError, gridDirection,
      incoming && outgoing ? 'Source intervals differ' : incoming ? 'Export source not linked' : 'Import source not linked')}</dd></div>
    {!!solar?.length && <div><dt>Solar today</dt><dd>{render(summary?.solar, solar.some(Boolean), summary?.solarError)}</dd></div>}
  </dl>;
}
