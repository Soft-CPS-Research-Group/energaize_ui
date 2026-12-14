import { useState, useEffect, useRef } from "react";
import { runtimeRequest } from "../api/runtimeApi";
import type { ChargingRoute } from "./ChargingObservation";
import type { GraphNode } from "./deploymentModel";

type Role = "primary" | "shadow" | "guard";
type Selection = { primary: string; shadow: string | null; revision: string };
type Pair = Selection & {
  available: true;
  scope: "hq" | "sm" | "battery";
  choices: string[];
  restrictions: string[];
  last?: (ChargingRoute & { projection?: { max_age_s: number } | null }) | null;
};
type Response = Pair | { available: false };

const names: Record<string, string> = {
  without_flex: "Boavista · without flexibility",
  with_flex: "Boavista · with flexibility",
  without_virtual_battery: "São Mamede · without virtual battery",
  breaker_only: "São Mamede · breaker only",
  self_consumption: "Self-consumption",
  forecast_balance: "Forecast balance",
  peak_shaving: "Peak shaving at 80%",
  missing_phase_data: "Phase readings missing",
  unverified_battery_flows: "Battery flows unconfirmed",
  invalid_or_stale_inputs: "Missing or stale readings",
  missing_forecast: "Forecast unavailable",
  withheld: "Preview withheld",
  passed: "Passed",
  disabled: "Off",
  no_proposal: "No primary proposal",
  would_correct: "Would correct",
  would_block: "Would block",
};
const label = (name: string | null) =>
  name ? names[name] || name.replaceAll("_", " ") : "Off";
const power = (value?: number) =>
  value == null
    ? "—"
    : value.toLocaleString("en-GB", { maximumFractionDigits: 3 }) + " kW";
const roleOf = (kind: string): Role | undefined =>
  kind === "controller"
    ? "primary"
    : kind === "controller_secondary"
      ? "shadow"
      : kind === "fail_safe" || kind === "supervisor"
        ? "guard"
        : undefined;

export function useObservationPair(siteId: string) {
  const path =
    "/api/runtime/sites/" +
    siteId +
    "/observation-policy?placement=cloud&role=pair";
  const [pair, setPair] = useState<Pair>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    async function read() {
      if (document.hidden) return;
      const current = ++request.current;
      try {
        const result = await runtimeRequest<Response>(path, {
          signal: controller.signal,
        });
        if (current === request.current && !controller.signal.aborted) {
          setPair(result.available ? result : undefined);
          setError("");
        }
      } catch {
        if (current === request.current && !controller.signal.aborted)
          setError("Observation status unavailable");
      }
    }
    void read();
    const timer = setInterval(read, 30000);
    document.addEventListener("visibilitychange", read);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [path, busy]);
  async function save(draft: Selection) {
    if (
      !pair ||
      busy ||
      error ||
      draft.revision !== pair.revision ||
      draft.primary === draft.shadow
    )
      throw Error("Reload the current selection.");
    ++request.current;
    setBusy(true);
    try {
      const result = await runtimeRequest<Response>(path, {
        method: "PUT",
        body: JSON.stringify({
          primary: draft.primary,
          shadow: draft.shadow,
          expected_revision: draft.revision,
        }),
      });
      if (
        !result.available ||
        result.primary !== draft.primary ||
        result.shadow !== draft.shadow
      )
        throw Error("Could not confirm the selection.");
      setPair(result);
    } finally {
      setBusy(false);
    }
  }
  const last = pair?.last;
  const age = last ? Date.now() - Date.parse(last.timestamp) : NaN;
  const cycle =
    !error &&
    last &&
    age >= 0 &&
    age <= 125000 &&
    last.mode === "observe" &&
    last.dispatched === false &&
    last.dispatch_authorized === false &&
    last.physical_validation === false
      ? last
      : undefined;
  return { pair, cycle, busy, error, save };
}
type Observation = ReturnType<typeof useObservationPair>;

function verdict(last: ChargingRoute) {
  const guard = last.fail_safe;
  if (guard.phase_limit_exceeded) return "Phase limit exceeded";
  if (
    guard.state === "evaluated" &&
    guard.outcome === "passed" &&
    !guard.verified
  )
    return "Unverified";
  return label(guard.outcome || guard.state);
}

export function observationNode(
  node: GraphNode,
  { pair, cycle, error }: Observation,
) {
  const role = roleOf(node.kind);
  // A physical guard awaiting its own configuration can coexist with a
  // completed simulation. Keep the warning and show both in the inspector.
  const pendingGuard = role === "guard" && node.component?.state === "awaiting_configuration";
  if (
    !role ||
    !pair ||
    node.tone === "error" ||
    (node.component?.health === "unhealthy" && !(pendingGuard && cycle)) ||
    node.state === "Move pending"
  )
    return;
  const off = role === "shadow" && !pair.shadow;
  const active =
    !!cycle &&
    (role === "guard"
      ? cycle.selected === "primary" &&
        [
          "passed",
          "withheld",
          "would_correct",
          "would_block",
          "evaluated",
        ].includes(cycle.fail_safe.state)
      : !off && cycle[role].state === "proposed");
  const state =
    role === "guard"
      ? cycle
        ? verdict(cycle) === "Passed"
          ? "Simulation · Passed"
          : verdict(cycle)
        : "Awaiting cycle"
      : label(pair[role])
          .replace(/^.* · /, "")
          .replace(/^./, (c) => c.toUpperCase());
  const warning =
    pendingGuard || !!error ||
    (!off &&
      !!cycle &&
      (!active || (role === "guard" && verdict(cycle) !== "Passed")));
  return {
    state,
    active,
    tone: warning ? "warning" : undefined,
    signal:
      error ||
      (active
        ? "Recent simulation"
        : off
          ? "Disabled"
          : "No recent simulation"),
  };
}

export function ObservationSettings({
  kind,
  observation,
  onSaved,
  inspect,
}: {
  kind: string;
  observation: Observation;
  onSaved: () => void;
  inspect: (timestamp: string) => void;
}) {
  const [draft, setDraft] = useState<Selection>();
  const [saveError, setSaveError] = useState("");
  const { pair, cycle, busy, error, save } = observation;
  const role = roleOf(kind);
  if (!pair || !role) return null;
  const stale = !!draft && pair.revision !== draft.revision;
  const selected = draft || pair;
  const other = role === "primary" ? "shadow" : "primary";
  const changed =
    selected.primary !== pair.primary || selected.shadow !== pair.shadow;
  const lane = role === "guard" ? undefined : cycle?.[role];
  const off = role === "shadow" && !pair.shadow;
  const review = cycle?.fail_safe;
  const restricted = pair.restrictions.length > 0;
  async function submit() {
    if (!draft || busy || stale || !changed) return;
    setSaveError("");
    try {
      await save(draft);
      onSaved();
    } catch (e) {
      setSaveError(
        e instanceof Error ? e.message : "Could not save this selection.",
      );
    }
  }
  return (
    <section className="deployment-policy">
      {role !== "guard" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="deployment-field">
            {role === "primary" ? "Algorithm" : "Shadow algorithm"}
            <select
              value={selected[role] || ""}
              disabled={busy || stale || !!error}
              onChange={(event) => {
                const next = event.target.value;
                setDraft({
                  primary: role === "primary" ? next : pair.primary,
                  shadow:
                    role === "shadow"
                      ? next || null
                      : next === pair.shadow
                        ? pair.primary
                        : pair.shadow,
                  revision: pair.revision,
                });
                setSaveError("");
              }}
            >
              {role === "shadow" && <option value="">Off</option>}
              {pair.choices
                .filter((name) => role === "primary" || name !== pair.primary)
                .map((name) => (
                  <option key={name} value={name}>
                    {label(name)}
                  </option>
                ))}
            </select>
          </label>
          {role === "primary" && selected.shadow !== pair.shadow && !stale ? (
            <p role="status">
              Saving will move {label(selected.shadow)} to secondary inference.
            </p>
          ) : (
            <p>
              {role === "primary" ? "Shadow" : "Primary"} · {label(pair[other])}
            </p>
          )}
          <p>
            {role === "primary"
              ? "Only this proposal goes to the fail-safe."
              : "The shadow runs for comparison only."}{" "}
            No commands are sent.
          </p>
          {saveError && !stale && <p role="alert">{saveError}</p>}
          {stale && (
            <p role="alert">
              Selection changed. Reload the current selection before saving.
            </p>
          )}
          <div className="deployment-dialog-actions">
            {draft && (
              <button
                type="button"
                className="btn text"
                disabled={busy}
                onClick={() => {
                  setDraft(undefined);
                  setSaveError("");
                }}
              >
                {stale ? "Reload selection" : "Reset"}
              </button>
            )}
            <button
              className="btn primary"
              disabled={!changed || busy || stale || !!error}
            >
              {busy ? "Saving…" : "Save algorithm"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <strong>
            {pair.scope === "battery"
              ? "Battery power limits"
              : "Charger allocation limits"}
          </strong>
          <p>
            Checks {label(pair.primary)} in simulation. No commands are sent.
          </p>
        </>
      )}
      {restricted && (
        <p className="deployment-service-status" data-service-tone="warning">
          {pair.restrictions.map(label).join(" · ")}
        </p>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : changed ? (
        <p>
          Current algorithm ·{" "}
          {label(pair[role === "primary" ? "primary" : "shadow"])}
        </p>
      ) : off ? null : !cycle ? (
        <p>Waiting for a recent cycle</p>
      ) : (
        <div className="deployment-policy-result">
          <time dateTime={cycle.timestamp}>
            Last simulation ·{" "}
            {new Date(cycle.timestamp).toLocaleTimeString("en-GB")}
          </time>
          {lane ? (
            <strong>
              {lane.state === "proposed"
                ? power(lane.allocation_kw ?? lane.proposal?.[0]?.value)
                : label(lane.state)}
            </strong>
          ) : (
            <strong>
              {verdict(cycle)}
              {pair.scope === "battery" &&
                !restricted &&
                review?.preview?.length === 1 &&
                ["passed", "would_correct"].includes(review.state) &&
                " · " + power(review.preview[0].value)}
            </strong>
          )}
          {cycle.projection && (
            <span>
              Oldest reading {Math.ceil(cycle.projection.max_age_s / 60)} min ·
              Positive means charging
            </span>
          )}
          {cycle.allocation_only && (
            <button
              type="button"
              className="btn text"
              onClick={() => inspect(cycle.timestamp)}
            >
              Compare proposals
            </button>
          )}
        </div>
      )}
    </section>
  );
}
