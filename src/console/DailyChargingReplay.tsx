type Result = {
  next_matched_kwh: number;
  arrival_exposure_minutes: number;
  next_occupancy_over_budget_minutes: number;
};

type Balance = { net_kwh: number; peak_import_kw: number };

export type ChargingReplay = {
  site_balance?: { quarters: number; reference?: Balance; reserve_one?: Balance; occupied_only?: Balance };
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
  const balance = report.site_balance;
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
      {balance && balance.quarters > 0 && balance.reference && balance.reserve_one && balance.occupied_only && <>
        <p><strong>Virtual meter · {balance.quarters} complete quarters</strong></p>
        <dl>
          {([['BAU reference', balance.reference], ['Primary', balance.reserve_one], ['Shadow', balance.occupied_only]] as const).map(([label, row]) =>
            <div key={label}>
              <dt>{label}</dt>
              <dd>{row.net_kwh.toFixed(2)} kWh net · {row.peak_import_kw.toFixed(2)} kW peak</dd>
            </div>)}
        </dl>
      </>}
      <small>Gaps and estimates are excluded. Each quarter requires 15 valid previous offers. Unmet charging demand does not count as savings.</small>
    </> : <p>No consecutive verified readings for this day.</p>}
  </details>;
}
