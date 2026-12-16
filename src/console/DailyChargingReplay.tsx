type Result = {
  next_matched_kwh: number;
  arrival_exposure_minutes: number;
  next_occupancy_over_budget_minutes: number;
};

export type ChargingReplay = {
  day: string;
  state: 'missing' | 'partial' | 'complete';
  baseline: 'measured_ev';
  replay_only: boolean;
  verified_minutes: number;
  expected_minutes: number;
  adjacent_minutes?: number;
  next_measured_kwh?: number;
  offers?: { reserve_one: Result; occupied_only: Result };
};

export function DailyChargingReplay({ report }: { report?: ChargingReplay | null }) {
  if (!report?.replay_only || report.baseline !== 'measured_ev') return null;
  const { adjacent_minutes: pairs, offers, next_measured_kwh: measured } = report;
  const matched = !!pairs && measured != null && Number.isFinite(measured) &&
    offers && [offers.reserve_one, offers.occupied_only].every(row => Number.isFinite(row?.next_matched_kwh));
  return <details className="charging-comparison charging-day">
    <summary>Daily EV replay · {report.day} · {report.verified_minutes} of {report.expected_minutes} minutes verified</summary>
    {matched && offers && measured != null ? <>
      <p>Measured charging demand was <strong>{measured.toFixed(2)} kWh</strong> across {pairs} consecutive minute pairs. Each simulation uses the previous minute’s offer.</p>
      <dl>
        {([['Primary · one arrival reserved', offers.reserve_one], ['Shadow · occupied outlets only', offers.occupied_only]] as const).map(([label, row]) =>
          <div key={label}>
            <dt>{label}<small>An extra arrival could exceed a limit in {row.arrival_exposure_minutes} min</small></dt>
            <dd>{row.next_matched_kwh.toFixed(2)} kWh matched<small>Over budget with observed occupancy in {row.next_occupancy_over_budget_minutes} min</small></dd>
          </div>)}
      </dl>
      <small>Simulated charger limits only. Gaps are excluded. This comparison uses measured demand and does not estimate savings.</small>
    </> : <p>No consecutive verified readings for this day.</p>}
  </details>;
}
