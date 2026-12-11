import { useEffect, useMemo, useState } from 'react';
import { useTrainingWorkspace } from '../../contexts/TrainingWorkspaceContext';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TRAINING_ENABLED, trainingRequest, trainingScopeUrl, type TrainingFolder, type TrainingResource } from '../../api/trainingContext';

export function useResourceFolders(kind: 'dataset' | 'config') {
  const [selected, setSelected] = useState('all');
  const folders = useQuery({ queryKey: ['training-folders', kind], queryFn: () => trainingRequest<TrainingFolder[]>(trainingScopeUrl(`/folders?kind=${kind}`)), enabled: TRAINING_ENABLED });
  const hasFolders = Boolean(folders.data?.length);
  useEffect(() => {
    if (selected !== 'all' && folders.data && !folders.data.some(folder => folder.id === selected)) setSelected('all');
  }, [folders.data, selected]);
  const resources = useQuery({ queryKey: ['training-resources', kind], queryFn: async () => {
    const all: TrainingResource[] = [];
    for (let offset = 0; ; offset += 500) { const page = await trainingRequest<TrainingResource[]>(trainingScopeUrl(`/resources?kind=${kind}&limit=500&offset=${offset}`)); all.push(...page); if (page.length < 500) return all; }
  }, enabled: TRAINING_ENABLED && hasFolders, refetchInterval: 10000 });
  const resourcesByName = useMemo(() => new Map(resources.data?.map(resource => [resource.name, resource])), [resources.data]);
  const filtered = TRAINING_ENABLED && hasFolders && selected !== 'all';
  return { kind, selected, setSelected, hasFolders, folders: folders.data || [], resourcesByName, error: folders.error?.message || (hasFolders ? resources.error?.message : undefined),
    filterPending: filtered && resources.isPending,
    filterError: filtered && resources.isLoadingError,
    retryFilter: () => resources.refetch({ cancelRefetch: false }),
    visible: (name: string) => {
      if (!filtered) return true;
      const resource = resourcesByName.get(name);
      return resource?.folder_id === selected;
    } };
}
type FolderState = ReturnType<typeof useResourceFolders>;
export function ResourceFolders({ state }: { state: FolderState }) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<'create' | 'rename' | null>(null);
  const canManage = useTrainingWorkspace().workspace?.actions.includes('manage');
  const client = useQueryClient();
  const mutation = useMutation({ mutationFn: async (action: 'create' | 'rename' | 'delete') => {
    const path = action === 'create' ? '/folders' : `/folders/${encodeURIComponent(state.selected)}`;
    return trainingRequest(trainingScopeUrl(path + (action === 'delete' ? `?kind=${state.kind}` : '')), { method: action === 'create' ? 'POST' : action === 'rename' ? 'PUT' : 'DELETE', body: action === 'delete' ? undefined : JSON.stringify({ name, kind: state.kind }) });
  }, onSuccess: () => { setEditing(null); setName(''); state.setSelected('all'); client.invalidateQueries({ queryKey: ['training-folders', state.kind] }); client.invalidateQueries({ queryKey: ['training-resources', state.kind] }); } });
  if (!TRAINING_ENABLED || (!canManage && !state.hasFolders && !state.error)) return null;
  const selectedFolder = state.folders.find(folder => folder.id === state.selected);
  return <section className="training-folder-toolbar" aria-label="Resource folders">
    {state.hasFolders && <label>Folder <select value={state.selected} disabled={Boolean(editing) || mutation.isPending} onChange={e => state.setSelected(e.target.value)}><option value="all">All folders</option>{state.folders.map(f => <option value={f.id} key={f.id}>{f.name}</option>)}</select></label>}
    {canManage && (editing ? (
      <form className="training-folder-form" onSubmit={event => {
        event.preventDefault();
        if (name.trim() && !mutation.isPending) mutation.mutate(editing);
      }}>
        <input aria-label="Folder name" placeholder="Folder name" autoFocus required value={name} onChange={e => setName(e.target.value)} maxLength={80} />
        <button type="submit" disabled={!name.trim() || mutation.isPending}>{editing === 'create' ? 'Create folder' : 'Save name'}</button>
        <button type="button" disabled={mutation.isPending} onClick={() => { mutation.reset(); setEditing(null); }}>Cancel</button>
      </form>
    ) : <>
      <button type="button" disabled={mutation.isPending} onClick={() => { mutation.reset(); setName(''); setEditing('create'); }}>New folder</button>
      {selectedFolder && <>
        <button type="button" disabled={mutation.isPending} onClick={() => { mutation.reset(); setName(selectedFolder.name); setEditing('rename'); }}>Rename folder</button>
        <button type="button" disabled={mutation.isPending} onClick={() => mutation.mutate('delete')}>Remove folder</button>
      </>}
    </>)}
    {(state.error || mutation.error) && <p role="alert">{state.error || mutation.error?.message}</p>}
  </section>;
}
export function ResourceFolderSelect({ name, state }: { name: string; state: FolderState }) {
  const canManage = useTrainingWorkspace().workspace?.actions.includes('manage');
  const client = useQueryClient(); const row = state.resourcesByName.get(name);
  const mutation = useMutation({ mutationFn: (folder: string) => trainingRequest(trainingScopeUrl(`/resources/${row?.id}/folder`), { method: 'PUT', body: JSON.stringify({ folder_id: folder || null }) }), onSuccess: () => client.invalidateQueries({ queryKey: ['training-resources', state.kind] }) });
  if (!TRAINING_ENABLED || !row || !state.hasFolders) return null;
  return <span className="training-folder-assignment"><select aria-label={`Folder for ${name}`} value={row.folder_id || ''} disabled={!canManage || mutation.isPending} onChange={e => mutation.mutate(e.target.value)}><option value="">No folder</option>{state.folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select>{mutation.error && <small role="alert">{mutation.error.message}</small>}</span>;
}
