import { describe, expect, it } from 'vitest';
import { liveQuarter } from './communityEnergyWindow';
import { communityBalancePoints, communityEnergyPoints, communityEnergyWindow, communitySensorPoints, type CommunityEnergySeries } from './CommunityEnergy';

describe('Community energy', () => {
  it('keeps measured directions and estimated external demand on the paired site cohort', () => {
    const values = communityBalancePoints([{
      timestamp: '2026-11-28T10:15:00Z', grid_import_kwh: 4, grid_export_kwh: 6,
      external_demand_kwh: 0, estimated_shared_kwh: 4, reporting_sites: 2, expected_sites: 3, generated: false,
    }]);
    expect(Object.fromEntries(values.map(point => [point.channelId, point.value]))).toEqual({
      'grid-import': 4, 'grid-export': 6, 'external-demand': 0, 'local-sharing': 4,
    });
    expect(values.every(point => point.siteCoverage?.reporting === 2)).toBe(true);
  });
  it('keeps a zero balance valid and identifies estimates made from an incomplete cohort', () => {
    expect(communityBalancePoints([{
      timestamp: '2026-11-28T10:15:00Z', external_demand_kwh: 0, estimated_shared_kwh: 1.5,
      reporting_sites: 2, expected_sites: 3, generated: false,
    }])).toMatchObject([
      { channelId: 'external-demand', value: 0, siteCoverage: { reporting: 2, expected: 3, subtotal: true } },
      { channelId: 'local-sharing', value: 1.5, siteCoverage: { reporting: 2, expected: 3, subtotal: true } },
    ]);
  });

  it('separates incomplete readings from missing readings and retains Percepta provenance', () => {
    const timestamp = '2026-11-28T10:15:00Z';
    const meter = { site_id: 'a', asset_id: 'a-meter', channel_id: 'meter', status: 'linked' as const };
    const responses: CommunityEnergySeries[] = [{
      sources: [
        meter,
        { site_id: 'a', asset_id: 'a-pv', channel_id: 'pv', status: 'linked', site_name: 'RH01', asset_name: 'Roof solar', channel_name: 'Generation' },
        { site_id: 'b', asset_id: 'b-meter', channel_id: 'export', status: 'linked', site_name: 'RH02', channel_name: 'Grid export' },
        { site_id: 'c', channel_id: null, status: 'unbound' },
      ],
      points: [{
        id: 'bucket', timestamp, value: 0, observed_subtotal_kwh: 0,
        contributor_ids: ['meter', 'pv'], generated_contributor_ids: ['pv'],
        sensor_evidence: [
          { channel_id: 'meter', complete_slots: 4, expected_slots: 4, received: true, filled: false },
          { channel_id: 'pv', complete_slots: 2, expected_slots: 4, received: true, filled: true },
          { channel_id: 'export', complete_slots: 0, expected_slots: 4, received: false, filled: true },
        ],
      }],
    }, {
      sources: [meter],
      points: [{
        id: 'bucket', timestamp, value: 0, observed_subtotal_kwh: 0,
        contributor_ids: ['meter'], generated_contributor_ids: [],
      }],
    }];
    expect(communitySensorPoints(responses)).toMatchObject({
      points: [
        { channelId: 'reporting-channels', value: 1, monitoredChannels: 3, issues: [
          { id: 'pv', site: 'RH01', asset: 'Roof solar', name: 'Generation', status: 'incomplete', evidence: { filled: true } },
          { id: 'export', site: 'RH02', name: 'Grid export', status: 'missing', evidence: { filled: true } },
        ] },
      ],
      hasUnverifiedIntervals: false,
    });
  });

  it('flags only unsolved spikes, once per site even when all readings arrived', () => {
    const result = communitySensorPoints([{
      sources: [
        { site_id: 'a', channel_id: 'grid', status: 'linked', site_name: 'RH01' },
        { site_id: 'b', channel_id: 'solar', status: 'linked', site_name: 'RH31' },
      ],
      points: ['10:15', '10:30'].map(time => ({
        timestamp: '2026-12-13T' + time + ':00Z',
        sensor_issues: [
          { channel_id: 'grid', complete_slots: 15, expected_slots: 15, received: true, filled: false, recovery_status: 'unresolved_energy' as const },
          { channel_id: 'solar', complete_slots: 0, expected_slots: 15, received: false, filled: true, recovery_status: 'redistributed_energy' as const },
        ],
      })),
    }]);
    expect(result.reviewSites).toEqual(['RH01']);
    expect(result.points[0].issues.find(issue => issue.id === 'grid')?.status).toBe('unresolved');
  });

  it('shows unverified for older responses when the API cannot classify an issue', () => {
    const result = communitySensorPoints([{
      sources: [{ site_id: 'a', asset_id: 'a-meter', channel_id: 'meter', status: 'linked' }],
      points: [
        { timestamp: '2026-11-28T10:15:00Z', contributor_ids: ['meter'], generated: false },
        { timestamp: '2026-11-28T10:30:00Z', contributor_ids: ['meter'], generated: true },
        { timestamp: '2026-11-28T10:45:00Z', contributor_ids: [], generated: null },
      ],
    }]);
    expect(result.points.map(point => point.value)).toEqual([1, 0, 0]);
    expect(result.hasUnverifiedIntervals).toBe(true);
  });
  it('keeps the reporting line at zero when every linked channel is incomplete or missing', () => {
    const result = communitySensorPoints([{
      sources: [
        { site_id: 'home', channel_id: 'partial', status: 'linked' },
        { site_id: 'home', channel_id: 'silent', status: 'linked' },
      ],
      points: [{
        timestamp: '2026-11-28T18:00:00Z',
        sensor_issues: [
          { channel_id: 'partial', complete_slots: 58, expected_slots: 60, received: true, filled: false },
          { channel_id: 'silent', complete_slots: 0, expected_slots: 60, received: false, filled: false },
        ],
      }],
    }]);
    expect(result.points).toMatchObject([{
      value: 0, monitoredChannels: 2,
      issues: [{ id: 'partial', status: 'incomplete' }, { id: 'silent', status: 'missing' }],
    }]);
  });
  it('counts complete sites once and labels the observed subtotal when some equipment is missing', () => {
    const points: CommunityEnergySeries['points'] = [
      { id: 'partial', timestamp: '2026-11-28T10:15:00Z', value: null, observed_subtotal_kwh: 2.5, contributor_ids: ['pv-a', 'pv-c'] },
      { id: 'complete', timestamp: '2026-11-28T10:30:00Z', value: 0, observed_subtotal_kwh: 0, contributor_ids: ['pv-a', 'pv-b', 'pv-c'] },
      { id: 'missing', timestamp: '2026-11-28T10:45:00Z', value: null, observed_subtotal_kwh: null, contributor_ids: [] },
    ];
    const sources: CommunityEnergySeries['sources'] = [
      { site_id: 'house-1', channel_id: 'pv-a', status: 'linked' },
      { site_id: 'house-1', channel_id: 'pv-b', status: 'linked' },
      { site_id: 'house-2', channel_id: 'pv-c', status: 'linked' },
    ];
    expect(communityEnergyPoints('solar-generation', { points, sources })).toMatchObject([
      { value: 2.5, siteCoverage: { reporting: 1, expected: 2, subtotal: true } },
      { value: 0, siteCoverage: { reporting: 2, expected: 2, subtotal: false } },
      { value: null, siteCoverage: { reporting: 0, expected: 2, subtotal: false } },
    ]);
  });

  it('requests only whole UTC intervals and uses larger buckets for longer histories', () => {
    const start = Date.parse('2026-11-28T04:06:00Z'), end = Date.parse('2026-11-28T10:06:00Z');
    expect(communityEnergyWindow({ start, end })).toEqual({
      from: Date.parse('2026-11-28T04:15:00Z'),
      until: Date.parse('2026-11-28T10:00:00Z'),
      bucket: 900,
    });
    expect(communityEnergyWindow({ start, end: start + 7 * 86_400_000 }).bucket).toBe(3600);
    expect(communityEnergyWindow({ start, end: start + 30 * 86_400_000 }).bucket).toBe(86400);
    expect([6, 24, 168, 720].map(hours =>
      communityEnergyWindow({ start, end: start + hours * 3_600_000 }, true).bucket)).toEqual([900, 900, 21600, 86400]);
  });
});

it('requests a minute-aligned provisional quarter without duplicating a fixed quarter', () => {
  const end = Date.parse('2026-12-19T13:15:00Z');
  expect(liveQuarter(end + 119999, end, 900)).toBeNull();
  expect(liveQuarter(end + 600000, end, 3600)).toBeNull();
  const preview = liveQuarter(end + 630000, end, 900);
  expect(preview?.query.get('rolling')).toBe('true');
  expect(preview?.query.get('from_ts')).toBe('2026-12-19T13:09:00.000Z');
  expect(preview?.query.get('until_ts')).toBe('2026-12-19T13:24:00.000Z');
});
