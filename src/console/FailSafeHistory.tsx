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
type History = {latest: Evaluation | null; flags: Evaluation[]};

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
  </section>;
}
