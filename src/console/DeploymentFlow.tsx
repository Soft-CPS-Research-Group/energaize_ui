import { readJson } from './readJson';
export { readJson } from './readJson';
import { useEffect, useRef, useState } from "react";
import {Radio} from "lucide-react";
import { runtimeRequest } from "../api/runtimeApi";
import { MessageEquipment, type MeasurementNames, type PerceptaMessage } from "./PerceptaMessages";
import {
  clockTime,
  cyclePeriod,
  cycleRefreshSeconds,
  FieldValues,
  fieldName,
} from "./CycleReadings";
import { ProposalReceipt } from "./DeploymentEvidence";
import { ArchivedForecast } from "./ArchivedForecast";
import type { ObservationRoute } from "./CycleObservation";
import { DeploymentSeries } from "./DeploymentSeries";
import { stamp } from "./deploymentModel";

type ObjectData = Record<string, unknown>;
const object = (v: unknown): ObjectData =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as ObjectData) : {};
export interface Cycle {
  id: string;
  timestamp: string;
  payload: ObjectData;
  truncated: boolean;
  inference_decision?: ObjectData;
  calculations?: PerceptaMessage["calculations"];
  writer?: string;
}
export interface Feed {
  site_id: string;
  available: boolean;
  messages: Cycle[];
  checked_at: string;
  owner?: string | null;
  period_seconds?: number;
  instance_id?: string;
  measurement_names?: MeasurementNames;
}

export function useObservation<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  delay: number | ((value?: T) => number),
  enabled = true,
) {
  const [state, setState] = useState<{
    key: string;
    value?: T;
    error?: string;
  }>();
  const interval = useRef(delay);
  interval.current = delay;
  const fixedDelay = typeof delay === "number" ? delay : undefined;
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    async function poll() {
      if (busy || abort.signal.aborted || document.hidden) return;
      clearTimeout(timer);
      busy = true;
      let value: T | undefined;
      try {
        value = await load(abort.signal);
        if (!abort.signal.aborted) setState({ key, value });
      } catch (e) {
        if (!abort.signal.aborted)
          setState({ key, error: (e as Error).message });
      } finally {
        busy = false;
        if (!abort.signal.aborted && !document.hidden)
          timer = setTimeout(
            poll,
            typeof interval.current === "number"
              ? interval.current
              : interval.current(value),
          );
      }
    }
    function visibility() {
      clearTimeout(timer);
      if (!document.hidden) void poll();
    }
    document.addEventListener("visibilitychange", visibility);
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [key, load, fixedDelay, enabled]);
  return enabled && state?.key === key ? state : undefined;
}

export async function feed(
  site: string,
  archive: boolean,
  summary: boolean,
  signal: AbortSignal,
  cycle?: string,
) {
  // The previous completed receipt can arrive after the newest output is captured.
  const count = cycle ? 1 : summary ? (archive ? 1 : 2) : 8;
  const query = new URLSearchParams({limit: String(count)});
  if (cycle) query.set("cycle", cycle);
  const batch = archive
    ? await readJson<Feed>(
        `/telemetry-api/api/measurements/sites/${site}/cycle-archive?limit=${count}&summary=${summary}`,
        signal,
      )
    : await runtimeRequest<Feed>(
        `/api/runtime/percepta/sites/${site}/messages?${query}`,
        { signal },
      );
  if (batch.site_id !== site || !Array.isArray(batch.messages))
    throw Error("Unexpected house in cycle response");
  return batch;
}
export function deviceReadings(cycle?: Cycle) {
  return Object.fromEntries(
    Object.entries(object(cycle?.payload.entities)).filter(([, raw]) => {
      const entity = object(raw);
      return (
        typeof entity.entity_type_id === "string" &&
        !["energy_market", "forecast_service", "community"].includes(
          entity.entity_type_id,
        )
      );
    }),
  );
}
export function hasDeviceSamples(cycle?: Cycle) {
  return Object.values(deviceReadings(cycle)).some((raw) =>
    Object.values(object(object(raw).parameters)).some((value) => {
      const entry = object(value);
      return (
        entry.generated === false &&
        Array.isArray(entry.final_values) &&
        entry.final_values.some((v) => object(v).value != null)
      );
    }),
  );
}
export function receivedForecasts(cycle?: Cycle) {
  return Object.values(object(cycle?.payload.entities)).flatMap((raw) => {
    const entity = object(raw);
    if (entity.entity_type_id !== "forecast_service") return [];
    return Object.entries(object(entity.parameters)).flatMap(([id, value]) => {
      const entry = object(value);
      if (entry.generated !== false || !Array.isArray(entry.final_values))
        return [];
      const intervals = entry.final_values
        .map(object)
        .filter(
          (i) =>
            typeof i.value === "number" &&
            Number.isFinite(i.value) &&
            typeof i.period_start === "string" &&
            typeof i.period_end === "string",
        );
      return intervals.length
        ? [
            {
              id,
              name: String(entry.parameter_type_id || id),
              unit: String(entry.measurement_unit || ""),
              intervals,
            },
          ]
        : [];
    });
  });
}
export function recent(
  cycle: Cycle | undefined,
  period: number | undefined,
  now = Date.now(),
) {
  const age = cycle && now - Date.parse(cycle.timestamp);
  return (
    typeof age === "number" &&
    age >= -5000 &&
    age <= Math.max(90, (period || 60) * 2 + 30) * 1000
  );
}

// A 15-minute publication only appears in one of the minute cycles.
// Match Runtime's 17-minute archive window, including the quarter boundary.
export function forecastPublication(receipt?: ObservationRoute, now = Date.now()) {
  const forecast = receipt?.forecast;
  if (!receipt || !forecast || !Number.isFinite(forecast.net_kw)) return;
  const target = Date.parse(forecast.target), issued = Date.parse(forecast.published);
  const end = Date.parse(receipt.timestamp);
  if (target % 900000 === 0 && target <= issued && issued <= end && end <= now + 5000 &&
      now - issued <= 17 * 60000 && now < target + 30 * 60000)
    return forecast.published;
}

type FlowProps = {
  publication?: string;
  kind: string;
  batch?: Feed;
  error?: string;
  periodSeconds?: number;
  measurementNames?: MeasurementNames;
  recordedCycle?: string;
};
const archiveKinds = ["archive", "write", "read"];
export function CycleFlow({
  kind,
  batch,
  error,
  periodSeconds,
  measurementNames,
  recordedCycle,
  publication,
}: FlowProps) {
  const [pinned, setPinned] = useState<Cycle>();
  if (error) return <p role="alert">{error}</p>;
  if (!batch) return <p role="status">Loading cycles…</p>;
  const forecasts = kind === "delivery" || kind === "publish",
    decision = kind === "decision" || kind === "request";
  const rows = batch.messages.filter((m) =>
    forecasts
      ? receivedForecasts(m).length > 0
      : decision
        ? !!m.inference_decision
        : true,
  );
  if (forecasts && !pinned && publication &&
      !rows.some(row => Date.parse(row.timestamp) >= Date.parse(publication))) {
    return <ArchivedForecast site={batch.site_id} issued={publication}
      entities={batch.messages[0]?.payload.entities}/>;
  }
  const current = pinned || rows[0],
    period = cyclePeriod(
      periodSeconds ?? batch.period_seconds,
      batch.messages[0]?.payload,
    );
  const labels = batch.measurement_names ?? measurementNames ?? {};
  return (
    <>
      {!recordedCycle && <div className="cycle-timing">
        <div>
          <span>Page check</span>
          <strong>
            Every {cycleRefreshSeconds(periodSeconds ?? batch.period_seconds)}{" "}
            seconds
          </strong>
        </div>
        <div>
          <span>Last checked</span>
          <strong>
            <time dateTime={batch.checked_at}>
              {clockTime(batch.checked_at)}
            </time>
          </strong>
        </div>
        <div>
          <span>House cycle</span>
          <strong>{period ? period + " seconds" : "Unknown"}</strong>
        </div>
        <div>
          <span>
            Latest{" "}
            {decision ? "decision" : forecasts ? "forecast cycle" : "cycle"}
          </span>
          <strong>{clockTime(rows[0]?.timestamp)}</strong>
        </div>
      </div>}
      <p>
        {forecasts
          ? "Forecasts and device readings are both inputs to Percepta. Each cycle uses the forecasts already received for its time window."
          : decision
            ? kind === "request"
              ? "Cycles with a recorded inference exchange."
              : "Proposals returned by inference for this house’s cycles."
            : archiveKinds.includes(kind)
              ? "Cycles stored in this house’s MongoDB collection."
              : kind === "observations"
                ? "Equipment readings in the cycle assembled by Percepta. Generated values and missing readings are marked."
                : "Percepta publishes a copy of the assembled cycle to RabbitMQ for archiving. The inference request travels separately over HTTP."}
      </p>
      {!current ? (
        <p role="status">
          {recordedCycle ? "No matching proposal for the selected cycle · " + stamp(recordedCycle) : forecasts
            ? "No received forecasts in the latest cycles."
            : decision
              ? "No recorded inference response in the latest cycles."
              : "No recorded cycles for this house."}
        </p>
      ) : (
        <div className={recordedCycle ? "cycle-reader recorded-cycle" : "cycle-reader"}>
          {!recordedCycle && <aside className="cycle-picker"><header><strong>Recent cycles</strong><small>{rows.length} shown</small></header>
            <nav aria-label="Recent cycles">
            {rows.map((m) => (
              <button
                type="button"
                key={m.id}
                onClick={() => setPinned(m)}
                aria-current={m.id === current.id ? "true" : undefined}
              >
                {clockTime(m.timestamp)}
              </button>
            ))}
          </nav><footer><button className="cycle-follow" type="button" aria-pressed={!pinned} onClick={()=>setPinned(pinned ? undefined : current)}><Radio size={15}/>{pinned ? "Follow latest" : "Following latest"}</button></footer></aside>}
          <article className="deployment-cycle">
            <h4>
              {new Date(current.timestamp).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
              })}{" "}
              · {clockTime(current.timestamp)}
            </h4>
            {current.truncated ? (
              <p>Payload exceeds the preview limit.</p>
            ) : (
              <>
                {forecasts ? (
                  receivedForecasts(current).map((f) => (
                    <DeploymentSeries key={f.id} title={fieldName(labels[f.id]?.measurement || f.name)} unit={f.unit}
                      points={f.intervals.map(v=>({start:String(v.period_start),end:String(v.period_end),value:Number(v.value)}))}/>
                  ))
                ) : kind === "request" || kind === "observations" ? (
                  <MessageEquipment
                    entities={
                      kind === "request"
                        ? current.payload.entities
                        : deviceReadings(current)
                    }
                    names={labels}
                  />
                ) : decision ? (
                  <>
                    <ProposalReceipt decision={current.inference_decision || {}}/>
                  </>
                ) : (
                  <>
                    {!!current.payload.entities && (
                      <MessageEquipment
                        entities={current.payload.entities}
                        names={labels}
                      />
                    )}
                    {Object.entries(current.payload)
                      .filter(
                        ([key]) =>
                          !["entities", "period_start", "period_end"].includes(
                            key,
                          ),
                      )
                      .map(([key, value]) => (
                        <details key={key}>
                          <summary>{fieldName(key)}</summary>
                          <FieldValues value={value} />
                        </details>
                      ))}
                  </>
                )}
                <details>
                  <summary>Original JSON</summary>
                  <pre>
                    {JSON.stringify(
                      decision
                        ? {
                            cycle: current.payload,
                            decision: current.inference_decision,
                          }
                        : current.payload,
                      null,
                      2,
                    )}
                  </pre>
                </details>
              </>
            )}
          </article>
        </div>
      )}
    </>
  );
}
