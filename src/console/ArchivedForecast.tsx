import { useEffect, useState } from "react";
import { DeploymentSeries } from "./DeploymentSeries";
import { readJson } from "./readJson";
import { fieldName, clockTime } from "./CycleReadings";

type Param = { parameter_type_id?: string; measurement_unit?: string };
type Entity = { entity_type_id?: string; parameters?: Record<string, Param> };
type Vintage = {
  issued_at: string;
  generated: boolean;
  quality: string;
  unit: string;
  intervals: { period_start: string; period_end: string; value: number }[];
};
type Response = { site_id: string; source_status: string; vintages: Vintage[] };
type Chart = { id: string; name: string; series: Vintage };

function seriesUrl(site: string, entity: string, id: string, query: URLSearchParams) {
  return "/telemetry-api/api/measurements/sites/" + site + "/forecasts/" +
    encodeURIComponent(entity) + "/" + encodeURIComponent(id) + "/series?" + query;
}

// Charging algorithms do not use a forecast in their decision receipt. Look
// for a real publication on the active collector's consumption channel.
export function consumptionChannel(entities: unknown) {
  for (const [entity, data] of Object.entries((entities || {}) as Record<string, Entity>)) {
    if (data?.entity_type_id !== "forecast_service") continue;
    for (const [id, p] of Object.entries(data.parameters || {})) {
      if (p?.parameter_type_id === "power_consumption_prediction" && p.measurement_unit === "kW")
        return { entity, id };
    }
  }
}

export async function latestPublication(
  site: string, entity: string, id: string, signal: AbortSignal, now = Date.now(),
) {
  const start = now - 17 * 60000;
  const query = new URLSearchParams({
    from_ts: new Date(start).toISOString(),
    until_ts: new Date(now).toISOString(),
    limit: "18",
  });
  const data = await readJson<Response>(seriesUrl(site, entity, id, query), signal);
  if (data.site_id !== site || data.source_status !== "linked") return;
  return data.vintages.filter(v => {
    const time = Date.parse(v.issued_at);
    return time >= start && time <= now && v.generated === false &&
      v.quality === "available" && v.unit === "kW" && v.intervals.some(i =>
        Number.isFinite(i.value) && Date.parse(i.period_start) <= now && now < Date.parse(i.period_end));
  }).sort((a,b) => Date.parse(b.issued_at) - Date.parse(a.issued_at))[0]?.issued_at;
}

// Load the other channels only when inspecting a specific publication.
export function ArchivedForecast({
  site,
  issued,
  entities,
}: {
  site: string;
  issued: string;
  entities: unknown;
}) {
  const sources = Object.entries(
    (entities || {}) as Record<string, Entity>,
  ).flatMap(([entity, data]) =>
    data?.entity_type_id === "forecast_service"
      ? Object.entries(data.parameters || {}).map(([id, p]) => ({
          entity,
          id,
          name: p?.parameter_type_id || id,
          unit: p?.measurement_unit,
        }))
      : [],
  );
  const key = JSON.stringify([site, issued, sources]);
  const [result, setResult] = useState<{ key: string; charts: Chart[] }>();
  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({
      from_ts: issued,
      until_ts: new Date(Date.parse(issued) + 1000).toISOString(),
      limit: "1",
    });
    async function read({ entity, id, name, unit }: (typeof sources)[number]) {
      const url = seriesUrl(site, entity, id, query);
      const response = await readJson<Response>(url, abort.signal);
      if (response.site_id !== site || response.source_status !== "linked")
        return;
      const series = response.vintages.find(
        (v) =>
          Date.parse(v.issued_at) === Date.parse(issued) &&
          v.generated === false &&
          v.quality === "available" &&
          v.unit === unit &&
          v.intervals.length > 0,
      );
      if (series) return { id, name, series };
    }
    void Promise.all(
      sources.map((source) => read(source).catch(() => undefined)),
    ).then((rows) => {
      if (!abort.signal.aborted)
        setResult({ key, charts: rows.filter((row): row is Chart => !!row) });
    });
    return () => abort.abort();
  }, [key]);
  const charts = result?.key === key ? result.charts : undefined;
  return (
    <>
      <p>Forecast received at {clockTime(issued)} · Telemetry</p>
      {!charts ? (
        <p role="status">Loading forecast…</p>
      ) : (
        <>
          {charts.length < sources.length || !charts.length ? (
            <p role="alert">Some forecast channels are unavailable.</p>
          ) : null}
          {charts.map(({ id, name, series }) => (
            <DeploymentSeries
              key={id}
              title={fieldName(name)}
              unit={series.unit}
              points={series.intervals.map((v) => ({
                start: v.period_start,
                end: v.period_end,
                value: v.value,
              }))}
            />
          ))}
        </>
      )}
    </>
  );
}
