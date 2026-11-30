import { useEffect, useRef, useState } from "react";
import { runtimeRequest } from "../api/runtimeApi";

type ActiveBundle = {
  instance_id: string;
  activation_id: string | null;
  model_id: string | null;
  bundle_revision: string | null;
};

export function InferenceBundlePicker({site, placement, device}: {
  site: string; placement: string; device?: string;
}) {
  const base = "/api/runtime/sites/" + encodeURIComponent(site);
  const route = base + "/active-bundle?" + new URLSearchParams({ placement });
  const catalog = base + "/model-catalog?" + new URLSearchParams({ placement, ...(device ? {device} : {}) });
  const [models, setModels] = useState<string[]>([]);
  const [active, setActive] = useState<ActiveBundle>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [attempt, retry] = useState(0);
  const request = useRef<AbortController>();
  const switching = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setActive(undefined);
    setError("");
    const options = {signal: controller.signal};
    Promise.all([runtimeRequest<string[]>(catalog, options), runtimeRequest<ActiveBundle>(route, options)])
      .then(([list, state]) => {
        if (!controller.signal.aborted) { setModels(list); setActive(state); }
      }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [route, catalog, attempt]);

  async function choose(model: string) {
    if (!active || switching.current || !models.includes(model) || model === active.model_id) return;
    const signal = request.current?.signal;
    switching.current = true;
    setError("");
    setPending(model);
    try {
      const result = await runtimeRequest<ActiveBundle>(route, { method: "PUT", signal,
        body: JSON.stringify({ model_id: model, instance_id: active.instance_id,
          expected_activation_id: active.activation_id }) });
      if (!signal?.aborted) setActive(result);
    } catch (e) {
      if (!signal?.aborted) {
        setError((e as Error).message);
        try {
          const state = await runtimeRequest<ActiveBundle>(route, {signal});
          if (!signal?.aborted) setActive(state);
        } catch { if (!signal?.aborted) setActive(undefined); }
      }
    } finally {
      switching.current = false;
      if (!signal?.aborted) setPending("");
    }
  }
  return <>
    <p aria-live="polite">{active
      ? active.model_id ? <>Active bundle <strong>{active.model_id}</strong>{active.bundle_revision && " · " + active.bundle_revision}</>
        : "No active bundle"
      : error ? "Active bundle unconfirmed" : "Reading the running inference…"}</p>
    <label className="deployment-field">Inference bundle
      <select disabled={!active || !models.length || !!pending}
        value={pending || (models.includes(active?.model_id ?? "") ? active?.model_id : "") || ""}
        onChange={e => void choose(e.target.value)}>
        <option value="" disabled>Select a bundle</option>
        {models.map(model => <option key={model}>{model}</option>)}
      </select>
    </label>
    {pending && <p role="status">Validating and switching to {pending}…</p>}
    {active && !models.length && <p role="status">No bundles are installed for this house at this destination.</p>}
    {error && <p role="alert">{error}{!active && <button type="button" className="btn" onClick={() => retry(v => v + 1)}>Retry</button>}</p>}
  </>;
}
