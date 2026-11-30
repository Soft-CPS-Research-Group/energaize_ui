import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { trainingRequest, trainingScopeUrl, type TrainingResource } from '../../api/trainingContext';
import { Button } from '../ui/Button';

interface SiteChoices {
  source_manifest_sha256: string;
  algorithm: string;
  formats: string[];
  typed: boolean;
  site_preparation: boolean;
  buildings: { building: string; training_site_id: string | null; devices?: string[]; binding_template?: Record<string, unknown> }[];
}

export function SitePolicySelection({ workspaceId, jobId }: { workspaceId: string; jobId: string }) {
  const path = trainingScopeUrl(`/models/from-job/${encodeURIComponent(jobId)}`);
  const client = useQueryClient();
  const [building, setBuilding] = useState('');
  const [destination, setDestination] = useState<string | null>(null);
  const [device, setDevice] = useState('cpu');
  const [equipmentFile, setEquipmentFile] = useState<File | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const choices = useQuery({ queryKey: ['site-policy-choices', workspaceId, jobId],
    queryFn: () => trainingRequest<SiteChoices>(path + '/sites') });
  const data = choices.data;
  const selected = data?.buildings.find(b => b.building === building) ?? data?.buildings[0];
  const site = (destination ?? selected?.training_site_id ?? '').trim();
  const save = useMutation({
    mutationFn: async () => {
      if (!data || !selected || !site) throw new Error('Select a building and destination.');
      const input: Record<string, unknown> = { building: selected.building, site_id: site,
        device, source_manifest_sha256: data.source_manifest_sha256 };
      if (file) {
        if (file.size > 1024 * 1024) throw new Error('Bindings file exceeds 1 MiB.');
        input[data.typed ? 'typed_bindings' : 'action_conversions'] = JSON.parse(await file.text());
      }
      if (equipmentFile && !data.typed) {
        if (equipmentFile.size > 1024 * 1024) throw new Error('Equipment mapping exceeds 1 MiB.');
        input.equipment_by_action = JSON.parse(await equipmentFile.text());
      }
      return trainingRequest<TrainingResource>(path + '/site', { method: 'POST', body: JSON.stringify(input) });
    },
    onSuccess: () => {
      for (const key of ['job-provenance', 'training-operations', 'deploy-bundles']) {
        client.invalidateQueries({ queryKey: [key] });
      }
    }
  });
  const equipment = save.data?.detail?.equipment_by_action as Record<string, string> | undefined;
  if (choices.error) return <p role="alert">{choices.error.message}</p>;
  if (!data) return <p role="status">Reading exported buildings…</p>;
  if (!data.site_preparation) return <p>This policy requires a specialised runtime before site preparation.</p>;
  return <fieldset disabled={save.isPending} className="training-folder-toolbar">
    <legend>Prepare a site bundle · {data.algorithm}</legend>
    <label>Trained building <select value={selected?.building ?? ''} onChange={e => {
      setBuilding(e.target.value); setDevice("cpu"); setDestination(null); setFile(null); setEquipmentFile(null); save.reset();
    }}>{data.buildings.map(b => <option key={b.building} value={b.building}>{b.building}</option>)}</select></label>
    <label>Destination site ID <input value={destination ?? selected?.training_site_id ?? ''}
      onChange={e => { setDestination(e.target.value); setFile(null); setEquipmentFile(null); save.reset(); }} /></label>
    <label>Execution device <select value={device} onChange={e => {setDevice(e.target.value); save.reset();}}>
      <option value="cpu">CPU</option>{selected?.devices?.includes('gpu') && <option value="gpu">{data.typed ? 'CUDA (PyTorch)' : 'GPU (ONNX)'}</option>}
    </select></label>
    {data.typed && selected?.binding_template && <a download="site-bindings.json"
      href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(selected.binding_template, null, 2))}>
      Download equipment mapping template</a>}
    <label>{data.typed ? 'Installation binding overrides (optional JSON)' : 'Action conversions (optional JSON)'} <input
      key={site + selected?.building} type="file" accept=".json,application/json"
      onChange={e => { setFile(e.target.files?.[0] ?? null); save.reset(); }} /></label>
    {!data.typed && <label>Equipment mapping overrides (optional JSON) <input key={site + selected?.building}
      type="file" accept=".json,application/json" onChange={e => {
        setEquipmentFile(e.target.files?.[0] ?? null); save.reset();
      }} /></label>}
    <Button disabled={!selected || !site} onClick={() => save.mutate()}>Prepare site bundle</Button>
    {save.error && <p role="alert">{save.error.message}</p>}
    {save.isSuccess && <p role="status">{save.data.name} registered for {data.typed ? 'telemetry replay' : 'candidate preparation'}.</p>}
    {save.isSuccess && equipment && Object.keys(equipment).length > 0 && <dl aria-label="Selected equipment">
      {Object.entries(equipment).map(([action, id]) => <div key={action}><dt>{action}</dt><dd>{id}</dd></div>)}
    </dl>}
  </fieldset>;
}
