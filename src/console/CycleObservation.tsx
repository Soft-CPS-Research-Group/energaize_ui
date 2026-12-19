type Limit = { equipment_id: string; channel_id?: string; unit: string; value: number };
type Budget = { connected_kw: number; standby_kw: number; phase_kw: Record<string, number>; starts_over_limit: number };
type NextReading = { draw_above_offer_kw: number; previous_over_limit: boolean; increases_first_over_limit: boolean };
type Lane = { state: string; instance?: string; allocation_kw?: number; proposal?: Limit[]; occupied_budget?: Budget;
  offer_cap_kw?: number; model_output_kw?: number };
type StorageResult = {
  simulated_kw: number;
  aggregate_check?: {upper_kw: number; limit_kw: number; within_limit: boolean};
};
type FactoryReading = {
  state: string;
  plugs?: Record<string, {state: string; power_kw?: number; reported_limit_kw?: number}>;
  checks?: {primary_above_reported_kw?: number; shadow_above_reported_kw?: number; simultaneous_draw?: boolean;
    solar_residual_kw?: number; consistent_with_solar?: boolean};
  confirmed?: Record<string, {observed_at: string; scope: string}>;
  meter?: {l1: number; l2: number; l3: number; l123: number; phase_sum_kw: number; delta_kw: number; mismatch: boolean} | null;
};
type BatteryTrial = { scope: string; sent: boolean; proposed_kw: number };
type ImportEstimate = { proposed_upper_kw: number; within_import_limit: boolean };

export type ObservationRoute = {
  timestamp: string;
  mode: string;
  dispatched: boolean;
  dispatch_authorized: boolean;
  allocation_only?: boolean;
  physical_validation?: boolean;
  actions?: unknown[];
  input_issue?: string;
  charger_comparison?: { state: string; primary_budget?: Budget; primary?: NextReading; shadow?: NextReading };
  factory_observation?: FactoryReading;
  battery_window?: {state: string; primary?: StorageResult; shadow?: StorageResult};
  virtual_battery?: {state: string; timestamp: string; soc_pct?: number; applied_kw?: number; tariff_shadow?: BatteryTrial; peak_trial?: BatteryTrial};
  cabinet_taper_trial?: {state: string; shifted_kw?: number; sent: boolean; scope: string};
  projection?: { basis?: string; soc: number } | null;
  forecast?: { published: string; target: string; net_kw: number } | null;
  native_minute?: { measured_kw: number; outlets: number; occupied: number; solar_kw: number; observed_at?: string } | null;
  input_quality?: { hold: boolean; codes: string[]; lost?: number; matched_minute?: string };
  review_window?: { state: string; budget_ms?: number };
  enforce_rehearsal?: {
    state: string; mode: string; sent: boolean; physical_ready: boolean; dispatch_authorized: boolean;
  };
  handoff_rehearsal?: {
    state: string; physical_ready: boolean; sent: boolean;
    transition?: { state: string; upper_total_kw: number; upper_phase_kw: Record<string, number> };
  };
  timing?: { source: string; elapsed_ms: number };
  primary: Lane;
  shadow: Lane;
  selected: string | null;
  fail_safe: { state: string; outcome?: string; verified?: boolean; preview?: Limit[]; phase_limit_exceeded?: boolean;
    reasons?: string[]; assessment?: string; dispatch_authorized?: boolean;
    aggregate_projection?: {limit_kw: number; proposed_upper_kw: number; comparison?: {shadow?: ImportEstimate}} };
};

const models: Record<string, string> = {
  self_consumption: "Self-consumption",
  forecast_balance: "Forecast balance",
  peak_shaving: "Peak shaving at 80%",
  icharging_boavista_without_flex_60s: "Boavista · without flexibility",
  icharging_boavista_with_flex_60s: "Boavista · with flexibility",
  connected_minimum_v1: "Boavista · connected vehicles",
  connected_reserve_one_v1: "Boavista · reserve for one arrival",
  connected_reserve_two_v2: "Boavista · reserve for two arrivals",
  shared_bb_v2: "São Mamede · shared 25 kW",
  icharging_sao_mamede_without_virtual_battery_60s: "São Mamede · without virtual battery",
  icharging_sao_mamede_breaker_only_60s: "São Mamede · breaker only",
};
const power = (value?: number) => typeof value === "number" && Number.isFinite(value)
  ? value.toLocaleString("en-GB", {maximumFractionDigits: 3}) + " kW" : "—";

function allocation(lane: Lane) {
  switch (lane.state) {
    case "proposed": return power(lane.allocation_kw);
    case "disabled": return "Off";
    case "missing_native_minute": return "Incomplete minute";
    case "timeout": return "Timed out";
    default: return "Unavailable";
  }
}

function evaluation({fail_safe: guard, selected}: ObservationRoute) {
  if (selected !== "primary") return "No primary proposal";
  if (guard.state !== "evaluated") return "No evaluation";
  if (guard.phase_limit_exceeded) return "Phase limit exceeded";
  if (guard.outcome === "would_block" || guard.outcome === "blocked") return "Would block";
  if (guard.verified && guard.outcome === "would_correct") return "Would adjust limits";
  return guard.verified && guard.outcome === "passed" ? "Within allocation limits" : "Unverified";
}

function limit(rows: Limit[] | undefined, id: string) {
  return power(rows?.find(row => row.equipment_id === id && row.unit === 'kW')?.value);
}

const clockTime = (at?: string) => at && Number.isFinite(Date.parse(at))
  ? new Date(at).toLocaleTimeString("en-GB") : undefined;

function rehearsalStatus(route: ObservationRoute) {
  const handoff = route.handoff_rehearsal;
  const quality = route.input_quality;
  if (!handoff || handoff.sent !== false || handoff.physical_ready !== false) return;
  if (quality?.codes.includes("simultaneous_session_loss")) {
    return `All sessions disappeared${quality.lost ? " (" + quality.lost + ")" : ""}`;
  }
  if (quality?.codes.includes("possible_repeated_sample")) {
    const time = clockTime(quality.matched_minute);
    return "Possible repeated reading" + (time ? " from " + time : "");
  }
  if (handoff.state === "expired") return "Decision arrived too late";
  if (handoff.state === "hold_transition") return "Confirm reductions before increases";
  if (handoff.state === "missing_previous_limits") return "Previous limits unavailable";
  if (handoff.state === "invalid_binding") return "Response could not be verified";
  if (handoff.state === "archive_only") return "Archive only";
  if (handoff.state === "no_reviewed_proposal") return "No reviewed proposal";
  if (quality?.hold || handoff.state === "hold_inputs") return "Check input readings";
  if (handoff.state === "simulated" && route.review_window?.state === "within_window" &&
      route.fail_safe.verified && route.selected === "primary") return "Response simulated";
  return "Unverified";
}

export function isCycleObservation(route: ObservationRoute | undefined, timestamp: string): route is ObservationRoute {
  return !!route && (route.allocation_only === true || route.projection !== undefined) &&
    !!route.primary && !!route.shadow && !!route.fail_safe && route.mode === "observe" &&
    (route.actions === undefined || (Array.isArray(route.actions) && !route.actions.length)) &&
    route.fail_safe.dispatch_authorized !== true &&
    route.dispatched === false && route.dispatch_authorized === false &&
    route.physical_validation === false && (!route.handoff_rehearsal ||
      (route.handoff_rehearsal.sent === false && route.handoff_rehearsal.physical_ready === false)) &&
    Date.parse(route.timestamp) === Date.parse(timestamp);
}

function batteryIssue(code?: string) {
  const match = /^(missing|stale|future|invalid)_(battery_state_of_charge|grid_meter|battery|(battery|grid)_power_(in|out)_(total|l[123]))$/.exec(code ?? "");
  if (!match) return "Incomplete or invalid battery readings";
  const [, reason, key, device, direction, phase] = match;
  const channel = key === "battery_state_of_charge" ? "Battery state of charge" :
    key === "grid_meter" ? "Grid meter" : key === "battery" ? "Battery" :
    (device === "battery" ? (direction === "in" ? "Battery charge" : "Battery discharge") :
      (direction === "in" ? "Grid import" : "Grid export")) +
      (phase === "total" ? "" : " " + phase.toUpperCase());
  const issue: Record<string, string> = { missing: "missing", stale: "out of date", future: "dated in the future", invalid: "invalid" };
  return channel + " " + issue[reason];
}

function batteryPower(rows?: Limit[]) {
  if (rows?.length !== 1) return "Unavailable";
  const [row] = rows;
  if (row.equipment_id !== "storage" || row.channel_id !== "storage.power" ||
      row.unit !== "kW" || !Number.isFinite(row.value)) return "Unavailable";
  if (!row.value) return "Idle · 0 kW";
  return (row.value > 0 ? "Charge " : "Discharge ") + power(Math.abs(row.value));
}

function batteryLane(lane: Lane) {
  if (lane.state === "proposed") return batteryPower(lane.proposal);
  if (lane.state === "missing_forecast") return "Forecast unavailable";
  if (lane.state === "invalid_or_stale_inputs") return "No proposal";
  return allocation(lane);
}

function batteryResult({fail_safe: guard, selected, primary, input_issue}: ObservationRoute) {
  if (input_issue || primary.state === "invalid_or_stale_inputs") return batteryIssue(input_issue);
  if (selected !== "primary" || primary.state !== "proposed") return "No primary proposal";
  if (guard.state === "would_block" || guard.assessment === "would_block") return "Would block";
  if (guard.state === "withheld") {
    const reasons = guard.reasons ?? [];
    if (reasons.includes("uncontrolled_phase_limit")) return "Withheld · phase limit exceeded";
    if (reasons.includes("missing_phase_data")) return "Withheld · phase readings unavailable";
    if (reasons.includes("unverified_battery_flows")) return "Withheld · battery flows unverified";
    return "Withheld";
  }
  if (guard.state === "would_correct") return "Would adjust · " + batteryPower(guard.preview);
  return guard.state === "passed" ? "Within simulated limits" : "No evaluation";
}

function AggregateReview({route}: {route: ObservationRoute}) {
  const guard = route.fail_safe;
  const window = route.battery_window;
  if (route.selected !== "primary" || route.primary.state !== "proposed" ||
      guard.state !== "withheld" || guard.dispatch_authorized !== false ||
      !guard.aggregate_projection || !route.projection || route.input_issue) return null;
  const {limit_kw, proposed_upper_kw, comparison} = guard.aggregate_projection;
  const shadow = comparison?.shadow;
  if (!Number.isFinite(limit_kw) || limit_kw <= 0 || !Number.isFinite(proposed_upper_kw)) return null;
  const checked = (window?.state === "bounded_import" || window?.state === "simulated") &&
    window.primary?.aggregate_check;
  return <>
    <p>Primary proposal · Upper import estimate {power(proposed_upper_kw)} · Connection limit {power(limit_kw)}</p>
    {route.shadow.state === "proposed" && shadow && Number.isFinite(shadow.proposed_upper_kw) &&
      <p>Shadow proposal · Upper import estimate {power(shadow.proposed_upper_kw)} · {shadow.within_import_limit && shadow.proposed_upper_kw <= limit_kw ? "Within total limit only" : "Total limit exceeded"}</p>}
    {checked && checked.limit_kw === limit_kw && Number.isFinite(checked.upper_kw) && <>
      <p>After battery limits · {power(checked.upper_kw)} upper import estimate · <strong>
        {checked.within_limit && checked.upper_kw <= limit_kw ? "Within total limit only" : "Total limit exceeded"}
      </strong></p>
      {window?.state === "bounded_import" && <small>The estimate allows for unknown battery flow. No solar surplus is assumed.</small>}
    </>}
  </>;
}

function BatteryObservation({route, inspect}: {route: ObservationRoute; inspect?: () => void}) {
  const result = batteryResult(route);
  if (inspect) return <div className="charging-observation-strip">
    <strong>Battery simulation</strong>
    <time dateTime={route.timestamp}>{new Date(route.timestamp).toLocaleTimeString("en-GB")}</time>
    <span>{result}</span><span>No dispatch</span>
    <button className="btn text" onClick={inspect}>{route.selected === "primary" ? "Compare proposals" : "View cycle"}</button>
  </div>;
  return <section className="charging-comparison" aria-label="Battery simulation">
    <h4>Battery simulation <span>No dispatch</span></h4>
    {route.projection?.basis === "meter_only" && <p>Calculated from the grid meter and battery state of charge.</p>}
    <dl>
      {([["Primary",route.primary],["Shadow",route.shadow]] as const).map(([name,lane]) =>
        <div key={name}><dt>{name}{lane.instance && <small>{models[lane.instance]}</small>}</dt>
          <dd>{batteryLane(lane)}</dd></div>)}
      <div><dt>{route.selected === "primary" ? "Fail-safe" : "Input check"}</dt><dd>{result}</dd></div>
    </dl>
    <AggregateReview route={route}/>
  </section>;
}

const sessionState: Record<string, string> = {
  idle: "Idle", connected: "Connected", charging: "Charging", draw_without_id: "Draw without ID",
};

function FactoryReadings({reading, paired}: {reading: FactoryReading; paired: boolean}) {
  const {meter, plugs, confirmed, checks} = reading;
  if (reading.state !== "observed" || !plugs) return <p>No matching factory snapshot.</p>;
  return <>
    <p><strong>BB000SMI_2</strong> · {power(plugs.BB000SMI_2?.power_kw)} · {paired ? "Simulated allocation" : "Measurement only"}</p>
    {paired && <p>Shared cabinet · 25 kW total · 8 kW minimum per outlet</p>}
    {checks?.simultaneous_draw && <p>Both BB000SMI outlets report power.</p>}
    {(checks?.primary_above_reported_kw || checks?.shadow_above_reported_kw) ? <p>
      <strong>Above the reported BB000SMI_1 setting</strong>
      {checks.primary_above_reported_kw != null && <> · Primary +{power(checks.primary_above_reported_kw)}</>}
      {checks.shadow_above_reported_kw != null && <> · Shadow +{power(checks.shadow_above_reported_kw)}</>}
    </p> : null}
    {meter ? <>
      <p><strong>PT</strong> · L1 {power(meter.l1)} · L2 {power(meter.l2)} · L3 {power(meter.l3)}</p>
      <p>Phase sum {power(meter.phase_sum_kw)} · Reported total {power(meter.l123)} · Difference {power(meter.delta_kw)}</p>
      {meter.mismatch && <p><strong>Phase sum differs from the reported total.</strong></p>}
      {meter.mismatch && checks?.solar_residual_kw != null && <small>
        Phase sum minus reported total and solar · {power(checks.solar_residual_kw)}.
        {checks.consistent_with_solar ? " The difference is consistent with solar output." : " Solar output does not explain the difference."}
      </small>}
      <small>PT readings are excluded from consumption and allocation.</small>
    </> : <p>PT reading unavailable.</p>}
    <details>
      <summary>Charging sessions ({Object.keys(plugs).length} outlets)</summary>
      <div className="charging-limit-table"><table aria-label="Factory charging sessions">
        <thead><tr><th>Outlet</th><th>Measured</th><th>Reported setting</th><th>Session</th><th>Last confirmed</th></tr></thead>
        <tbody>{Object.entries(plugs).map(([name, plug]) => {
          const at = confirmed?.[name]?.observed_at;
          return <tr key={name}><th scope="row">{name}</th>
            <td>{power(plug.power_kw)}</td><td>{power(plug.reported_limit_kw)}</td>
            <td>{sessionState[plug.state] ?? "Unavailable"}</td>
            <td>{at && clockTime(at) ? <time dateTime={at}>{new Date(at).toLocaleString("en-GB")}</time> : "Pending"}</td>
          </tr>;
        })}</tbody>
      </table></div>
      <small>Confirmation requires two consecutive readings with a session ID and positive power.
        For the three model inputs, both simulated cycles must also pass the allocation check.</small>
    </details>
  </>;
}

export function CycleObservation({route, timestamp, inspect}: {
  route?: ObservationRoute; timestamp: string; inspect?: () => void;
}) {
  if (!isCycleObservation(route, timestamp)) return null;
  if (!route.allocation_only) return <BatteryObservation route={route} inspect={inspect}/>;

  const { primary, shadow, native_minute: sample, fail_safe: guard } = route;
  const ids = [...new Set([...(primary.proposal ?? []), ...(shadow.proposal ?? [])].map(row => row.equipment_id))].sort();
  const measured = sample ? power(sample.measured_kw) + " measured" : "No complete readings at decision time";
  const result = evaluation(route);
  const rehearsal = rehearsalStatus(route);
  const change = route.handoff_rehearsal?.transition;
  const elapsed = route.timing?.elapsed_ms;
  const budget = route.review_window?.budget_ms;
  const observed = clockTime(sample?.observed_at);
  const comparison = route.charger_comparison;
  const connected = shadow.occupied_budget;
  const primaryBudget = !route.input_quality?.hold && primary.state === "proposed" ? primary.occupied_budget : undefined;
  const paired = primary.instance === "shared_bb_v2" && primary.state === "proposed" &&
    ["BB000SMI_1", "BB000SMI_2"].every(id => primary.proposal?.some(p => p.equipment_id === id));
  const battery = route.virtual_battery;
  const taper = route.cabinet_taper_trial;
  const comparable = connected && !route.input_quality?.hold && comparison?.primary_budget;
  const risk = comparable && connected ? connected.starts_over_limit : 0;
  if (inspect) return <div className="charging-observation-strip">
    <strong>Charger observation</strong>
    <time dateTime={timestamp}>{new Date(timestamp).toLocaleTimeString("en-GB")}</time>
    <span>{measured}</span><span>Fail-safe · {result}</span><span>No dispatch</span>
    {rehearsal && route.handoff_rehearsal?.state !== "simulated" && sample && <strong>{rehearsal}</strong>}
    <button className="btn text" onClick={inspect}>Compare proposals</button>
  </div>;

  const preview = guard.state === "evaluated" && guard.verified && !guard.phase_limit_exceeded &&
    route.selected === "primary" && ["passed", "would_correct"].includes(guard.outcome ?? "") ? guard.preview : undefined;
  return <section className="charging-comparison" aria-label="Charger observation">
    <h4>Charger allocation <span>Observation only · No dispatch</span></h4>
    <p>{measured}{sample && <> across {sample.outlets} outlets · {sample.occupied} in use · {power(sample.solar_kw)} solar</>}</p>
    {observed && <p>Source reading at {observed}</p>}
    <dl>
      {([["Primary",primary,primaryBudget ?? (comparable ? comparison?.primary_budget : undefined)],
        ["Shadow",shadow,comparable ? connected : undefined]] as const).map(([label,lane,budget]) =>
        <div key={label}><dt>{label}{lane.instance && <small>{models[lane.instance] ?? lane.instance}</small>}</dt>
          <dd>{budget ? <>{power(budget.connected_kw)} connected
            <small>{power(budget.standby_kw)} standby</small></> :
            connected ? "Comparison unavailable" : allocation(lane)}
            {lane.offer_cap_kw != null && <small>Cap {power(lane.offer_cap_kw)}
              {lane.model_output_kw != null && lane.model_output_kw > lane.offer_cap_kw && <> · Model {power(lane.model_output_kw)}</>}
            </small>}
          </dd></div>)}
      <div><dt>Fail-safe<small>{route.selected === "primary" ? "Primary proposal only" : "No proposal selected"}</small></dt>
        <dd>{result}</dd></div>
      {rehearsal && <div><dt>Simulated return
        {elapsed != null && budget != null && <small>{(elapsed / 1000).toFixed(1)} s elapsed · {budget / 1000} s window</small>}
      </dt><dd>{rehearsal}</dd></div>}
    </dl>
    {change?.state === "needs_reduction_confirmation" && <p>
      Applying increases first could allocate {power(change.upper_total_kw)} in total
      and up to {power(Math.max(...Object.values(change.upper_phase_kw)))} on one phase.
    </p>}
    {comparable && connected && <>
      <p>Shadow by phase · {Object.entries(connected.phase_kw).map(([phase,value]) => phase + " " + power(value)).join(" · ")}</p>
      {risk > 0 && <p><strong>Arrival risk</strong> · A car starting on {risk === 1 ? "one idle outlet" : "any of " + risk + " idle outlets"} could exceed a limit before the next cycle.</p>}
      {comparison?.state === "compared" && comparison.primary && comparison.shadow && <>
        <p>Measured draw above previous offers · Primary {power(comparison.primary.draw_above_offer_kw)} · Shadow {power(comparison.shadow.draw_above_offer_kw)}</p>
        {comparison.shadow.previous_over_limit && <p>Previous shadow limits exceed the budget for the current connections.</p>}
        {comparison.shadow.increases_first_over_limit && <p>Applying shadow increases first could exceed a limit.</p>}
      </>}
    </>}
    <p>{primaryBudget ? "Standby offers are separate from connected demand." : "Proposals include standby limits."} The check covers charger allocations only. Building protection remains unverified.</p>
    {route.factory_observation && <FactoryReadings reading={route.factory_observation} paired={paired}/>}
    {route.factory_observation && battery?.state === "simulated" && Date.parse(battery.timestamp) === Date.parse(timestamp) &&
      Number.isFinite(battery.soc_pct) && Number.isFinite(battery.applied_kw) &&
      <>
        <p>Virtual battery B01 · {battery.soc_pct?.toFixed(1)}% · {power(battery.applied_kw)} simulated</p>
        {([["OMIE", battery.tariff_shadow], ["Peak shaving", battery.peak_trial]] as const).map(([label, trial]) =>
          trial?.scope === "comparison_only" && trial.sent === false && Number.isFinite(trial.proposed_kw) &&
          <small key={label}>{label} comparison · {power(trial.proposed_kw)} proposed</small>)}
      </>}
    {paired && !route.input_quality?.hold && taper?.state === "compared" && taper.scope === "comparison_only" &&
      taper.sent === false && Number.isFinite(taper.shifted_kw) && <p>Two-car simulation · {power(taper.shifted_kw)} reassigned within the 25 kW limit</p>}
    {ids.length > 0 && <details>
      <summary>Limits by outlet ({ids.length})</summary>
      <div className="charging-limit-table"><table aria-label="Limits by outlet">
        <thead><tr><th>Outlet</th><th>Primary</th><th>Shadow</th><th>After check</th></tr></thead>
        <tbody>{ids.map(id => <tr key={id}><th scope="row">{id}</th>
          <td>{limit(primary.proposal,id)}</td><td>{limit(shadow.proposal,id)}</td><td>{limit(preview,id)}</td>
        </tr>)}</tbody>
      </table></div>
    </details>}
  </section>;
}
