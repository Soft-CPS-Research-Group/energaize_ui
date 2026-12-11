import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { incomplete, type MeasurementPoint, type MeasurementSeries, type TimeWindow } from "./measurementData";
import { readJson } from "./readJson";

dayjs.extend(utc);
dayjs.extend(timezone);

export const todayMetrics = ["consumption", "production", "gridImport"] as const;
type Metric = typeof todayMetrics[number];

export interface TodayInput {
  id: string;
  unit: string;
  mode: "instantaneous" | "interval" | "cumulative";
  seconds?: number;
  sign: 1 | -1;
}

export interface HouseTodayScope {
  timezone?: string;
  metrics: Record<Metric, TodayInput[] | null>;
}

export interface TodayTotal {
  kwh: number;
  estimated: boolean;
  partial: boolean;
}

interface EnergyInterval {
  start: number;
  end: number;
  kwh: number;
  estimated: boolean;
}

const minute = 60_000;
const hour = 3_600_000;

export function todayWindow(siteTimezone?: string, now = Date.now()) {
  let zone = siteTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
  const end = Math.floor(now / minute) * minute;
  return { start: dayjs(end).tz(zone).startOf("day").valueOf(), end, zone };
}

function measured(point: MeasurementPoint): point is MeasurementPoint & { value: number } {
  return typeof point.value === "number" && Number.isFinite(point.value) && point.value >= 0 &&
    !point.generated && !incomplete(point) && point.source?.status !== "reused" &&
    !/invalid|missing|estimated|stale/i.test(point.quality || "");
}

function intervals(input: TodayInput, points: MeasurementPoint[]): EnergyInterval[] {
  const scale = input.unit === "W" || input.unit === "Wh" ? .001 : 1;
  const rows = [...new Map(points.map(point => [Date.parse(point.timestamp), point]))]
    .filter(([timestamp]) => Number.isFinite(timestamp)).sort(([a], [b]) => a - b);
  const values: EnergyInterval[] = [];
  for (const [index, [at, point]] of rows.entries()) {
    if (!measured(point)) continue;
    if (input.mode === "interval") {
      const start = Date.parse(point.period_start || ""), end = Date.parse(point.period_end || "");
      if (end > start) values.push({ start, end, kwh: point.value * scale, estimated: false });
      continue;
    }
    const previous = rows[index - 1];
    if (!previous || !measured(previous[1])) continue;
    const [start, before] = previous;
    if (input.mode === "cumulative") {
      if (point.value >= before.value) values.push({ start, end: at, kwh: (point.value - before.value) * scale, estimated: false });
    } else if (input.seconds && at - start <= input.seconds * 1_500) {
      values.push({ start, end: at, kwh: (before.value + point.value) * .5 * scale * (at - start) / hour, estimated: true });
    }
  }
  // Corrections and overlapping records must not count the same interval twice.
  values.sort((a, b) => a.start - b.start || b.end - a.end);
  let coveredUntil = -Infinity;
  return values.flatMap(interval => {
    const start = Math.max(interval.start, coveredUntil);
    if (start >= interval.end) return [];
    coveredUntil = interval.end;
    return [{ ...interval, start, kwh: interval.kwh * (interval.end - start) / (interval.end - interval.start) }];
  });
}

function sumTogether(inputs: TodayInput[], series: Map<string, EnergyInterval[]>, range: TimeWindow): TodayTotal | null {
  const streams = inputs.map(input => series.get(input.id) || []);
  const indexes = streams.map(() => 0);
  let kwh = 0, covered = 0, last = range.start, estimated = false;
  while (streams.every((stream, index) => indexes[index] < stream.length)) {
    const current = streams.map((stream, index) => stream[indexes[index]]);
    const earliestEnd = Math.min(...current.map(interval => interval.end));
    const start = Math.max(range.start, ...current.map(interval => interval.start));
    const end = Math.min(range.end, earliestEnd);
    if (end > start) {
      const duration = end - start;
      const energy = current.reduce((total, interval, index) =>
        total + inputs[index].sign * interval.kwh * duration / (interval.end - interval.start), 0);
      if (energy >= -0.001) {
        kwh += Math.max(0, energy);
        covered += duration;
        last = end;
        estimated ||= current.some(interval => interval.estimated || duration < interval.end - interval.start);
      }
    }
    current.forEach((interval, index) => { if (interval.end === earliestEnd) indexes[index]++; });
  }
  const lastInput = Math.min(range.end, Math.max(...streams.map(stream => stream.at(-1)?.end ?? range.start)));
  const partial = covered < last - range.start - 1_000 || last < lastInput - 1_000;
  return covered ? { kwh, estimated, partial } : null;
}

export function summarizeToday(scope: HouseTodayScope, range: TimeWindow, readings: Map<string, MeasurementPoint[]>) {
  const inputs = new Map(todayMetrics.flatMap(metric => scope.metrics[metric] || []).map(input => [input.id, input]));
  const series = new Map([...inputs].map(([id, input]) => [id, intervals(input, readings.get(id) || [])]));
  const totals = Object.fromEntries(todayMetrics.map(metric => {
    const metricInputs = scope.metrics[metric];
    return [metric, metricInputs?.length ? sumTogether(metricInputs, series, range) : null];
  })) as Record<Metric, TodayTotal | null>;
  let latest: number | null = null;
  for (const rows of readings.values()) {
    for (const point of rows) {
      const at = Date.parse(point.source?.at || point.timestamp);
      if (measured(point) && at >= range.start && at <= range.end && (latest === null || at > latest)) latest = at;
    }
  }
  return { totals, latest };
}

async function readChannel(input: TodayInput, range: TimeWindow, read: typeof readJson, signal: AbortSignal) {
  const query = new URLSearchParams({
    from_ts: new Date(range.start - Math.min(24 * hour, Math.max(hour, (input.seconds || 0) * 2_000))).toISOString(),
    until_ts: new Date(range.end).toISOString(),
    limit: "1000",
  });
  const points: MeasurementPoint[] = [];
  const seen = new Set<string>();
  const path = "/telemetry-api/api/measurements/capabilities/" + encodeURIComponent(input.id) + "/series";
  for (;;) {
    signal.throwIfAborted();
    const page = await read<MeasurementSeries>(path + "?" + query, signal);
    points.push(...page.points);
    if (!page.next_cursor) {
      if (page.truncated) throw new Error("Missing continuation for energy readings.");
      return points;
    }
    if (seen.has(page.next_cursor)) throw new Error("Repeated continuation for energy readings.");
    seen.add(page.next_cursor);
    query.set("cursor", page.next_cursor);
  }
}

export async function readHouseToday(scope: HouseTodayScope, range: TimeWindow, read: typeof readJson, signal: AbortSignal) {
  const inputs = [...new Map(todayMetrics.flatMap(metric => scope.metrics[metric] || []).map(input => [input.id, input])).values()];
  const readings = new Map<string, MeasurementPoint[]>();
  let failed = false;
  // Bound concurrent reads even on homes with multiple generators or batteries.
  for (let index = 0; index < inputs.length; index += 3) {
    const batch = inputs.slice(index, index + 3);
    const results = await Promise.allSettled(batch.map(input => readChannel(input, range, read, signal)));
    signal.throwIfAborted();
    results.forEach((result, offset) => {
      if (result.status === "fulfilled") readings.set(batch[offset].id, result.value);
      else failed = true;
    });
  }
  return { ...summarizeToday(scope, range, readings), failed };
}
