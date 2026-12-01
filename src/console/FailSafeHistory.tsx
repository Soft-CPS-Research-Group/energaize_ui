import { useEffect, useState } from "react";
import { runtimeRequest } from "../api/runtimeApi";
import type { FailSafeMode } from "./deploymentModel";

const outcomes = {
  would_correct: "Would correct", would_block: "Would block", passed: "Passed",
  corrected: "Corrected", blocked: "Blocked", off: "Off",
};
type Evaluation = {
  id: string; at: string; cycle: string; outcome: keyof typeof outcomes; dispatch_authorized: boolean;
  reasons: {code: string; rule_id: string | null; reference: string | null}[];
  actions: {channel: string; equipment: string; proposed: number; revised: number | null; unit: string}[];
};
const receiptLabels = {
  gateway_accepted: "Gateway accepted the command",
  gateway_reported_adjustment: "Gateway reported a different applied value",
  gateway_rejected: "Gateway rejected the command",
  http_received_unconfirmed: "HTTP response received, acceptance unconfirmed",
  timeout_unknown: "Gateway timed out, outcome unknown",
  expired_unsent: "Authorisation expired before sending",
  outcome_unknown: "Delivery outcome unknown",
};
type DispatchHistory = {
  state: "not_configured" | "unavailable" | "empty" | "recorded";
  cycle_end: string | null;
  actions: {actuator: string; outcome: keyof typeof receiptLabels}[];
};
type History = {latest: Evaluation | null; flags: Evaluation[]; dispatch?: DispatchHistory | null};

function GatewayReceipts({dispatch}: {dispatch: DispatchHistory}) {
  if (dispatch.state !== "recorded") {
    const status = {
      not_configured: "No gateway receipt source configured for this house.",
      unavailable: "Gateway receipts are unavailable.",
      empty: "No gateway receipts in this period.",
    };
    return <p>{status[dispatch.state]}</p>;
  }
  return <>
    <p>Latest gateway receipts {dispatch.cycle_end && <time dateTime={dispatch.cycle_end}>
      {new Date(dispatch.cycle_end).toLocaleString()}
    </time>}</p>
    <ul>{dispatch.actions.map(a => <li key={a.actuator}>{a.actuator} · {receiptLabels[a.outcome] ?? "Unknown gateway response"}</li>)}</ul>
  </>;
}

function Decision({entry}: {entry: Evaluation}) {
  return <li>
    <strong>{outcomes[entry.outcome]}</strong>{" · "}
    <time dateTime={entry.at}>{new Date(entry.at).toLocaleString([], {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit"})}</time>
    <small>Cycle {entry.cycle}{entry.dispatch_authorized ? " · Dispatch authorised" : ""}</small>
    {entry.reasons.map((r, i) => <small key={i}>{[r.code.replaceAll("_", " "), r.rule_id, r.reference].filter(Boolean).join(" · ")}</small>)}
    {entry.actions.map(a => <small key={a.channel}>{a.equipment} · {a.channel}: {a.proposed}{a.revised !== null ? " → " + a.revised : ""} {a.unit}</small>)}
  </li>;
}

export function FailSafeHistory({site, mode}: {site: string; mode: FailSafeMode}) {
  const [history, setHistory] = useState<History>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const scope = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const data = await runtimeRequest<History>("/api/runtime/sites/" + encodeURIComponent(site)
          + "/fail-safe-history?mode=" + mode, {signal: scope.signal});
        if (!scope.signal.aborted) { setHistory(data); setFailed(false); }
      } catch {
        if (!scope.signal.aborted) setFailed(true);
      } finally {
        if (!scope.signal.aborted) timer = setTimeout(refresh, 30000);
      }
    }
    setHistory(undefined);
    setFailed(false);
    void refresh();
    return () => { scope.abort(); clearTimeout(timer); };
  }, [site, mode]);
  const last = history?.latest;
  return <section className="fail-safe-history" aria-label="Supervisor history">
    <h4>{mode === "enforce" ? "Enforcement" : mode === "observe" ? "Observations" : "Off-mode evaluations"} · last 24 hours</h4>
    {failed ? <p role="status">Supervisor history is unavailable.</p>
      : !history ? <p>Loading evaluations…</p>
      : !last ? <p>No evaluations recorded in this mode.</p>
      : <>
        <p>Latest decision</p><ul><Decision entry={last}/></ul>
        {history.flags.some(f => f.id !== last.id) && <>
          <p>Recent flags</p>
          <ul>{history.flags.filter(f => f.id !== last.id).map(f => <Decision key={f.id} entry={f}/>)}</ul>
        </>}
        {mode !== "off" && !history.flags.length && <p>No flagged cycles.</p>}
      </>}
    {mode === "enforce" && !failed && history && (history.dispatch
      ? <GatewayReceipts dispatch={history.dispatch}/>
      : <p>Gateway receipt history is unavailable from this Runtime.</p>)}
  </section>;
}
