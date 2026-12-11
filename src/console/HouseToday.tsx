import { useEffect, useState } from "react";
import { readHouseToday, todayMetrics, todayWindow, type HouseTodayScope } from "./houseToday";
import { readJson } from "./readJson";

const labels = {
  consumption: "Consumption",
  production: "Production",
  gridImport: "Imported from grid",
};
const formatEnergy = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

export function HouseToday({ scope, read = readJson }: { scope: HouseTodayScope; read?: typeof readJson }) {
  const [view, setView] = useState<(Awaited<ReturnType<typeof readHouseToday>> & { zone: string }) | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const range = todayWindow(scope.timezone);
    const load = async () => {
      const result = await readHouseToday(scope, range, read, abort.signal);
      if (!abort.signal.aborted) setView({ ...result, zone: range.zone });
    };
    void load().catch(() => {
      if (!abort.signal.aborted) setView({ totals: { consumption: null, production: null, gridImport: null }, latest: null, failed: true, zone: range.zone });
    });
    const refresh = (afterReturn = false) => {
      const current = todayWindow(scope.timezone);
      if (current.start !== range.start) {
        setView(null);
        setReload(value => value + 1);
      } else if (afterReturn && current.end - range.end >= 5 * 60_000) {
        setReload(value => value + 1);
      }
    };
    const checkDay = window.setInterval(refresh, 60_000);
    const onVisibilityChange = () => { if (!document.hidden) refresh(true); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      abort.abort();
      window.clearInterval(checkDay);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [scope, read, reload]);

  const hasSources = todayMetrics.some(metric => scope.metrics[metric]?.length);
  return <section className="house-today" aria-labelledby="house-today-heading" aria-busy={hasSources && !view}>
    <header>
      <h2 id="house-today-heading">Today</h2>
      {view?.latest != null && <span>Last reading <time dateTime={new Date(view.latest).toISOString()} title={view.zone}>
        {new Intl.DateTimeFormat("en-GB", { timeZone: view.zone, hour: "2-digit", minute: "2-digit" }).format(view.latest)}
      </time></span>}
    </header>
    <dl>{todayMetrics.map(metric => {
      const total = view?.totals[metric];
      return <div key={metric}>
        <dt>{labels[metric]}</dt>
        <dd>{total ? <>{formatEnergy.format(total.kwh)} <small>kWh</small></> : "—"}</dd>
        {total && (total.partial || total.estimated) && <small className="house-today-quality">
          {total.partial ? "Partial readings" : "Estimated"}
        </small>}
      </div>;
    })}</dl>
    {hasSources && !view && <p role="status">Loading today’s readings…</p>}
    {(!hasSources || view && view.latest === null && !view.failed) && <p>No readings available for today yet.</p>}
    {view?.failed && <p role="status">Some readings are unavailable. <button type="button" className="btn text" onClick={() => setReload(value => value + 1)}>Try again</button></p>}
  </section>;
}
