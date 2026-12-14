type Limit = { equipment_id: string; unit: string; value: number };
type Lane = { state: string; instance?: string; allocation_kw?: number; proposal?: Limit[] };
export type ChargingRoute = {
  timestamp: string;
  mode: string;
  dispatched: boolean;
  dispatch_authorized: boolean;
  allocation_only?: boolean;
  physical_validation?: boolean;
  forecast?: { published: string; target: string; net_kw: number } | null;
  native_minute?: { measured_kw: number; outlets: number; occupied: number; solar_kw: number } | null;
  timing?: { source: string; elapsed_ms: number };
  primary: Lane;
  shadow: Lane;
  selected: string | null;
  fail_safe: { state: string; outcome?: string; verified?: boolean; preview?: Limit[]; phase_limit_exceeded?: boolean };
};

const models: Record<string, string> = {
  icharging_boavista_without_flex_60s: "Boavista · without flexibility",
  icharging_boavista_with_flex_60s: "Boavista · with flexibility",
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

function evaluation({fail_safe: guard, selected}: ChargingRoute) {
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

export function isChargerObservation(route: ChargingRoute | undefined, timestamp: string): route is ChargingRoute {
  return route?.allocation_only === true && route.mode === "observe" &&
    route.dispatched === false && route.dispatch_authorized === false &&
    route.physical_validation === false && Date.parse(route.timestamp) === Date.parse(timestamp);
}

export function ChargingObservation({route, timestamp, inspect}: {
  route?: ChargingRoute; timestamp: string; inspect?: () => void;
}) {
  if (!isChargerObservation(route, timestamp)) return null;

  const { primary, shadow, native_minute: sample, fail_safe: guard } = route;
  const ids = [...new Set([...(primary.proposal ?? []), ...(shadow.proposal ?? [])].map(row => row.equipment_id))].sort();
  const measured = sample ? power(sample.measured_kw) + " measured" : "No complete readings at decision time";
  const result = evaluation(route);
  if (inspect) return <div className="charging-observation-strip">
    <strong>Charger observation</strong>
    <time dateTime={timestamp}>{new Date(timestamp).toLocaleTimeString("en-GB")}</time>
    <span>{measured}</span><span>Fail-safe · {result}</span><span>No dispatch</span>
    <button className="btn text" onClick={inspect}>Compare proposals</button>
  </div>;

  const preview = guard.state === "evaluated" && guard.verified && !guard.phase_limit_exceeded &&
    route.selected === "primary" && ["passed", "would_correct"].includes(guard.outcome ?? "") ? guard.preview : undefined;
  return <section className="charging-comparison" aria-label="Charger observation">
    <h4>Charger allocation <span>Observation only · No dispatch</span></h4>
    <p>{measured}{sample && <> across {sample.outlets} outlets · {sample.occupied} in use · {power(sample.solar_kw)} solar</>}</p>
    <dl>
      {([["Primary",primary],["Shadow",shadow]] as const).map(([label,lane]) =>
        <div key={label}><dt>{label}{lane.instance && <small>{models[lane.instance] ?? lane.instance}</small>}</dt>
          <dd>{allocation(lane)}</dd></div>)}
      <div><dt>Fail-safe<small>{route.selected === "primary" ? "Primary proposal only" : "No proposal selected"}</small></dt>
        <dd>{result}</dd></div>
    </dl>
    <p>Proposals include standby limits. The check covers charger allocations only. Building protection remains unverified.</p>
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
