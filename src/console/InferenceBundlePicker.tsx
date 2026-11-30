import { useEffect, useRef, useState } from "react";
import { runtimeRequest } from "../api/runtimeApi";

type Active = { instance_id: string; activation_id: string | null; model_id: string | null; bundle_revision: string | null };
type Policy = { id: string; job: string; name: string; device: string; revision: string };
type Observation = { archive_only?: boolean; instance_id: string; selection: null | { choice: string; name: string; digest: string; backend: string; last_frames?: number; last_evaluation?: string } };
type Summary = { active?: Active | null; observation?: Observation | null; trained?: Policy[]; installed?: string[]; errors: string[] };

export function InferenceBundlePicker({site, placement, role, device, instance, machine, state, detail}: {
  site: string; placement: string; role: "primary" | "fallback"; device?: string; instance: string;
  machine: string; state: string; detail?: string | null;
}) {
  const base = "/api/runtime/sites/" + encodeURIComponent(site);
  const query = "?" + new URLSearchParams({ placement, role });
  const installedQuery = "?" + new URLSearchParams({ placement, compatible_only: "true", ...(device ? {device} : {}) });
  const [summary, setSummary] = useState<Summary>({errors: []});
  const [revision, refresh] = useState(0);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const scope = useRef<AbortController>();
  const busy = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    const options = {signal: controller.signal};
    setSummary({errors: []});
    function update(part: Partial<Summary>, error?: string) {
      if (!controller.signal.aborted) setSummary(old => ({
        ...old, ...part, errors: error ? [...old.errors, error] : old.errors,
      }));
    }
    function checkInstance<T extends {instance_id: string}>(reply: T) {
      if (reply.instance_id !== instance) throw Error("Inference instance changed");
      return reply;
    }
    void runtimeRequest<Active>(base + "/active-bundle" + query, options)
      .then(checkInstance).then(active => update({active}))
      .catch(() => update({active: null}, "Live activation could not be confirmed."));
    void runtimeRequest<Observation>(base + "/observation-policy" + query, options)
      .then(checkInstance).then(observation => update({observation}))
      .catch(() => update({observation: null}, "Observation selection could not be confirmed."));
    void runtimeRequest<Policy[]>(base + "/training-policies" + query, options)
      .then(trained => update({trained})).catch(() => update({trained: []}, "AI Training catalogue is unavailable."));
    void runtimeRequest<string[]>(base + "/model-catalog" + installedQuery, options)
      .then(installed => update({installed})).catch(() => update({installed: []}, "Installed catalogue is unavailable."));
    return () => controller.abort();
  }, [base, query, installedQuery, instance, revision]);

  async function choose(value: string) {
    if (busy.current || !summary || !value) return;
    const separator = value.indexOf(":");
    const source = value.slice(0, separator);
    const id = value.slice(separator + 1);
    const training = source === "training";
    const selection = training ? summary.observation : summary.active;
    if (!selection) return;
    busy.current = true;
    setPending(value);
    setError("");
    const signal = scope.current?.signal;
    try {
      const body = training
        ? {instance_id: instance, choice: id, previous: summary.observation?.selection?.choice ?? null}
        : {instance_id: instance, model_id: id, expected_activation_id: summary.active?.activation_id ?? null};
      await runtimeRequest(base + (training ? "/observation-policy" : "/active-bundle") + query,
        {method: "PUT", signal, body: JSON.stringify(body)});
    } catch (e) {
      if (!signal?.aborted) setError((e as Error).message);
    } finally {
      busy.current = false;
      if (!signal?.aborted) { setPending(""); refresh(n => n + 1); }
    }
  }
  const observation = summary?.observation?.selection;
  const active = summary?.active;
  const archiveOnly = summary.observation?.archive_only === true;
  const selectedOption = summary.trained?.some(p => p.id === observation?.choice)
    ? "training:" + observation?.choice : "";
  return <>
    <label className="deployment-field">Inference bundle
      <select value={pending || selectedOption} disabled={(!summary.trained?.length && !summary.installed?.length) || !!pending} onChange={e => void choose(e.target.value)}>
        <option value="" disabled>Choose a bundle</option>
        {summary.trained?.map(p => <option key={"training:" + p.id} value={"training:" + p.id}
          disabled={!summary.observation || p.id === observation?.choice}>{p.name}{archiveOnly ? "" : " · Preview · " + p.job}</option>)}
        {summary.observation !== undefined && !archiveOnly && summary.installed?.map(id => <option key={"installed:" + id} value={"installed:" + id}
          disabled={!active || id === active.model_id}>{id} · Live control</option>)}
      </select>
    </label>
    {pending && <p role="status">Validating the selected bundle…</p>}
    <dl className="cycle-fields" aria-label="Inference summary">
      <div><dt>Service</dt><dd>{state} · {machine}</dd></div>
      {!archiveOnly && <div><dt>Active bundle</dt><dd>{active ? active.model_id ? [active.model_id, active.bundle_revision].filter(Boolean).join(" · ") : "None"  : active === null ? "Unconfirmed" : "Reading…"}</dd></div>}
      <div><dt>{archiveOnly ? "Replay policy" : "Observation policy"}</dt><dd>{observation ? observation.name + " · " + observation.backend
        : summary?.observation ? "None selected"  : summary.observation === null ? "Unconfirmed" : "Reading…"}</dd></div>
      {observation && <div><dt>Last evaluation</dt><dd>{observation.last_evaluation
        ? new Date(observation.last_evaluation).toLocaleString() + " · " + observation.last_frames + " intervals"
        : "Waiting for recorded frames"}</dd></div>}
    </dl>
    {detail && !archiveOnly && <p>{detail}</p>}
    {(observation || archiveOnly) && <p>Recorded frames produce proposals only.</p>}
    {summary.trained?.length === 0 && summary.installed?.length === 0 && !summary.errors.length &&
      <p>No compatible policies are available for this house.</p>}
    {error && <p role="alert">{error}</p>}
    {!!summary?.errors.length && <p role="status">{summary.errors.join(" ")} <button className="btn" onClick={() => refresh(n => n + 1)}>Refresh</button></p>}
  </>;
}
