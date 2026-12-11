import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BatteryCharging } from "lucide-react";
import { chargingTargetRisk, type ChargingAlertPlan, type StateOfChargeReading } from "./consumerAlerts";
import { readJson } from "./readJson";

function readPlans(node: HTMLElement): ChargingAlertPlan[] {
  return JSON.parse(node.dataset.consumerChargingPlans ?? "[]") as ChargingAlertPlan[];
}

const percentage = (value: number) => Math.round(value * 100) + "%";

export function ConsumerChargeAlert({ node, read = readJson }: { node: HTMLElement; read?: typeof readJson }) {
  const [plans, setPlans] = useState(() => readPlans(node));
  const [readings, setReadings] = useState<Record<string, StateOfChargeReading>>({});
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const sync = () => setPlans(readPlans(node));
    node.addEventListener("consumer-charging-plans", sync);
    sync();
    return () => node.removeEventListener("consumer-charging-plans", sync);
  }, [node]);

  const channels = useMemo(() => [...new Set(plans.flatMap(plan => plan.socChannel ? [plan.socChannel] : []))],
    [plans]);
  useEffect(() => {
    const abort = new AbortController();
    const update = async () => {
      if (document.hidden) return;
      const time = Date.now();
      setNow(time);
      const active = new Set(plans.filter(plan =>
        Date.parse(plan.startsAt) <= time && time < Date.parse(plan.endsAt)).map(plan => plan.socChannel));
      const data = await Promise.allSettled(channels.filter(id => active.has(id)).map(async id => [
        id, await read<StateOfChargeReading>(`/telemetry-api/api/measurements/capabilities/${encodeURIComponent(id)}/latest`, abort.signal),
      ] as const));
      if (!abort.signal.aborted) setReadings(Object.fromEntries(data.flatMap(item => item.status === "fulfilled" ? [item.value] : [])));
    };
    void update();
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [channels, plans, read]);

  const risks = plans.flatMap(plan => {
    const risk = chargingTargetRisk(plan, readings[plan.socChannel || ""], now);
    return risk ? [{ plan, risk }] : [];
  });
  if (!risks.length) return null;

  return <details className="configuration-notice charging-alert-notice">
    <summary aria-label="Charge target at risk" title="Charge target at risk">
      <BatteryCharging aria-hidden="true" />
    </summary>
    <div className="configuration-popover">
      <h3>Charge target at risk</h3>
      <ul className="charging-alert-plans">
        {risks.map(({ plan, risk }) => <li key={plan.occurrenceId}>
          <strong>{plan.title}</strong>
          <small>Target {percentage(plan.target)} · {risk.basis === "observed" ? "Last measured charge" : "Planned arrival charge"} {percentage(risk.charge)}</small>
          <button type="button" className="btn text" data-alert-plan={plan.occurrenceId} data-alert-asset={plan.assetId}>
            View plan <ArrowRight size={15} aria-hidden="true" />
          </button>
        </li>)}
      </ul>
    </div>
  </details>;
}
