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

// The Runtime buffer covers fewer than 15 minutes. Only request the precise
// publication confirmed by the decision receipt, using this site's channel IDs.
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
      const url =
        "/telemetry-api/api/measurements/sites/" +
        site +
        "/forecasts/" +
        encodeURIComponent(entity) +
        "/" +
        encodeURIComponent(id) +
        "/series?" +
        query;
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
