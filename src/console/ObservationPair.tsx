import { useEffect, useRef, useState } from "react";
import { runtimeRequest } from "../api/runtimeApi";
import type { ChargingRoute } from "./ChargingObservation";

type Pair = {
  available: boolean;
  scope: "hq" | "sm" | "battery";
  choices: string[];
  primary: string;
  shadow: string | null;
  revision: string;
  restrictions: string[];
  last?: (ChargingRoute & { projection?: { max_age_s: number } | null }) | null;
};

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
  disabled: "Off",
  no_proposal: "No primary proposal",
  would_correct: "Would correct",
  would_block: "Would block",
};
const label = (name: string) => names[name] || name.replaceAll("_", " ");
const power = (value?: number) => value == null ? "—" : value.toLocaleString("en-GB", {maximumFractionDigits: 3})+" kW";

function Latest({ pair }: { pair: Pair }) {
  const last = pair.last;
  if (!last || !Number.isFinite(Date.parse(last.timestamp)) || Date.now()-Date.parse(last.timestamp)>125000)
    return <span>Waiting for a recent cycle</span>;
  const lane = (value: ChargingRoute["primary"]) => value.state === "proposed"
    ? power(value.allocation_kw ?? value.proposal?.[0]?.value) : label(value.state);
  const review = last.fail_safe;
  return <div className="pair-cycle">
    <time dateTime={last.timestamp}>{new Date(last.timestamp).toLocaleTimeString()}</time>
    <span>Primary <b>{lane(last.primary)}</b></span>
    <span>Shadow <b>{lane(last.shadow)}</b></span>
    <span>Fail-safe <b>{review.phase_limit_exceeded ? "Phase limit exceeded" : label(review.outcome || review.state)}</b>
      {pair.scope==="battery" && review.preview?.length===1 && " · "+power(review.preview[0].value)}
    </span>
    {last.projection && <span>Oldest reading {Math.ceil(last.projection.max_age_s/60)} min</span>}
  </div>;
}

export function ObservationPair({ siteId }: { siteId: string }) {
  const path = "/api/runtime/sites/"+siteId+"/observation-policy?placement=cloud&role=pair";
  const [pair, setPair] = useState<Pair>();
  const [draft,setDraft] = useState<{primary:string;shadow:string;revision:string}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [saveError,setSaveError] = useState("");
  const request = useRef(0);
  useEffect(()=>{
    if (busy) return;
    const controller = new AbortController();
    async function read() {
      const current = ++request.current;
      try {
        const result = await runtimeRequest<Pair>(path,{signal:controller.signal});
        if(current===request.current && !controller.signal.aborted) {
          setPair(result);
          setError("");
        }
      } catch {
        if(current===request.current && !controller.signal.aborted)
          setError("Observation status unavailable");
      }
    }
    void read();
    const timer=setInterval(read,30000);
    return ()=>{controller.abort(); clearInterval(timer);};
  },[path,busy]);
  if (!pair?.available) return null;
  const {primary,shadow,revision}=draft || {...pair,shadow:pair.shadow || ""};
  const stale=revision!==pair.revision;
  async function save(){
    if(!draft || busy || stale || draft.primary===draft.shadow) return;
    ++request.current;
    setBusy(true);
    setSaveError("");
    try {
      setPair(await runtimeRequest<Pair>(path,{method:"PUT",body:JSON.stringify({
        primary:draft.primary,shadow:draft.shadow||null,expected_revision:draft.revision,
      })}));
      setDraft(undefined);
      setError("");
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not save this pair");
    } finally {setBusy(false);}
  }
  return <section className="observation-pair" aria-label="Observation algorithms">
    <header><strong>Observation only</strong>
      <span>{pair.scope==="battery" ? "Interval estimates · positive means charging" : "Charger limits only"} · No dispatch</span>
      {pair.restrictions.map(reason=><strong key={reason}>{label(reason)}</strong>)}
    </header>
    <div className="pair-controls">
      <label>Primary<select value={primary} disabled={busy || stale} onChange={event=>{
        const next=event.target.value;
        setDraft({primary:next,shadow:next===shadow ? primary : shadow,revision});
      }}>{pair.choices.map(name=><option key={name} value={name}>{label(name)}</option>)}</select></label>
      <label>Shadow<select value={shadow} disabled={busy || stale} onChange={event=>setDraft({primary,shadow:event.target.value,revision})}>
        <option value="">Off</option>
        {pair.choices.filter(name=>name!==primary).map(name=><option key={name} value={name}>{label(name)}</option>)}
      </select></label>
      <button type="button" className="btn" disabled={!draft || busy || stale || !!error || (primary===pair.primary && shadow===(pair.shadow||""))} onClick={()=>void save()}>
        {busy ? "Saving…" : "Save comparison"}
      </button>
      {draft && <button className="btn text" disabled={busy} onClick={()=>{setDraft(undefined); setSaveError("");}}>Reset</button>}
    </div>
    {saveError && !stale && <span role="alert">{saveError}</span>}
    {stale && <span role="alert">Selection changed. Reset to load the latest settings.</span>}
    {error ? <span role="alert">{error}</span> : draft ? <span>Current selection · {label(pair.primary)} / {label(pair.shadow || "disabled")}</span> : <Latest pair={pair}/>}
  </section>;
}
