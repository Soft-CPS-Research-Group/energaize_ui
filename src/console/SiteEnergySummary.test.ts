import { describe, expect, it } from 'vitest';
import { readSiteEnergySummary } from './SiteEnergySummary';
import type { MeasurementPoint } from './measurementData';

const start = Date.parse('2026-11-30T00:00:00Z');
const end = start + 3 * 60_000;
const point = (minute: number, value: number, generated = false): MeasurementPoint => ({
  id: String(minute), timestamp: new Date(start + minute * 60_000).toISOString(), value, generated,
});
const source = (id: string) => ({ id, seconds: 60 });
const reader = (channels: Record<string, MeasurementPoint[]>) => async <T>(path: string) => {
  const key = path.split('/').at(-2)!;
  return { unit: 'kWh', points: channels[key] || [] } as T;
};

describe('Site energy summary', () => {
  it('uses matching measured intervals for the net balance and keeps a measured solar zero', async () => {
    const read = reader({
      'in': [point(0, 100), point(1, 3), point(2, 9), point(3, 10, true)],
      out: [point(1, -4), point(3, 1)],
      pv: [point(1, 0), point(2, -3), point(3, 5, true)],
    });
    const result = await readSiteEnergySummary({ incoming: source('in'), outgoing: source('out'), solar: [source('pv')] },
      { start, end }, new AbortController().signal, read);
    expect(result.grid).toMatchObject({ value: -1, partial: true });
    expect(result.solar).toEqual({ value: 0, partial: true });
  });

  it('requires an explicit zero-export rule and leaves empty readings undefined', async () => {
    const read = reader({ 'in': [point(1, 1), point(3, 2)] });
    const range = { start, end };
    const signal = new AbortController().signal;
    const inputs = { incoming: source('in'), solar: [source('pv')] };
    expect((await readSiteEnergySummary(inputs, range, signal, read)).grid).toBeUndefined();
    const assumed = await readSiteEnergySummary({ ...inputs, zeroExport: true }, range, signal, read);
    expect(assumed.grid).toEqual({ value: 3, partial: true, zeroExport: true });
    expect(assumed.solar).toBeUndefined();
  });
});
