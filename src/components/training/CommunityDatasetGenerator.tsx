import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Home, SlidersHorizontal } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { trainingRequest } from '../../api/trainingContext';
import { useTrainingWorkspace } from '../../contexts/TrainingWorkspaceContext';

interface Channel { capability_id: string; name: string; unit: string; bound: boolean }
interface Asset { id: string; asset_type: string; data: { name?: string } }
interface House { site: { id: string; name?: string }; assets: Asset[]; channels: Channel[]; signals: Record<string, string | null> }
interface Options {
  name: string; site_ids: string[]; asset_ids: string[]; from_ts: string | null; until_ts: string | null;
  seconds_per_time_step: number; signals: Record<string, Record<string, string>>; battery_initial_soc: Record<string, number>;
  ev_initial_soc?: Record<string, number>;
  market_enabled: boolean | null; grid_import_price: number | null; grid_export_price: number | null;
  community_buy_price: number | null; community_sell_price: number | null; description: string;
}
interface Defaults { options: Options; sites: House[]; timezone: string; community: { name: string; community_contracts?: unknown[] };
  suggested_period: { from_ts: string | null; until_ts: string | null }; problems: { message: string; site_id: string }[] }
interface Build { id: string; state: string; options: Options; report: { phase?: string; error?: string | { problems?: { message: string }[] }; warnings?: string[]; samples?: number; from_ts?: string; until_ts?: string; controlled_batteries?: number; controlled_evs?: number; controlled_chargers?: number; controlled_appliances?: number; result?: { name: string; version: number }; validation?: { ok: boolean } } }
const terminal = new Set(['completed', 'failed', 'ready']);
const signalLabels: Record<string, string> = { load: 'Non-flexible load', grid_import: 'Grid import', grid_export: 'Grid export', solar: 'Solar generation', price: 'Purchase price', battery_in: 'Historical battery charging', battery_out: 'Historical battery discharging', soc: 'Battery state of charge' };
const steps = ['Community', 'Simulation', 'Review and generate'];
const assetLabels: Record<string, string> = { battery: 'Battery', pv_system: 'Solar generation', grid_meter: 'Grid meter', ev_charger: 'Charger', ev: 'Electric vehicle', electric_vehicle: 'Electric vehicle', non_shiftable_load: 'Load', appliance: 'Equipment', shiftable_load: 'Flexible load', heat_pump: 'Heat pump' };
const stateLabels: Record<string, string> = { queued: 'Queued', preparing: 'Preparing data', validating: 'Validating the simulation', publishing: 'Saving to the server', completed: 'Completed', failed: 'Dataset generation failed', ready: 'Data verified and ready to save' };
const priceLabels = { grid_import_price: 'Grid purchase price', grid_export_price: 'Grid sale price', community_buy_price: 'Community purchase price', community_sell_price: 'Community sale price' } as const;
const dateLabel = (value?: string | null, zone = 'UTC') => value ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: zone }).format(new Date(value)) : 'To be determined';

export function CommunityDatasetGenerator({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { id } = useTrainingWorkspace();
  return <Modal title="Generate a community dataset" open={open} onClose={onClose} width="lg">{open && <Generator key={id} workspaceId={id} />}</Modal>;
}

function Generator({ workspaceId }: { workspaceId: string }) {
  const client = useQueryClient();
  const url = `/api/training/workspaces/${encodeURIComponent(workspaceId)}/datasets`;
  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [editingSelection, setEditingSelection] = useState(false);
  useEffect(() => { stepHeading.current?.focus(); }, [step]);
  const [options, setOptions] = useState<Options | null>(null);
  const requestIdentity = useRef<{ fingerprint: string; key: string } | null>(null);
  const [buildId, setBuildId] = useState<string | null>(null);
  const defaults = useQuery({ queryKey: ['dataset-defaults', workspaceId], queryFn: () => trainingRequest<Defaults>(url + '/defaults'), retry: false });
  const history = useQuery({ queryKey: ['dataset-builds', workspaceId], queryFn: () => trainingRequest<Build[]>(url + '/builds') });
  useEffect(() => { if (defaults.data && !options) setOptions(defaults.data.options); }, [defaults.data, options]);
  const build = useQuery({ queryKey: ['dataset-build', workspaceId, buildId], queryFn: () => trainingRequest<Build>(url + '/builds/' + buildId), enabled: !!buildId,
    refetchInterval: query => query.state.data && terminal.has(query.state.data.state) ? false : 1500 });
  useEffect(() => {
    if (build.data?.state === 'completed') {
      client.invalidateQueries({ queryKey: ['datasets'] });
      client.invalidateQueries({ queryKey: ['training-resources', 'dataset'] });
      client.invalidateQueries({ queryKey: ['dataset-builds', workspaceId] });
    }
  }, [build.data?.state, client, workspaceId]);
  const create = useMutation({ mutationFn: (generate: boolean) => {
    if (!options) throw new Error('The configuration is still loading.');
    const selected = new Set(options.site_ids);
    const owned = new Set(defaults.data?.sites.filter(h => selected.has(h.site.id)).flatMap(h => h.assets.map(a => a.id)));
    const selectedOptions = { ...options, asset_ids: options.asset_ids.filter(a => owned.has(a)) };
    const fingerprint = JSON.stringify({ options: selectedOptions, generate });
    if (requestIdentity.current?.fingerprint !== fingerprint) requestIdentity.current = { fingerprint, key: crypto.randomUUID() };
    return trainingRequest<Build>(url + '/builds', { method: 'POST', body: JSON.stringify({ options: selectedOptions, generate, idempotency_key: requestIdentity.current.key }) });
  }, onSuccess: data => { requestIdentity.current = null; setBuildId(data.id); setStep(2); client.invalidateQueries({ queryKey: ['dataset-builds', workspaceId] }); } });
  const publish = useMutation({ mutationFn: () => trainingRequest<Build>(url + '/builds/' + buildId + '/publish', { method: 'POST' }), onSuccess: data => client.setQueryData(['dataset-build', workspaceId, buildId], data) });
  const change = <K extends keyof Options>(key: K, value: Options[K]) => { setOptions(previous => previous && { ...previous, [key]: value }); setBuildId(null); create.reset(); publish.reset(); };
  const busy = create.isPending || publish.isPending || (!!buildId && (!build.data || !terminal.has(build.data.state)));
  const report = build.data?.report;
  const error = report?.error;
  if (defaults.isLoading) return <p role="status">Preparing dataset options from the community and its available data…</p>;
  if (defaults.error) return <div role="alert"><p>{defaults.error.message}</p><Button onClick={() => defaults.refetch()}>Try again</Button></div>;
  if (!defaults.data || !options) return null;
  const data = defaults.data;
  const selectedHouses = data.sites.filter(h => options.site_ids.includes(h.site.id));
  const selectedAssets = selectedHouses.flatMap(h => h.assets).filter(a => options.asset_ids.includes(a.id));
  const selectionSummary = `${selectedHouses.length} ${selectedHouses.length === 1 ? 'home' : 'homes'} · ${selectedAssets.length} equipment ${selectedAssets.length === 1 ? 'item' : 'items'}`;
  const batteries = selectedAssets.filter(a => a.asset_type === 'battery');
  const vehicles = [...new Map(selectedAssets.filter(a => a.asset_type === 'ev').map(a => [a.id, a])).values()];
  const selectedProblems = data.problems.filter(p => options.site_ids.includes(p.site_id));
  const housesWithWarnings = new Set(selectedProblems.map(problem => problem.site_id)).size;
  const valid = !!options.site_ids.length && !!options.name.trim();
  const periodStart = report?.from_ts ?? options.from_ts ?? data.suggested_period.from_ts;
  const periodEnd = report?.until_ts ?? options.until_ts ?? data.suggested_period.until_ts;
  const period = periodStart || periodEnd
    ? `${dateLabel(periodStart, data.timezone)} — ${dateLabel(periodEnd, data.timezone)}`
    : 'To be confirmed during data verification';
  const periodIsSuggested = Boolean(
    (!report?.from_ts && !options.from_ts && data.suggested_period.from_ts) ||
    (!report?.until_ts && !options.until_ts && data.suggested_period.until_ts)
  );
  const interval = options.seconds_per_time_step < 60 ? `${options.seconds_per_time_step} seconds` : `${options.seconds_per_time_step / 60} minutes`;
  const toggleAsset = (assetId: string, checked: boolean) => change('asset_ids', checked ? [...options.asset_ids, assetId] : options.asset_ids.filter(v => v !== assetId));
  return <div className="training-generator community-dataset-generator">
    <nav className="dataset-steps" aria-label="Dataset generation steps">
      {steps.map((label, index) => <button type="button" key={label}
        className={`dataset-step-link ${index === step ? 'is-active' : index < step ? 'is-done' : ''}`}
        aria-current={index === step ? 'step' : undefined} disabled={busy || (index > step && !valid)} onClick={() => setStep(index)}>
        <span className="dataset-step-number">{index < step ? <Check size={14} aria-hidden="true" /> : index + 1}</span><span>{label}</span>
      </button>)}
    </nav>
    <div className="dataset-workspace-line"><Home size={16} aria-hidden="true" /><strong>{data.community.name}</strong><span>{selectionSummary}</span></div>

    <section className="dataset-step-content" key={step} aria-labelledby="dataset-step-title">
      <header className="dataset-step-heading">
        <small>Step {step + 1} of 3</small>
        <h2 id="dataset-step-title" ref={stepHeading} tabIndex={-1}>{['Choose what to include', 'Set up the simulation', 'Review and generate the dataset'][step]}</h2>
        <p>{['All homes and equipment are selected by default.', 'Options are prefilled from community settings and available data.', 'Review your selections. Generating the dataset validates the data and saves a version on the server.'][step]}</p>
      </header>

      {step === 0 && <>
        <label>Dataset name<input value={options.name} disabled={busy} onChange={e => change('name', e.target.value)} /></label>
        <div className="dataset-section-heading"><div><h3>Homes and equipment</h3><p>{options.site_ids.length === data.sites.length ? 'All homes selected' : `${options.site_ids.length} of ${data.sites.length} homes selected`}</p></div>
          <Button variant="ghost" size="sm" iconLeft={<SlidersHorizontal size={15} />} aria-expanded={editingSelection} onClick={() => setEditingSelection(!editingSelection)}>{editingSelection ? 'Done editing' : 'Edit selection'}</Button>
        </div>
        {editingSelection ? <fieldset disabled={busy} className="dataset-house-list">
          <div className="dataset-selection-tools"><Button variant="ghost" size="sm" onClick={() => { setOptions({ ...options, site_ids: data.sites.map(h => h.site.id), asset_ids: data.sites.flatMap(h => h.assets.map(a => a.id)) }); setBuildId(null); }}>Select all</Button></div>
          {data.sites.map(house => <div className="dataset-house" key={house.site.id}>
            <div className="dataset-house-row"><label><input type="checkbox" checked={options.site_ids.includes(house.site.id)} onChange={e => change('site_ids', e.target.checked ? [...options.site_ids, house.site.id] : options.site_ids.filter(v => v !== house.site.id))} /><strong>{house.site.name || 'Home'}</strong></label><small>{house.assets.filter(a => options.asset_ids.includes(a.id)).length} / {house.assets.length} equipment items</small></div>
            {house.assets.length > 0 && options.site_ids.includes(house.site.id) && <details className="dataset-equipment"><summary>Choose equipment <ChevronDown size={14} aria-hidden="true" /></summary><div className="dataset-equipment-list">
              {house.assets.map(asset => <label key={asset.id}><input type="checkbox" checked={options.asset_ids.includes(asset.id)} onChange={e => toggleAsset(asset.id, e.target.checked)} /><span>{asset.data.name || assetLabels[asset.asset_type] || 'Equipment'}<small>{assetLabels[asset.asset_type] || 'Equipment'}</small></span></label>)}
            </div></details>}
          </div>)}
        </fieldset> : <div className="dataset-house-overview">{selectedHouses.map(house => <div key={house.site.id}><Home size={16} aria-hidden="true" /><span>{house.site.name || 'Home'}</span><small>{house.assets.filter(a => options.asset_ids.includes(a.id)).length} equipment items</small><Check size={15} aria-label="Selected" /></div>)}</div>}
        {!options.site_ids.length && <p role="alert">Select at least one home to continue.</p>}
      </>}

      {step === 1 && <>
        <dl className="dataset-review-list">
          <div><dt>Period</dt><dd>{period}</dd></div>
          <div><dt>Resolution</dt><dd>{interval}</dd></div>
          <div><dt>Batteries</dt><dd>{batteries.length ? `${batteries.length} · specifications from the community inventory` : 'No batteries selected'}</dd></div>
          <div><dt>Tariffs and market</dt><dd>{Object.keys(priceLabels).some(k => options[k as keyof typeof priceLabels] !== null) || options.market_enabled !== null ? 'Custom settings for this dataset' : 'From community settings'}</dd></div>
          <div><dt>Vehicles and equipment</dt><dd>Sessions, specifications, and cycles from community records</dd></div>
          <div><dt>Price forecasts</dt><dd>Saved forecasts at 1, 2 and 3 hours ahead</dd></div>
        </dl>
        <details className="dataset-options"><summary>Period and resolution <ChevronDown size={16} aria-hidden="true" /></summary><fieldset disabled={busy}>
          <p>The default period is the longest complete interval shared by the selected data sources, up to one year and within the extraction limit. Enter dates in UTC. The simulation uses {data.timezone}.</p>
          <div className="dataset-field-grid"><label>Start (UTC)<input type="datetime-local" value={options.from_ts?.slice(0, 16) || ''} onChange={e => change('from_ts', e.target.value ? e.target.value + ':00Z' : null)} /></label>
          <label>End (exclusive, UTC)<input type="datetime-local" value={options.until_ts?.slice(0, 16) || ''} onChange={e => change('until_ts', e.target.value ? e.target.value + ':00Z' : null)} /></label></div>
          <label>Interval in seconds<input type="number" min={1} max={3600} value={options.seconds_per_time_step} onChange={e => change('seconds_per_time_step', Number(e.target.value))} /></label>
        </fieldset></details>
        <details className="dataset-options"><summary>Simulation and tariffs <ChevronDown size={16} aria-hidden="true" /></summary><fieldset disabled={busy}>
          <p>These changes apply to this dataset only. Blank fields inherit community settings.</p>
          <label>Community market<select value={options.market_enabled === null ? 'inherit' : String(options.market_enabled)} onChange={e => change('market_enabled', e.target.value === 'inherit' ? null : e.target.value === 'true')}><option value="inherit">Use community settings</option><option value="true">Enabled</option><option value="false">Disabled</option></select></label>
          <div className="dataset-field-grid">{(Object.keys(priceLabels) as (keyof typeof priceLabels)[]).filter(key => options.market_enabled !== false || !key.startsWith('community_')).map(key => <label key={key}>{priceLabels[key]} (€/kWh)<input type="number" step="any" placeholder="Use community settings" value={options[key] ?? ''} onChange={e => change(key, e.target.value === '' ? null : Number(e.target.value))} /></label>)}</div>
          {batteries.length > 0 && <p>The simulation uses the recorded battery specifications and the state of charge measured at the start of the period.</p>}
          {batteries.map(a => <label key={a.id}>Initial state of charge · {a.data.name || 'Battery'} (0–1)<input type="number" min={0} max={1} step="0.01" placeholder="Reading at the start of the period" value={options.battery_initial_soc[a.id] ?? ''} onChange={e => { const next = { ...options.battery_initial_soc }; if (e.target.value === '') delete next[a.id]; else next[a.id] = Number(e.target.value); change('battery_initial_soc', next); }} /></label>)}
          {selectedAssets.some(a => a.asset_type === 'ev_charger') && <p>The simulation uses each vehicle’s charger connection and flexibility data recorded at each point in time. Edits or deletions to forecasts preserve that history. Blank fields are treated as unknown.</p>}
          {vehicles.map(a => <label key={a.id}>Initial state of charge · {a.data.name || 'Electric vehicle'} (0–1)<input type="number" min={0} max={1} step="0.01" placeholder="Reading at the start of the period" value={options.ev_initial_soc?.[a.id] ?? ''} onChange={e => { const next = { ...options.ev_initial_soc }; if (e.target.value === '') delete next[a.id]; else next[a.id] = Number(e.target.value); change('ev_initial_soc', next); }} /></label>)}
          <p>If a price forecast is missing, the simulation uses the price known at that time. The report shows forecast coverage. The simulation runs without sending commands to physical equipment.</p>
        </fieldset></details>
        <details className="dataset-options"><summary>Review data sources <ChevronDown size={16} aria-hidden="true" /></summary><fieldset disabled={busy}>
          <p>Data series are matched automatically from the existing configuration. Choose a source when a match is missing or ambiguous.</p>
          {selectedHouses.map(house => <details className="dataset-source-house" key={house.site.id}><summary>{house.site.name || 'Home'} <ChevronDown size={14} aria-hidden="true" /></summary><div className="dataset-field-grid">
            {Object.entries(signalLabels).filter(([key]) => !['soc', 'battery_in', 'battery_out'].includes(key) || house.assets.some(a => a.asset_type === 'battery')).filter(([key]) => key !== 'solar' || house.assets.some(a => a.asset_type === 'pv_system')).map(([key, label]) => <label key={key}>{label}<select value={options.signals[house.site.id]?.[key] ?? ''} onChange={e => { const next = { ...options.signals[house.site.id] }; if (e.target.value) next[key] = e.target.value; else delete next[key]; change('signals', { ...options.signals, [house.site.id]: next }); }}>
              <option value="">Automatic{house.signals[key] ? ` · ${house.channels.find(c => c.capability_id === house.signals[key])?.name || ''}` : ''}</option>
              {house.channels.filter(c => c.bound).map(c => <option key={c.capability_id} value={c.capability_id}>{c.name} · {c.unit}</option>)}
            </select></label>)}
          </div></details>)}
        </fieldset></details>
      </>}

      {step === 2 && <>
        <dl className="dataset-review-list">
          <div><dt>Dataset</dt><dd>{options.name}</dd></div>
          <div><dt>Selection</dt><dd>{selectionSummary}</dd></div>
          <div><dt>Period</dt><dd>{period}<small>{periodIsSuggested ? 'Suggested period · ' : ''}Intervals of {interval} · {data.timezone}</small></dd></div>
          <div><dt>Storage</dt><dd>Server · {data.community.name} workspace<small>New version with community data and settings</small></dd></div>
        </dl>
        {!!selectedProblems.length && !build.data && (
          <div className="dataset-attention">
            <strong>Check data coverage</strong>
            <p>Review warnings for {housesWithWarnings} of the {selectedHouses.length} selected homes.</p>
            <ul>{selectedProblems.slice(0, 3).map((problem, index) => <li key={index}>{problem.message}</li>)}</ul>
            {selectedProblems.length > 3 && (
              <details>
                <summary>Show remaining warnings ({selectedProblems.length - 3})</summary>
                <ul>{selectedProblems.slice(3).map((problem, index) => <li key={index}>{problem.message}</li>)}</ul>
              </details>
            )}
          </div>
        )}
        {!build.data && <p className="dataset-footnote">This step collects data for the selected period. Configure algorithms and jobs afterwards.</p>}
        {create.error && <p role="alert">{create.error.message}</p>}
        {build.error && <p role="alert">{build.error.message}</p>}
        {build.data && <div className="dataset-build-status" role="status"><strong>{report?.result ? `Dataset ${report.result.name} is available` : stateLabels[build.data.state] || 'Processing'}</strong>
          {busy && <p>Preparation continues on the server if you close this window.</p>}
          {!!report?.samples && <p>{report.samples} intervals · {report.controlled_batteries || 0} batteries · {report.controlled_evs || 0} vehicles · {report.controlled_chargers || 0} chargers · {report.controlled_appliances || 0} controllable appliances · {dateLabel(report.from_ts, data.timezone)} — {dateLabel(report.until_ts, data.timezone)}</p>}
          {error && <div role="alert">{typeof error === 'string' ? error : <ul>{error.problems?.map((p, i) => <li key={i}>{p.message}</li>)}</ul>}</div>}
          {!!report?.warnings?.length && <details><summary>Assumptions and capabilities <ChevronDown size={14} aria-hidden="true" /></summary><ul>{report.warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
          {publish.error && <p role="alert">{publish.error.message}</p>}
          {build.data.state === 'completed' && <p>Saved to the server and available in the dataset list.</p>}
        </div>}
      </>}
    </section>

    <footer className="training-actions">
      {step > 0 ? <Button variant="ghost" disabled={busy} iconLeft={<ArrowLeft size={16} />} onClick={() => setStep(step - 1)}>Back</Button> : <Button variant="ghost" disabled={!valid || busy} onClick={() => setStep(2)}>Use defaults</Button>}
      <div>{step < 2 ? <Button variant="primary" disabled={!valid || busy} iconRight={<ArrowRight size={16} />} onClick={() => setStep(step + 1)}>Continue</Button> : <>
        {!busy && !['ready', 'completed'].includes(build.data?.state || '') && <Button variant={selectedProblems.length > 0 ? 'primary' : 'secondary'} disabled={!valid} onClick={() => create.mutate(false)}>Verify data</Button>}
        {build.data?.state === 'completed' ? <Button onClick={() => { setBuildId(null); setStep(0); }}>Prepare another dataset</Button> : <Button variant={selectedProblems.length > 0 && !busy && build.data?.state !== 'ready' ? 'secondary' : 'primary'} disabled={busy || !valid} onClick={() => build.data?.state === 'ready' ? publish.mutate() : create.mutate(true)}>{busy ? 'Preparing…' : build.data?.state === 'ready' ? 'Save verified version' : 'Generate dataset'}</Button>}
      </>}</div>
    </footer>
    {!!history.data?.length && <details className="dataset-history"><summary>Recent builds <ChevronDown size={14} aria-hidden="true" /></summary>{history.data.map(b => <button type="button" disabled={busy} key={b.id} onClick={() => { setBuildId(b.id); setOptions(b.options); setStep(2); }}><span>{b.report.result?.name || b.options.name}</span><small>{stateLabels[b.state] || b.state}</small></button>)}</details>}
  </div>;
}
