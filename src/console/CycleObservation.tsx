type Limit = { equipment_id: string; channel_id?: string; unit: string; value: number };
type Budget = { connected_kw: number; standby_kw: number; phase_kw: Record<string, number>; starts_over_limit: number };
type NextReading = { draw_above_offer_kw: number; previous_over_limit: boolean; increases_first_over_limit: boolean };
type Lane = { state: string; instance?: string; allocation_kw?: number; proposal?: Limit[]; occupied_budget?: Budget };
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
  projection?: { basis?: string; soc: number } | null;
  forecast?: { published: string; target: string; net_kw: number } | null;
  native_minute?: { measured_kw: number; outlets: number; occupied: number; solar_kw: number; observed_at?: string } | null;
  input_quality?: { hold: boolean; codes: string[]; lost?: number; matched_minute?: string };
  review_window?: { state: string; budget_ms?: number };
  handoff_rehearsal?: {
    state: string; physical_ready: boolean; sent: boolean;
    transition?: { state: string; upper_total_kw: number; upper_phase_kw: Record<string, number> };
  };
  timing?: { source: string; elapsed_ms: number };
  primary: Lane;
  shadow: Lane;
  selected: string | null;
  fail_safe: { state: string; outcome?: string; verified?: boolean; preview?: Limit[]; phase_limit_exceeded?: boolean;
    reasons?: string[]; assessment?: string; dispatch_authorized?: boolean };
};

const models: Record<string, string> = {
  self_consumption: "Self-consumption",
  forecast_balance: "Forecast balance",
  peak_shaving: "Peak shaving at 80%",
  icharging_boavista_without_flex_60s: "Boavista · without flexibility",
  icharging_boavista_with_flex_60s: "Boavista · with flexibility",
  connected_minimum_v1: "Boavista · connected vehicles",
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
  </section>;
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
  const connected = shadow.instance === "connected_minimum_v1" && shadow.occupied_budget;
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
      {([["Primary",primary,comparison?.primary_budget],["Shadow",shadow,shadow.occupied_budget]] as const).map(([label,lane,budget]) =>
        <div key={label}><dt>{label}{lane.instance && <small>{models[lane.instance] ?? lane.instance}</small>}</dt>
          <dd>{comparable && budget ? <>{power(budget.connected_kw)} connected
            <small>{power(budget.standby_kw)} standby</small></> :
            connected ? "Comparison unavailable" : allocation(lane)}</dd></div>)}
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
    <p>{connected ? "Only the primary reserves standby power. The shadow keeps idle outlets at minimum." : "Proposals include standby limits."} The check covers charger allocations only. Building protection remains unverified.</p>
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
