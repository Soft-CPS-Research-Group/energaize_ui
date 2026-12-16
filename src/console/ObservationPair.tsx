import { useState, useEffect, useRef } from "react";
import { runtimeRequest } from "../api/runtimeApi";
import type { ChargingReplay } from "./DailyChargingReplay";
import type { ObservationRoute } from "./CycleObservation";
import type { GraphNode, InferenceService } from "./deploymentModel";

type Role = "primary" | "shadow";
type Selection = { primary: string; shadow: string | null; revision: string };
type Pair = Selection & {
  available: true;
  scope?: string;
  choices: string[];
  last?: ObservationRoute | null;
  daily_replay?: ChargingReplay | null;
};
type Response = Pair | { available: false };

const names: Record<string, string> = {
  without_flex: "Boavista · without flexibility",
  with_flex: "Boavista · with flexibility",
  connected_minimum_v1: "Boavista · connected vehicles",
  connected_reserve_one_v1: "Boavista · reserve for one arrival",
  connected_reserve_two_v2: "Boavista · reserve for two arrivals",
  shared_bb_v2: "São Mamede · shared 25 kW",
  without_virtual_battery: "São Mamede · without virtual battery",
  breaker_only: "São Mamede · breaker only",
  self_consumption: "Self-consumption",
  forecast_balance: "Forecast balance",
  peak_shaving: "Peak shaving at 80%",
};
const label = (name: string | null) =>
  name ? names[name] || name.replaceAll("_", " ") : "Off";
const roleOf = (kind: InferenceService): Role =>
  kind === "controller" ? "primary" : "shadow";

export function useObservationPair(siteId: string) {
  const path =
    "/api/runtime/sites/" +
    siteId +
    "/observation-policy?placement=cloud&role=pair";
  const [result, setResult] = useState<Response>();
  const pair = result?.available ? result : undefined;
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
          setResult(result);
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
      setResult(result);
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
  return { pair, cycle, busy, error, save, loaded: !!result };
}
type Observation = ReturnType<typeof useObservationPair>;

export function observationNode(
  node: GraphNode,
  { pair, cycle, error }: Observation,
) {
  if (
    (node.kind !== "controller" && node.kind !== "controller_secondary") ||
    !pair ||
    node.tone === "error" ||
    node.component?.health === "unhealthy" ||
    node.state === "Move pending"
  )
    return;
  const role = roleOf(node.kind);
  const off = !pair[role];
  const active = !off && cycle?.[role].state === "proposed";
  return {
    state: label(pair[role])
      .replace(/^.* · /, "")
      .replace(/^./, (c) => c.toUpperCase()),
    active,
    tone: error || (!off && cycle && !active) ? "warning" : undefined,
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
}: {
  kind: InferenceService;
  observation: Observation;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Selection>();
  const [saveError, setSaveError] = useState("");
  const { pair, busy, error, save } = observation;
  const role = roleOf(kind);
  if (!pair) return null;
  const stale = !!draft && pair.revision !== draft.revision;
  const selected = draft || pair;
  const changed =
    selected.primary !== pair.primary || selected.shadow !== pair.shadow;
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
            .filter((name) => role === "primary"
              ? !["connected_minimum_v1", "connected_reserve_two_v2"].includes(name)
              : name !== pair.primary)
            .map((name) => (
              <option key={name} value={name}>
                {label(name)}
              </option>
            ))}
        </select>
      </label>
      {role === "primary" && selected.shadow !== pair.shadow && !stale && (
        <p role="status">
          Saving will move {label(selected.shadow)} to secondary inference.
        </p>
      )}
      {(error || saveError) && !stale && (
        <p role="alert">{error || saveError}</p>
      )}
      {stale && (
        <p role="alert">
          Selection changed. Reload the current selection before saving.
        </p>
      )}
      <div className="deployment-dialog-actions">
        {stale && (
          <button
            type="button"
            className="btn text"
            disabled={busy}
            onClick={() => {
              setDraft(undefined);
              setSaveError("");
            }}
          >
            Reload selection
          </button>
        )}
        <button
          className="btn primary"
          disabled={!changed || busy || stale || !!error}
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
