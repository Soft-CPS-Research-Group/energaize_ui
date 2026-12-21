import {HouseForecastPlan} from "./HouseForecastPlan";
import {useEffect,useRef,useState,useId} from 'react';
import {Settings2,Pencil,X,ArrowLeft,ChevronRight,PlugZap,Plus,Activity,SlidersHorizontal,Users} from 'lucide-react';
import {reviewedCollectorImage,runtimeRequest as runtime,runtimeRequestId,type RuntimeSnapshot,type RuntimeHost,type RuntimeOperation} from '../api/runtimeApi';
import {EVChargingLoader} from '../components/ui/EVChargingLoader';
import type {CommunitySite} from '../data/communityDomain';
import {siteHouseId} from '../pages/ai/predictor/workspaceScope';
import {PerceptaConnectionEditor} from './PerceptaConnectionEditor';
import {EquipmentArt} from './EquipmentArt';
import {PerceptaActuatorEditor} from './PerceptaActuatorEditor';
import {displayMeasurementName,equipmentMeasurements,PerceptaMeasurementEditor} from './PerceptaMeasurementEditor';
import {api,homeAssistantChannels,equipmentConnector,equipmentSource,forecastRoute,isPriceSource,sourceForHouse,sourceLabel,type Connection,type Connector,type Channel,type Profile,type Owner,type Source} from './perceptaSetupModel';

type CollectionTarget = { host_id: string; image: string; recSharing?: boolean };
type RecPeer = { site_id: string; name: string };
type SiteCollectionSettings = {
  environment_key: string;
  frequency_seconds: number;
  grace_seconds?: number;
  timezone: string;
  share_with_rec?: boolean;
  rec_peers?: RecPeer[];
};
export type PerceptaLaunchPlan = {
  hostId: string;
  revision: string;
  resolveRevision?: () => Promise<string>;
  deployActionLabel?: string;
  replace?: { instanceId: string; containerId: string; installedImage?: string | null; from?: string };
  services?: {name: string; destination?: string}[];
};
type Props={target?:CollectionTarget;equipmentId?:string;siteId?:string;communityId?:string;onChange:()=>void;configured?:boolean;compact?:boolean;initialSetup?:boolean;configurationOnly?:boolean;open?:boolean;onOpenChange?:(open:boolean)=>void;hideTrigger?:boolean;startOnHouseData?:boolean;launchPlan?:PerceptaLaunchPlan;nativeCollection?:boolean;onLaunched?:()=>void;navigate?:(path:string)=>void};
export function PerceptaSetup({target,equipmentId,siteId,communityId,onChange,configured=false,compact=false,initialSetup=false,configurationOnly=false,open:controlledOpen,onOpenChange,hideTrigger=false,startOnHouseData=false,launchPlan,nativeCollection,onLaunched,navigate}:Props){
 const [localOpen,setLocalOpen]=useState(false),open=controlledOpen??localOpen;
 const setOpen=(value:boolean)=>{setLocalOpen(value);onOpenChange?.(value);};
 const label=equipmentId?'Collection settings':communityId?'Community data':configured?'Edit configuration':'Configure Percepta';
 const manageEquipment=siteId&&navigate?()=>{
  setOpen(false);
  navigate('/app/community/inventory?'+new URLSearchParams({site:siteId,tab:'assets'}));
 }:undefined;
 return <>{!hideTrigger&&<button className={compact?'btn runtime-icon-button':'btn'} aria-label={label} title={label} onClick={()=>setOpen(true)}>{compact?<Pencil size={17}/>:<><Settings2 size={16}/>{label}</>}</button>}{open&&<PerceptaWizard target={target} equipmentId={equipmentId} siteId={siteId} communityId={communityId} initialSetup={initialSetup} configurationOnly={configurationOnly} startOnHouseData={startOnHouseData} launchPlan={launchPlan} nativeCollection={nativeCollection} onLaunched={onLaunched} onChange={onChange} onClose={()=>setOpen(false)} onManageEquipment={manageEquipment}/>}</>;
}
type WizardProps=Pick<Props,'target'|'equipmentId'|'siteId'|'communityId'|'onChange'|'launchPlan'|'nativeCollection'|'onLaunched'> & {
 onClose:()=>void;onManageEquipment?:()=>void;initialSetup:boolean;configurationOnly:boolean;startOnHouseData:boolean;
};
function PerceptaWizard({target,equipmentId,siteId,communityId,onChange,onClose,initialSetup,configurationOnly,startOnHouseData,launchPlan,nativeCollection,onLaunched,onManageEquipment}:WizardProps){
 const communityMode=!!communityId,dialog=useRef<HTMLDialogElement>(null),titleId=useId();
 const measurementFormId=useId();
 const [actuatorEditor,setActuatorEditor]=useState(false),[measurementKind,setMeasurementKind]=useState<'calculated'|'forecast'>('calculated');
 const [tab,setTab]=useState(communityMode?'connections':startOnHouseData?'general':'channels'),[siteName,setSiteName]=useState(''),[rec,setRec]=useState(communityId||''),[owners,setOwners]=useState<Owner[]>([]),[ownerId,setOwner]=useState(startOnHouseData?siteId||'':'');
 const lastEquipment=useRef<string>('');
 const [profiles,setProfiles]=useState<Record<string,Profile|null>>({}),[sources,setSources]=useState<Source[]>([]);
 const [communityConnections,setConnections]=useState<Connection[]>([]),[connectors,setConnectors]=useState<Connector[]>([]);
 const [sourceEditor,setSourceEditor]=useState<Connection|null|undefined>(),[editing,setEditing]=useState<Channel|null|undefined>();
 const [initialMeasurement,setInitialMeasurement]=useState<string>();
 const [equipmentSourceEditing,setEquipmentSourceEditing]=useState(false);
 const [sourceConnection,setSourceConnection]=useState(''),[device,setDevice]=useState('');
 const [conflict,setConflict]=useState(false);
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [confirmReplace,setConfirmReplace]=useState(false);
 const [envKey,setEnvKey]=useState(''),[frequency,setFrequency]=useState(15),[timezone,setTimezone]=useState('UTC'),[snapshot,setSnapshot]=useState<RuntimeSnapshot|null>(null);
 const [predictorHouseId,setPredictorHouseId]=useState<string|null>(null);
 const [grace, setGrace] = useState(2);
 const [shareWithRec, setShareWithRec] = useState(false);
 const [recPeers, setRecPeers] = useState<RecPeer[]>([]);
 const [destinations,setDestinations]=useState<RuntimeHost[]>([]),[destination,setDestination]=useState(''),[launchPending,setLaunchPending]=useState(false);
 const launchRequest=useRef<string|null>(null);
 const reviewedRevision=useRef(launchPlan?.revision);
 const destinationImage = (host?: RuntimeHost) =>
   host?.allowed_images?.find(image => image === host.percepta_collection_image)
   ?? host?.allowed_images?.find(image => /percepta|data-provider/i.test(image));
 const selectedHost = destinations.find(host => host.id === destination);
 const replacement = launchPlan?.replace;
 const sourceMachine = replacement?.from;
 const selectedImage = launchPlan
   ? reviewedCollectorImage(selectedHost, replacement?.installedImage)
   : destinationImage(selectedHost);
 const selectedTarget = initialSetup && selectedImage
   ? {host_id: destination, image: selectedImage, recSharing: selectedImage === selectedHost?.percepta_collection_image}
   : target;
 const localMeters = new Set(Object.values(profiles).flatMap(p=>[...homeAssistantChannels(p,siteId)]));
 const privateHouse = !communityMode && localMeters.size > 0;
 const supportsRecSharing = !privateHouse && !!selectedTarget?.recSharing && !!rec;
 const currentCalculations = !!replacement?.installedImage || (selectedTarget?.recSharing ?? (nativeCollection || startOnHouseData));
 const owner=owners.find(o=>o.id===ownerId),profile=profiles[ownerId]||null;
 const connections=communityConnections.filter(c=>c.provider!=='icharging'||sourceForHouse(c,siteName,envKey,siteId));
 const source=owner?equipmentSource(owner,profile,sources,connections):null;
 const chosenSource=connections.find(c=>c.id===sourceConnection);
 const sourceProvider=chosenSource?.provider;
 const needsDevice=sourceProvider==='softcps'||sourceProvider==='cleanwatts_2';
 const sourceDirty=owner?.scope==='assets'&&(sourceConnection!==(source?.connection_id||'')||(needsDevice?device:'')!==(source?.device_id||''));
 const cancelEquipmentSource=()=>{
  setSourceConnection(source?.connection_id||'');
  setDevice(source?.device_id||'');
  setEquipmentSourceEditing(false);
  setNotice('');
  setError('');
 };
 const run=async(work:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await work();}catch(e){const stale=editing!==undefined&&(e as {status?:number}).status===409;if(stale)setConflict(true);setError(stale?'This change conflicts with the current data. Your edits have been kept. Copy anything you need before discarding and reloading.':(e as Error).message);}finally{setBusy(false);}};
 const readProfile=async(o:Owner)=>{const r=await fetch(`/community-api/api/${o.scope}/${o.id}/signals`);if(r.status===404)return null;if(!r.ok)throw Error('Unable to load measurements');const p=await r.json();if(!Array.isArray(p.capabilities))throw Error('Invalid measurement catalogue');return p as Profile;};
 const reloadProfile=async(o:Owner)=>{const p=await readProfile(o);setProfiles(previous=>({...previous,[o.id]:p}));};
 const selectOwner=(o:Owner)=>{const s=equipmentSource(o,profiles[o.id],sources,connections);setOwner(o.id);setSourceConnection(s?.connection_id||'');setDevice(s?.device_id||'');setEditing(undefined);setInitialMeasurement(undefined);setConflict(false);setActuatorEditor(false);setEquipmentSourceEditing(false);setNotice('');setError('');};
 const [planRevision,setPlanRevision]=useState(0);
 const changed=()=>{setSnapshot(null);setPlanRevision(revision=>revision+1);onChange();};
 useEffect(()=>{const node=dialog.current!,root=document.documentElement,overflow=root.style.overflow;root.style.overflow='hidden';node.showModal();return()=>{node.close();root.style.overflow=overflow;};},[]);
 useEffect(()=>{let live=true;void run(async()=>{
  let items:Owner[],community=communityId||'',assignmentsForEquipment:Source[]=[];
  if(communityMode){items=[{id:community,name:'Community data',scope:'recs'}];}
  else{
   const [site,assets,settings,assignments]=await Promise.all([api<Pick<CommunitySite,'name'|'external_references'>&{assigned_rec_id:string}>(`/community-api/api/sites/${siteId}`),api<Array<{id?:string;asset_id?:string;data?:{site_id?:string;site_Id?:string;name?:string;is_simulated?:boolean;lifecycle_status?:string};name?:string}>>('/community-api/api/assets/'),runtime<SiteCollectionSettings>(`/api/runtime/percepta/sites/${siteId}`),runtime<Source[]>(`/api/runtime/percepta/sites/${siteId}/equipment-sources`)]);
   if(!live)return;community=site.assigned_rec_id;setSiteName(site.name||'');setPredictorHouseId(siteHouseId(site));setEnvKey(settings.environment_key===siteId && initialSetup && !launchPlan?.replace
     ? (site.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase().slice(0,80) || siteId
     : settings.environment_key);setFrequency(settings.frequency_seconds);setTimezone(settings.timezone);setSources(assignments);
   setGrace(settings.grace_seconds ?? 2);
   setShareWithRec(settings.share_with_rec ?? false);
   setRecPeers(settings.rec_peers ?? []);assignmentsForEquipment=assignments;
   items=[...assets.filter(a=>String(a.data?.site_id||a.data?.site_Id)===siteId&&a.data?.lifecycle_status!=='retired').map(a=>({id:String(a.id||a.asset_id),name:a.data?.name||a.name||'Equipment',scope:'assets' as const,simulated:a.data?.is_simulated})),{id:siteId!,name:'House measurements',scope:'sites'},...(community?[{id:community,name:'Shared community data',scope:'recs' as const}]:[])];
  }
  const [cons,types,entries]=await Promise.all([runtime<Connection[]>(`/api/runtime/connections?community_id=${community}`),runtime<Connector[]>('/api/runtime/connector-types'),Promise.all(items.map(async o=>[o.id,await readProfile(o)] as const))]);
  if(!live)return;setRec(community);setOwners(items);setProfiles(Object.fromEntries(entries));setConnections(cons);setConnectors(types);
  if(communityMode)setOwner(community);
  if(equipmentId){const item=items.find(o=>o.id===equipmentId);if(!item)throw Error('Equipment is no longer available in this house.');const assigned=equipmentSource(item,Object.fromEntries(entries)[equipmentId],assignmentsForEquipment,cons);setOwner(equipmentId);setSourceConnection(assigned?.connection_id||'');setDevice(assigned?.device_id||'');}
  if(initialSetup&&!configurationOnly){
   const hosts=(await runtime<RuntimeHost[]>('/api/runtime/hosts')).filter(h=>h.mode==='docker'&&(launchPlan?h.id===launchPlan.hostId&&h.percepta_collection_image&&h.allowed_images?.includes(h.percepta_collection_image):destinationImage(h)));
   setDestinations(hosts);setDestination(hosts[0]?.id||'');
  }
  setReady(true);
 });return()=>{live=false;};},[siteId,communityId,initialSetup,configurationOnly,equipmentId,launchPlan]);
 const saveSource=()=>void run(async()=>{
  const saved=await runtime<Source>(`/api/runtime/percepta/sites/${siteId}/equipment/${owner!.id}/source`,{
   method:'PUT',body:JSON.stringify({connection_id:sourceConnection,device_id:needsDevice?device:null}),
  });
  setSources(previous=>[...previous.filter(s=>s.asset_id!==owner!.id),saved]);
  setDevice(saved.device_id||'');
  setEquipmentSourceEditing(false);
  changed();
  setNotice('Equipment default saved.');
 });
 const saveMeasurement=(body:unknown)=>void run(async()=>{if(conflict)return;if(owner?.scope==='recs'&&!communityMode)throw Error('Community data is edited from community Inventory only.');await api(`/community-api/api/${owner!.scope}/${owner!.id}/signals${editing?'/'+editing.capability_id:''}`,editing?.version?{...(body as object),expected_version:editing.version}:body,editing?'PUT':'POST');await reloadProfile(owner!);setEditing(undefined);setInitialMeasurement(undefined);changed();setNotice(actuatorEditor?'Actuator definition saved. No command was sent.':communityMode?'Shared measurement saved. Houses use this definition when their configuration is applied.':'Measurement saved.');});
 const startCollection=()=>void run(async()=>{
  if(configurationOnly||!snapshot)return;const host=selectedHost,image=selectedImage;if(!host||!image)throw Error('Choose a deployment destination.');launchRequest.current??=runtimeRequestId();setLaunchPending(true);
  try{const result=await runtime<{instance_id:string;operation:RuntimeOperation}>(`/api/runtime/percepta/sites/${siteId}/launch`,{method:'POST',body:JSON.stringify({request_id:launchRequest.current,version:snapshot.version,host_id:host.id,image,...(launchPlan?{draft_revision:reviewedRevision.current!}:{}),...(replacement?{replace_instance_id:replacement.instanceId,replace_container_id:replacement.containerId}:{})})});let operation=result.operation;
   for(let attempt=0;['pending','running'].includes(operation.status)&&attempt<45;attempt++){await new Promise(resolve=>setTimeout(resolve,1000));operation=await runtime<RuntimeOperation>('/api/runtime/operations/'+operation.id);}
   if(operation.status==='failed'){launchRequest.current=null;throw Error(operation.error||(launchPlan?.services?'The house deployment failed.':'Collection could not start.'));}if(operation.status!=='succeeded')throw Error(launchPlan?.services ? 'Deployment has not been confirmed yet. Check the existing operation before retrying.' : 'Start has not been confirmed yet. Check the existing operation before retrying.');onChange();onClose();onLaunched?.();
  }catch(e){
   if((e as {status?:number}).status===409){setSnapshot(null);launchRequest.current=null;}
   throw e;
  }finally{setLaunchPending(false);}
 });
 const steps=equipmentId?[['channels','Equipment']]:communityMode?[['connections','Sources'],['channels','Shared data']]:[['channels','Equipment'],['general','House data'],...configurationOnly?[]:[['settings',initialSetup?(launchPlan?.services?'Review deployment':'Review & start'):'Review changes']]];
 const step=steps.findIndex(([id])=>id===tab),hasEditor=sourceEditor!==undefined||editing!==undefined||equipmentSourceEditing||!!sourceDirty;
 const editingMeasurement=editing!==undefined&&!actuatorEditor&&sourceEditor===undefined;
 const cancelMeasurement=()=>{setEditing(undefined);setInitialMeasurement(undefined);setConflict(false);setError('');};
 const goToStep=(id:string)=>{setNotice('');setError('');if(id==='general')selectOwner(owners.find(o=>o.scope==='sites')!);else if(communityMode&&id==='channels')selectOwner(owners.find(o=>o.scope==='recs')!);else if(id==='channels'&&lastEquipment.current)selectOwner(owners.find(o=>o.id===lastEquipment.current)!);else setOwner('');setTab(id);};
 const closeEquipment = () => { lastEquipment.current = ''; goToStep('channels'); };
 const goBack = () => {
  if (sourceEditor !== undefined) { setSourceEditor(undefined); return; }
  if (editing !== undefined) { cancelMeasurement(); return; }
  if (equipmentSourceEditing) { cancelEquipmentSource(); return; }
  if (tab === 'channels' && owner?.scope === 'assets' && !equipmentId) { closeEquipment(); return; }
  if (step) goToStep(steps[step-1][0]);
  else onClose();
 };
 const reviewAction = () => {
  if (!initialSetup) return onClose();
  if (replacement && !confirmReplace) return setConfirmReplace(true);
  startCollection();
 };
 let reviewLabel = 'Done';
 if (launchPending) reviewLabel = launchPlan?.services ? 'Deploying…' : 'Starting…';
 else if (initialSetup && launchPlan?.services && !confirmReplace) reviewLabel = launchPlan.deployActionLabel || 'Deploy house';
 else if (initialSetup && !replacement) reviewLabel = 'Create & start';
 else if (initialSetup && sourceMachine) reviewLabel = confirmReplace ? 'Confirm move' : 'Move Percepta';
 else if (initialSetup) reviewLabel = confirmReplace ? 'Confirm replacement' : 'Replace Percepta';
 const equipment=owners.filter(o=>o.scope==='assets');
 const readingChannels=(id:string)=>(profiles[id]?.capabilities||[]).filter(c=>c.enabled&&c.capability_type!=='actuator');
 const privateMeter = owner?.scope==='assets' && readingChannels(owner.id).some(c=>localMeters.has(c));
 const collected=(c:Channel)=>localMeters.has(c)||!!c.collection||!c.mongo_binding;
 const returnChannel=(c:Channel)=>c.collection?.role==='input'&&['energy_consumption_prediction','solar_energy_prediction'].includes(c.collection.parameter_type_id);
 const reviewRows=owners.flatMap(o=>(profiles[o.id]?.capabilities||[]).filter(c=>c.enabled&&(privateHouse?localMeters.has(c)||(o.scope==='sites'&&returnChannel(c)):collected(c))).map(channel=>({owner:o,channel})));
 const reviewedChannelCount=snapshot?.channel_count??reviewRows.length;
 const connectionName=(c:Connection)=>sourceLabel(c,connections.filter(v=>v.provider===c.provider).length>1);
 const inEquipmentDetail=tab==='channels'&&owner?.scope==='assets';
 const backToEquipmentList=inEquipmentDetail&&!equipmentId&&!hasEditor;
 const originName=(o:Owner,c:Channel)=>{
  if(localMeters.has(c))return c.source==='home_assistant'?'Home Assistant':'Calculated by Percepta';
  if(c.capability_type==='actuator')return 'Actuator definition';
  if(c.collection?.role?.includes('output'))return 'Calculated by Percepta';
  if(!collected(c))return 'Stored readings';
  const id=o.scope==='assets'?c.collection?.source_binding?.connection_id||equipmentSource(o,profiles[o.id],sources,connections)?.connection_id:c.collection?.source_binding?.connection_id;
  const connection=connections.find(v=>v.id===id);
  return connection?connectionName(connection):'Source missing';
 };
 const equipmentSources=connections.filter(c=>c.id===source?.connection_id||(c.settings?.shelly_format!=='gen1_3em'&&equipmentConnector(c.provider,profile?.asset_type)&&sourceForHouse(c,siteName,envKey,siteId)));
 const selectedSource=connections.find(c=>c.id===source?.connection_id);
 const channelType=(c:Channel)=>{
   const type=c.collection?.parameter_type_id||c.name;
   if(['ev','electric_vehicle'].includes(profile?.asset_type||'')&&type==='state_of_charge')return 'soc';
   if(c.collection)return c.collection.parameter_type_id;
   if(c.enabled||c.mongo_binding)return c.name;
   const aliases:Record<string,Record<string,string>>={
     grid_meter:{energy_in:'energy_in_total',energy_out:'energy_out_total'},
     pv_system:{solar_generation:'energy'},
     ev_charger:{charging_power:'power',session_energy:'energy_in'},
   };
   return aliases[profile?.asset_type||'']?.[c.name]||c.name;
 };
 const availableMeasurements=equipmentMeasurements(profile?.asset_type,selectedSource?.provider)
   .filter(kind=>(selectedSource?.provider==='icharging'&&['ev_charger','charger'].includes(profile?.asset_type||''))||!profile?.capabilities.some(c=>c.enabled&&c.capability_type==='sensor'&&channelType(c)===kind));
 const chooseEquipmentMeasurement=(kind:string)=>{
   // A pending i-charging channel can belong to another plug on this charger.
   const templates=selectedSource?.provider==='icharging'?[]:profile?.capabilities.filter(c=>!c.enabled&&c.capability_type==='sensor'&&channelType(c)===kind);
   const template=templates?.find(c=>c.collection?.parameter_type_id===kind)??templates?.[0];
   setActuatorEditor(false);
   setInitialMeasurement(kind);
   setEditing(template||null);
 };
 const houseChannels=readingChannels(siteId||'');
 const isForecast=(c:Channel)=>c.collection?.role==='input';
 const route=forecastRoute(predictorHouseId||(/^[A-Za-z0-9_.:-]+$/.test(siteName)?siteName:envKey));
 const previousRoute=forecastRoute(envKey);
 const forecastBindings=new Set(houseChannels.filter(isForecast).map(c=>c.collection?.source_binding?.connection_id));
 const forecasts=connections.filter(c=>c.provider==='predictor'&&(c.site_id
   ? c.site_id===siteId
   : forecastBindings.has(c.id)||(c.settings?.exchange===route.exchange&&c.settings?.routing_key===route.routing_key)||(c.settings?.exchange===previousRoute.exchange&&c.settings?.routing_key===previousRoute.routing_key)));
 const saveConnection=(connection:Connection)=>{
  const existing=connections.some(c=>c.id===connection.id);
  setConnections(previous=>[...previous.filter(c=>c.id!==connection.id),connection]);
  if(owner?.scope==='assets'&&sourceEditor===null){
   if(connection.id!==sourceConnection)setDevice(connection.id===source?.connection_id?source.device_id||'':'');
   setSourceConnection(connection.id);
   setNotice(connection.id===source?.connection_id
    ? 'This equipment is already using that source.'
    : existing?'Existing source selected. Save to connect it to this equipment.':'Source added. Save to connect it to this equipment.');
  }
  setSourceEditor(undefined);changed();
 };
 const equipmentRow=(o:Owner)=>{
  const assigned=equipmentSource(o,profiles[o.id],sources,connections);
  const channels=readingChannels(o.id).filter(collected).length;
  return <button key={o.id} className="percepta-equipment-row" onClick={()=>{lastEquipment.current=o.id;selectOwner(o);}}>
    <EquipmentArt type={profiles[o.id]?.asset_type}/>
    <span className="percepta-equipment-copy">
      <strong>{o.name}</strong>
      {o.simulated&&<span className="percepta-simulated">Simulated</span>}
    </span>
    <small>{readingChannels(o.id).some(c=>localMeters.has(c))?`Home Assistant · ${channels} measurements`:assigned?`${channels} ${channels===1?'measurement':'measurements'}`:'No source connected'}</small>
    <ChevronRight size={17} aria-hidden="true"/>
  </button>;
 };
 const sharedData=rec&&<section className="percepta-shared-summary" aria-label="From your community"><div className="percepta-section-heading"><h3><Users size={18}/>From your community</h3></div><p>Included automatically. Edit these in community Inventory → Community data.</p>{readingChannels(rec).length?<ul>{readingChannels(rec).map(c=><li key={c.capability_id}><strong>{displayMeasurementName(c.name)}</strong><span>{originName(owners.find(o=>o.id===rec)!,c)}{c.collection?.source_binding?.match_key==='pt_spot_price'?' · Portugal':c.collection?.source_binding?.match_key==='es_spot_price'?' · Spain':''}</span></li>)}</ul>:<p>No shared data configured.</p>}</section>;
 const measurementCard=(c:Channel,stored=false)=><button key={c.capability_id} className="percepta-measurement-card" disabled={privateMeter||equipmentSourceEditing||(stored&&!source)} onClick={()=>{setInitialMeasurement(undefined);setActuatorEditor(false);setMeasurementKind(isForecast(c)?'forecast':'calculated');setEditing(c);}}><Activity size={18}/><strong>{displayMeasurementName(c.name)}{inEquipmentDetail && !stored && <small className="percepta-measurement-origin">{originName(owner!,c)}</small>}</strong><span>{c.unit||'State'}{!c.enabled?' · Pending':''}{stored?' · Stored readings':''}<ChevronRight size={14}/></span></button>;
 return <dialog ref={dialog} className="percepta-dialog runtime-modal" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
 <header className="percepta-dialog-header"><div><span className="eyebrow">{equipmentId?'Equipment settings':<>{communityMode?'Community setup':'Collection setup'} · step {step+1} of {steps.length}</>}</span><h2 id={titleId}>{equipmentId?'Equipment collection':communityMode?'Community data':'Configure Percepta'}</h2></div><button className="btn" aria-label="Close configuration" disabled={busy} onClick={onClose}><X size={18}/></button></header>
 {!equipmentId&&<ol className="wizard-steps" aria-label="Collection setup steps">{steps.map(([id,title],i)=><li key={id}><button disabled={busy||!ready||hasEditor||i>step} aria-current={i===step?'step':undefined} onClick={()=>goToStep(id)}><span>{i+1}</span>{title}</button></li>)}</ol>}
 <div className="percepta-dialog-content percepta-setup"><fieldset className="percepta-wizard-content" disabled={busy}>
 {error&&<p role="alert" className="notice">{error}{conflict&&owner&&<button className="btn" disabled={busy} onClick={()=>void run(async()=>{await reloadProfile(owner);setEditing(undefined);setConflict(false);setNotice('Latest data loaded. Select the measurement again to review and edit.');})}>Discard edits and reload</button>}</p>}{notice&&<p role="status">{notice}</p>}{!ready&&!error&&<div className="percepta-configuration-loading"><EVChargingLoader label="Loading configuration…"/></div>}
 {ready&&sourceEditor!==undefined?<PerceptaConnectionEditor
   key={sourceEditor?.id||'new'}
   communityId={rec}
   siteId={siteId}
   connection={sourceEditor||undefined}
   forecast={tab==='general'&&siteId?{siteId,name:`Predictor forecasts · ${siteName}`,...route}:undefined}
   connectors={connectors.filter(c=>communityMode?isPriceSource(c.id):tab==='general'?c.id==='predictor':equipmentConnector(c.id,profile?.asset_type)||c.id===sourceEditor?.provider)}
   onBusyChange={setBusy}
   onSave={saveConnection}
   onCancel={()=>setSourceEditor(undefined)}
 />:ready&&<>
 {tab==='general'&&siteId&&!equipmentId&&!communityMode&&!hasEditor&&<HouseForecastPlan siteId={siteId} revision={planRevision} onPrepared={()=>void run(async()=>{
  changed();
  const house=owners.find(o=>o.scope==='sites'&&o.id===siteId);
  if(house)await reloadProfile(house);
  setConnections(await runtime<Connection[]>('/api/runtime/connections?community_id='+rec));
 })}/>}
 {tab==='connections'&&<>
   <div className="percepta-section-heading"><div><h3>Community sources</h3><p>Connect the services that supply shared data.</p></div><button className="btn" onClick={()=>setSourceEditor(null)}><Plus size={16}/>Add source</button></div>
   <div className="percepta-source-grid">{connections.filter(c=>isPriceSource(c.provider)).map(c=><article className="percepta-source-card" key={c.id}>
     <div className="percepta-source-identity"><strong>{c.name}</strong><span>{connectors.find(t=>t.id===c.provider)?.name||c.provider}</span></div>
     <button className="percepta-source-edit" aria-label={'Edit connection '+c.name} title="Edit connection" onClick={()=>setSourceEditor(c)}><Pencil size={15}/></button>
   </article>)}</div>
 </>}
 {tab==='channels'&&!owner&&<section aria-label="Equipment in this house">
   <div className="percepta-section-heading">
     <div><h3>Equipment in {siteName||'this house'}</h3><p>Choose an equipment item to connect its source and set up its measurements.</p></div>
     {onManageEquipment&&<button className="btn" onClick={onManageEquipment}>Manage equipment</button>}
   </div>
   {equipment.length?<div className="percepta-device-list">{equipment.map(equipmentRow)}</div>:<p className="percepta-empty">Add equipment in Inventory to start collecting readings.</p>}
 </section>}
 {owner&&tab!=='settings'&&<>
   {owner.scope==='assets'&&<div className="percepta-device-heading"><EquipmentArt type={profile?.asset_type}/><h3>{owner.name}</h3>{owner.simulated&&<span className="percepta-simulated">Simulated</span>}</div>}
   {editing!==undefined?actuatorEditor?<PerceptaActuatorEditor channel={editing||undefined} onSave={saveMeasurement} onCancel={()=>{setEditing(undefined);setConflict(false);setError('');}} busy={busy||conflict}/>:
     <PerceptaMeasurementEditor
       key={initialMeasurement||editing?.capability_id||'new'}
       formId={measurementFormId}
       channel={editing||undefined} initialMeasurement={initialMeasurement}
       equipmentOptions={initialMeasurement?availableMeasurements:undefined}
       onSelectEquipmentMeasurement={chooseEquipmentMeasurement}
       owner={owner} profile={profile} source={source}
       connections={(owner.scope==='assets'?connections.filter(c=>equipmentSources.includes(c)||c.id===editing?.collection?.source_binding?.connection_id||c.provider==='cleanwatts_2'&&!c.site_id&&c.settings?.shelly_format!=='gen1_3em'):connections).map(c=>({...c,name:connectionName(c)}))}
       forecastSourceIds={forecasts.map(c=>c.id)}
       houseMeasurementKind={owner.scope==='sites'?measurementKind:undefined}
       frequency={frequency}
       vehicles={equipment.filter(o=>['ev','electric_vehicle'].includes(profiles[o.id]?.asset_type||''))}
       onSave={saveMeasurement}
       busy={busy||conflict}
     />:tab==='general'?<>
       <div className="percepta-house-data">
         <section aria-label="Calculated measurements">
           <div className="percepta-section-heading"><h3><Activity size={17}/>Calculated measurements</h3>{!currentCalculations&&<button className="btn" onClick={()=>{setMeasurementKind('calculated');setEditing(null);}}><Plus size={16}/>Add calculation</button>}</div>
           {currentCalculations?<dl className="percepta-derived-list">
             <div><dt>Solar generation</dt><dd>Percepta combines readings from the configured solar panels. The unit is shown in each message.</dd></div>
             <div><dt>Base household consumption</dt><dd>Set each grid meter’s role in Equipment. Percepta messages shows the house balance using main meters, solar and batteries, with EV charging deducted.</dd></div>
           </dl>:houseChannels.some(c=>!isForecast(c))&&<div className="percepta-measurement-grid">{houseChannels.filter(c=>!isForecast(c)).map(c=>measurementCard(c))}</div>}
         </section>
         {privateHouse?<section aria-label="Forecasts"><h3>Forecasts</h3><p>The shared Predictor reads consumption and solar generation from Telemetry.</p>{houseChannels.some(returnChannel)?<p>Forecast return configured · 96 intervals of 15 minutes. Check Percepta messages for delivery.</p>:<p>No forecast return configured.</p>}</section>:<section aria-label="Forecasts">
           <div className="percepta-section-heading"><h3><Activity size={17}/>Forecasts <span className="percepta-readonly">Optional</span></h3>
             {forecasts.length>0?<button className="btn" onClick={()=>{setMeasurementKind('forecast');setEditing(null);}}><Plus size={16}/>Add forecast</button>:<button className="btn" disabled={!connectors.some(c=>c.id==='predictor'&&c.available)} onClick={()=>setSourceEditor(null)}><Plus size={16}/>Add forecast source</button>}
           </div>
           {forecasts.length?forecasts.map(c=><div className="percepta-forecast-feed" key={c.id}><PlugZap size={17}/><span><strong>{c.name}</strong><small>{c.settings?.exchange}</small></span>{!c.managed_forecast_return&&<button className="btn text" aria-label={'Edit '+c.name} onClick={()=>setSourceEditor(c)}><Pencil size={16}/></button>}</div>):<p className="percepta-helper">Connect the Predictor feed to collect solar and consumption forecasts.</p>}
           {houseChannels.some(isForecast)&&<div className="percepta-measurement-grid">{houseChannels.filter(isForecast).map(c=>measurementCard(c))}</div>}
         </section>}
         {!privateHouse&&sharedData}
       </div>
     </>:<>
       {owner.scope==='assets'&&(privateMeter?<section className="percepta-source-summary" aria-label="Data source">
         <div className="percepta-source-copy"><h4>Data source</h4>
           <strong>Home Assistant</strong><small>Local collection · read only · every minute</small>
         </div>
       </section>:equipmentSourceEditing?<form className="percepta-equipment-source" onSubmit={e=>{e.preventDefault();if(sourceDirty)saveSource();}}>
         <h4>Connect equipment</h4>
         <p className="percepta-helper">Choose a saved source or add one. New measurements inherit this source. Each measurement can use its own adapter.</p>
         <div className="percepta-fields">
           <label>Data source<select required value={sourceConnection} onChange={e=>{setSourceConnection(e.target.value);setDevice(e.target.value===source?.connection_id?source.device_id||'':'');}}>
             <option value="">Choose a saved source</option>
             {equipmentSources.map(c=><option key={c.id} value={c.id}>{connectionName(c)}</option>)}
           </select></label>
           {needsDevice&&<label>{sourceProvider==='cleanwatts_2'?'RabbitMQ exchange':'Device identifier'}
             <input required value={device} onChange={e=>setDevice(e.target.value)} placeholder={sourceProvider==='cleanwatts_2'?'Shelly-meters-example':undefined}/>
           </label>}
         </div>
         <div className="percepta-source-form-actions">
           <button type="button" className="btn text" onClick={()=>setSourceEditor(null)}><Plus size={15}/>Add data source</button>
           {chosenSource&&<button type="button" className="btn text" onClick={()=>setSourceEditor(chosenSource)}><Pencil size={15}/>Edit shared source</button>}
           <div className="percepta-source-controls">
             <button type="button" className="btn" onClick={cancelEquipmentSource}>Cancel</button>
             <button className="btn primary" disabled={!sourceDirty||!sourceConnection||(needsDevice&&!device.trim())}>Save equipment source</button>
           </div>
         </div>
       </form>:<section className="percepta-source-summary" aria-label="Data source">
         <div className="percepta-source-copy">
           <h4>Data source</h4>
           <strong>{selectedSource?connectionName(selectedSource):source?'Source unavailable':'No source connected'}</strong>
           {source?.device_id&&<small>{selectedSource?.provider==='cleanwatts_2'?'RabbitMQ exchange':'Device identifier'} · {source.device_id}</small>}
         </div>
         <button className={selectedSource?'btn':'btn primary'} onClick={()=>setEquipmentSourceEditing(true)}>{selectedSource?'Source settings':'Connect source'}</button>
       </section>)}
       {!equipmentSourceEditing&&<>
       {communityMode&&<p className="percepta-step-description">Shared prices and totals are included when houses apply their configuration.</p>}
       <div className="percepta-section-heading">
         <div><h4>Measurements</h4>
           {inEquipmentDetail&&!privateMeter&&!selectedSource&&<p>Choose an adapter for each measurement.</p>}
           {inEquipmentDetail&&selectedSource&&!availableMeasurements.length&&<p>All suggested measurements are configured. Select one to edit it.</p>}
         </div>
         {!privateMeter&&(!inEquipmentDetail||availableMeasurements.length>0)&&<button className="btn" disabled={inEquipmentDetail&&!equipmentSources.length} onClick={()=>{
           if(inEquipmentDetail)chooseEquipmentMeasurement(availableMeasurements[0]);
           else {setActuatorEditor(false);setInitialMeasurement(undefined);setEditing(null);}
         }}><Plus size={15}/>Add measurement</button>}
       </div>
       {readingChannels(owner.id).some(collected)&&<div className={inEquipmentDetail?'percepta-equipment-measurements':'percepta-measurement-grid'}>{readingChannels(owner.id).filter(collected).map(c=>measurementCard(c))}</div>}
       {inEquipmentDetail&&profile?.capabilities.some(c=>!c.enabled&&c.collection?.role==='input'&&c.collection.source_binding)&&<section><h4>Pending measurements</h4><div className="percepta-equipment-measurements">{profile.capabilities.filter(c=>!c.enabled&&c.collection?.role==='input'&&c.collection.source_binding).map(c=>measurementCard(c))}</div></section>}
       {readingChannels(owner.id).some(c=>!collected(c))&&<details>
         <summary>Stored readings ({readingChannels(owner.id).filter(c=>!collected(c)).length})</summary>
         <p className="percepta-helper">Connect a source and open a stored channel to configure live collection for it.</p>
         <div className={inEquipmentDetail?'percepta-equipment-measurements':'percepta-measurement-grid'}>{readingChannels(owner.id).filter(c=>!collected(c)).map(c=>measurementCard(c,true))}</div>
       </details>}
       {!privateMeter&&owner.scope==='assets'&&(['battery','ev_charger','pv_panel','solar_pv','solar_panel'].includes(profile?.asset_type||'')||profile?.capabilities.some(c=>c.capability_type==='actuator'))&&
         <section className="percepta-actuators"><div className="percepta-section-heading"><h4><SlidersHorizontal size={16}/>Actuators</h4>{['battery','ev_charger','pv_panel','solar_pv','solar_panel'].includes(profile?.asset_type||'')&&<button className="btn" disabled={equipmentSourceEditing} onClick={()=>{setActuatorEditor(true);setEditing(null);}}><Plus size={15}/>Add actuator</button>}</div>
         <div className="percepta-measurement-grid">{profile?.capabilities.filter(c=>c.capability_type==='actuator').map(c=><button key={c.capability_id} className="percepta-measurement-card" disabled={equipmentSourceEditing} onClick={()=>{setActuatorEditor(true);setEditing(c);}}><SlidersHorizontal size={16}/><strong>{displayMeasurementName(c.name)}</strong><span>{c.unit||'Command'}<ChevronRight size={14}/></span></button>)}</div></section>}
       {owner.scope==='assets'&&profile&&<details className="percepta-technical-settings"><summary>Advanced equipment settings</summary><form onSubmit={e=>{e.preventDefault();void run(async()=>{await api('/telemetry-api/api/telemetry-profiles/'+profile.profile_id,{entity_key:profile.entity_key||null},'PUT');changed();setNotice('Technical identifier saved.');});}}><label>Percepta equipment ID<input value={profile.entity_key||''} onChange={e=>setProfiles(previous=>({...previous,[ownerId]:{...profile,entity_key:e.target.value}}))}/><small>Used in Percepta messages. Leave blank for an automatic ID.</small></label><button className="btn">Save technical settings</button></form></details>}
       </>}
     </>}
 </>}
 {!configurationOnly&&tab==='settings'&&<><div className="percepta-review-overview">
   <div><h3>{launchPlan?.services ? 'Review house deployment' : 'Review collection'}</h3><p>{siteName}</p></div>
   <b>{reviewedChannelCount} {reviewedChannelCount===1?'channel':'channels'}</b>
 </div>
 {reviewRows.length>0&&<details className="percepta-review-table"><summary>Review channels and sources</summary><table><thead><tr><th>Channel</th><th>Equipment or scope</th><th>Source</th></tr></thead><tbody>{reviewRows.map(({owner:o,channel:c})=><tr key={c.capability_id}><td>{displayMeasurementName(c.name)}</td><td>{o.name}</td><td>{originName(o,c)}</td></tr>)}</tbody></table></details>}
 {initialSetup&&launchPlan&&!selectedHost&&<p role="alert">The planned machine is no longer available. Return to deployment setup to choose another.</p>}
 {initialSetup&&launchPlan?.services&&<section className="percepta-launch-services" aria-label="House deployment plan">
   <h4>House deployment plan</h4>
   <ul>{launchPlan.services.map(service=><li key={service.name}><strong>{service.name}</strong>{service.destination&&<span>{service.destination}</span>}</li>)}</ul>
 </section>}
 {initialSetup&&!launchPlan&&<div className="percepta-launch-destination">{destinations.length>1?<label>Run collection on<select value={destination} onChange={e=>{setDestination(e.target.value);setSnapshot(null);launchRequest.current=null;}}>{destinations.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select></label>:destinations.length===1?<p>Run collection on {destinations[0].name}</p>:<p role="alert">A platform administrator needs to enable a deployment destination before collection can start.</p>}</div>}
 <form id="percepta-review-form" className="percepta-review-settings" onSubmit={event => {
   event.preventDefault();
   void run(async () => {
     if (launchPlan && !selectedImage) throw Error('The destination needs an approved image for this collector.');
     await runtime(`/api/runtime/percepta/sites/${siteId}`, {
       method: 'PUT',
       body: JSON.stringify({
         environment_key: envKey, frequency_seconds: frequency, timezone, grace_seconds: grace,
         ...(supportsRecSharing ? {share_with_rec: shareWithRec} : {}),
       }),
     });
   if (launchPlan?.resolveRevision) reviewedRevision.current = await launchPlan.resolveRevision();
   const params = selectedTarget
       ? '?' + new URLSearchParams({host_id: selectedTarget.host_id, image: selectedTarget.image,...(launchPlan?{draft_revision:reviewedRevision.current!}:{})})
       : '';
     setConfirmReplace(false);
     setSnapshot(await runtime(`/api/runtime/percepta/sites/${siteId}/preview${params}`, {method: 'POST'}));
     if (supportsRecSharing) {
       const settings = await runtime<SiteCollectionSettings>(`/api/runtime/percepta/sites/${siteId}`);
       setRecPeers(settings.rec_peers ?? []);
     }
     launchRequest.current = null;
     onChange();
   });
 }}>
   <div className="percepta-fields">
     <label>Collection interval (seconds)<input type="number" min="5" readOnly={privateHouse} value={frequency} onChange={event => {setFrequency(Number(event.target.value)); setSnapshot(null);}} /></label>
     <label>Timezone<input readOnly={privateHouse} value={timezone} onChange={event => {setTimezone(event.target.value); setSnapshot(null);}} /></label>
   </div>
   {supportsRecSharing && <section aria-label="Community sharing">
     <h4>Community sharing</h4>
     <label className="percepta-check">
       <input type="checkbox" checked={shareWithRec} onChange={event => {setShareWithRec(event.target.checked); setSnapshot(null);}} />
       Share readings with this community
     </label>
     <p className="percepta-helper">Houses that enable sharing become peers. Choose Community in the measurement settings to share a reading. Apply the new configuration on each affected house.</p>
     {shareWithRec && (recPeers.length > 0
       ? <ul aria-label="Other houses sharing readings">{recPeers.map(peer => <li key={peer.site_id}>{peer.name}</li>)}</ul>
       : <p className="percepta-helper">No other house has enabled sharing yet.</p>)}
   </section>}
   <details>
     <summary>Advanced settings</summary>
     <div className="percepta-fields">
       <label>Percepta route name<input required readOnly={privateHouse} value={envKey} onChange={event => {setEnvKey(event.target.value); setSnapshot(null);}} /><small>Unique name used by RabbitMQ and community sharing.</small></label>
       <label>Grace period (seconds)<input type="number" min="0" max="30" readOnly={privateHouse} value={grace} onChange={event => {setGrace(Number(event.target.value)); setSnapshot(null);}} /></label>
     </div>
   </details>
 </form>
 {snapshot&&<div className="percepta-review" role="status"><h4>Configuration ready</h4>{snapshot.warnings.map(w=><p key={w}>{w}</p>)}<details><summary>Generated configuration</summary><pre>{JSON.stringify(snapshot.payload,null,2)}</pre></details></div>}
 {snapshot && confirmReplace && <section className="percepta-replace" aria-label={sourceMachine ? 'Confirm move' : 'Confirm replacement'}>
  <h4>{sourceMachine ? 'Move' : 'Replace'} Percepta for {siteName}?</h4>
  <p>{sourceMachine
    ? `Collection on ${sourceMachine} will stop before it starts on ${selectedHost?.name}.`
    : `Collection will pause while the reviewed configuration starts on ${selectedHost?.name}.`}</p>
  <button className="btn text" onClick={() => setConfirmReplace(false)}>Keep current instance</button>
 </section>}</>}
 </>}
 </fieldset></div>
 <footer className="percepta-wizard-footer">
  {hasEditor&&!editingMeasurement&&<small aria-live="polite">Save or cancel the current edit.</small>}
  {editingMeasurement?<div>
   <button type="button" className="btn" disabled={busy} onClick={cancelMeasurement}>Cancel</button>
   <button type="submit" form={measurementFormId} className="btn primary" disabled={busy||conflict}>{busy?'Saving…':'Save measurement'}</button>
  </div>:<div>
   <button className="btn" disabled={busy || (!!sourceDirty && sourceEditor === undefined && editing === undefined)} onClick={goBack}>
    {backToEquipmentList ? <><ArrowLeft size={15} aria-hidden="true"/>All equipment</> : step || hasEditor ? 'Back' : 'Close'}
   </button>
   {equipmentId || (step === steps.length - 1 && (communityMode || configurationOnly))
    ? <button className="btn primary" disabled={busy || hasEditor} onClick={onClose}>Done</button>
    : step < steps.length - 1
      ? <button className="btn primary" disabled={!ready || busy || hasEditor} onClick={() => goToStep(steps[step+1][0])}>
         {communityMode ? 'Next: shared data' : step === 0 ? 'Next: house data' : 'Next: review'}
        </button>
      : snapshot
        ? <button className="btn primary" disabled={busy || (initialSetup && !destination)} onClick={reviewAction}>{reviewLabel}</button>
        : <button form="percepta-review-form" type="submit" className="btn primary" disabled={!ready || busy || (initialSetup && !destination)}>
           {busy ? 'Generating…' : 'Generate configuration'}
          </button>}
  </div>}
 </footer>
 </dialog>;
}
