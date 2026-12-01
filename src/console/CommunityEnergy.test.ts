import { describe, expect, it } from 'vitest';
import { communityBalancePoints, communityEnergyPoints, communityEnergyWindow, communitySensorPoints, gridCoverageEvidence, type CommunityEnergySeries } from './CommunityEnergy';

describe('Community energy', () => {
  it('keeps an explicit zero-export site in the cohort and links missing meter evidence to its site', () => {
    const timestamp = '2026-11-28T10:15:00Z';
    const metric = (sources: CommunityEnergySeries['sources'], contributor_ids: string[]): CommunityEnergySeries => ({
      sources, points: [{ id: 'interval', timestamp, value: 0, observed_subtotal_kwh: 0, contributor_ids }],
    });
    const incoming = metric([
      { site_id: 'configured', channel_id: 'import-a', status: 'linked' },
      { site_id: 'missing', channel_id: 'import-b', status: 'linked' },
    ], ['import-a', 'import-b']);
    const outgoing = metric([
      { site_id: 'configured', channel_id: null, status: 'unbound' },
      { site_id: 'missing', channel_id: 'export-b', status: 'linked' },
    ], []);
    expect(gridCoverageEvidence(incoming, outgoing, Date.parse(timestamp), [{ id: 'configured', name: 'Site A', zeroExport: true }]))
      .toEqual([{ id: 'missing', name: undefined, notes: ['Export readings incomplete or missing'], unresolved: false }]);
  });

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

  it('lists configuration gaps separately from missing monitored readings and respects explicit zero export', () => {
    const timestamp = '2026-12-01T00:00:00Z';
    const unavailable = { site_id: 'b', asset_id: 'meter-b', channel_id: null, status: 'unbound' as const, reason: 'no_eligible_channel' };
    const result = communitySensorPoints([
      {
        metric: 'grid-import',
        sources: [
          { site_id: 'a', channel_id: 'meter-a', status: 'linked' },
          unavailable,
        ],
        points: [{ timestamp, sensor_issues: [{ channel_id: 'meter-a', complete_slots: 0, expected_slots: 4, received: false, filled: false }] }],
      },
      {
        metric: 'grid-export',
        sources: [{ ...unavailable, site_id: 'a' }, unavailable],
        points: [{ timestamp, sensor_issues: [] }],
      },
      {
        metric: 'solar-generation',
        sources: [{ site_id: 'c', channel_id: null, status: 'ambiguous', reason: 'multiple_channels' }],
        points: [{ timestamp, sensor_issues: [] }],
      },
    ], [{ id: 'a', name: 'RH01', zeroExport: true }, { id: 'b', name: 'RH02' }, { id: 'c', name: 'RH03' }]);
    expect(result.scope).toMatchObject({
      monitoredChannels: 1,
      sitesNeedingSetup: [
        { name: 'RH02', measurements: [{ label: 'Grid import' }, { label: 'Grid export' }] },
        { name: 'RH03', measurements: [{ label: 'Solar production', reason: 'Multiple eligible channels' }] },
      ],
    });
    expect(result.points[0].issues).toMatchObject([{ site: 'RH01', status: 'missing' }]);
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
      communityEnergyWindow({ start, end: start + hours * 3_600_000 }, true).bucket)).toEqual([900, 3600, 21600, 86400]);
  });
});
