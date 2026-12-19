import type { TimeWindow } from './measurementData';

const hour = 3600000;

export function communityEnergyWindow({ start, end }: TimeWindow, sensors = false) {
  const duration = end - start;
  const bucket = sensors
    ? duration <= 24 * hour ? 900 : duration <= 7 * 24 * hour ? 21600 : 86400
    : duration <= 24 * hour ? 900 : duration <= 7 * 24 * hour ? 3600 : 86400;
  const width = bucket * 1000;
  const from = Math.ceil(start / width) * width;
  const until = Math.floor(end / width) * width;
  return { from, until, bucket };
}

export const communityEnergyBase = (communityId: string) =>
  '/telemetry-api/api/measurements/communities/' + encodeURIComponent(communityId) + '/energy/';

export function communityWindowQuery({ from, until, bucket }: ReturnType<typeof communityEnergyWindow>) {
  return new URLSearchParams({
    from_ts: new Date(from).toISOString(),
    until_ts: new Date(until).toISOString(),
    bucket_seconds: String(bucket),
  });
}

// Only Live requests this overlapping preview. Never include it in historical totals.
export function liveQuarter(end: number, closedUntil: number, bucket: number) {
  // The collectors finish archiving the previous minute at different seconds.
  const until = Math.floor(end / 60000) * 60000 - 60000;
  if (bucket !== 900 || until <= closedUntil) return null;
  const query = communityWindowQuery({from: until - 900000, until, bucket});
  query.set('rolling', 'true');
  return {until, query};
}

export function recentCommunitySensorPath(communityId: string, now = Date.now()) {
  const window = communityEnergyWindow({ start: now - 24 * hour, end: now }, true);
  return communityEnergyBase(communityId) + 'sensor-reporting/series?' + communityWindowQuery(window);
}

