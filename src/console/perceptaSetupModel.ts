export type Connection={id:string;managed_forecast_return?:boolean;name:string;provider:string;site_id?:string|null;settings?:{url?:string;host?:string;port?:number;vhost?:string;data_path?:string;exchange?:string;routing_key?:string;queue_prefix?:string|null;shelly_format?:'native'|'gen1_3em'|null};has_credentials?:boolean};
export type Connector={id:string;name:string;transport:string;available:boolean;defaults:NonNullable<Connection['settings']>;credentials:'required'|'optional'|'none'};
export type Source={asset_id:string;connection_id:string;device_id:string|null};
export type Contract={parameter_type_id:string;vehicle_id?:string|null;parameter_key?:string|null;necessary:boolean;privacy:string;role:string;temporal_behavior?:{cumulative:boolean;periodicity:{value:number;unit:string};aggregation_operation:string;fill_operation:string}|null;source_binding?:{connection_id:string;fetch_key?:string|null;match_key?:string|null;topic?:string|null;shelly_accumulation?:string|null;source_measurement_unit?:'Wh'|'kWh'|'W'|'kW'|'%'|'ratio'|'Status'|null;mapping_required:boolean}|null};
export type Channel={version?:string|null;capability_id:string;name:string;unit:string;enabled:boolean;capability_type:string;data_type:string;quantity?:string;source?:string|null;tag?:string|null;collection?:Contract|null;mongo_binding?:unknown};
export type Profile={profile_id:string;asset_type:string;entity_key?:string;capabilities:Channel[]};
export type Owner={id:string;name:string;scope:'assets'|'sites'|'recs';simulated?:boolean};
export const isPriceSource = (provider: string) => provider === 'ren' || provider === 'omie';
const houseNumber = (value: string) => value.match(/(?:^|[^a-z0-9])r-?h-?(\d+)(?=$|[^a-z0-9])/i)?.[1];

export function forecastRoute(houseId: string) {
 return {exchange: `pred.${houseId}`, routing_key: `q.pred.${houseId}`};
}

export function sourceForHouse(connection: Connection, siteName: string, environmentKey: string, siteId?: string) {
 if (connection.provider === 'icharging') return !!siteId && connection.site_id === siteId;
 const house = houseNumber(environmentKey) || houseNumber(siteName);
 const sourceHouse = ['pulsecharge','predictor'].includes(connection.provider)
   ? houseNumber(connection.settings?.exchange || '') || houseNumber(connection.settings?.routing_key || '')
   : undefined;
 return !house || !sourceHouse || Number(house) === Number(sourceHouse);
}

export function sourceLabel(connection: Connection, duplicateProvider = false) {
 if (connection.provider === 'cleanwatts_2' && !duplicateProvider && /^Cleanwatts RabbitMQ · RH\d+ and RH\d+$/i.test(connection.name)) {
   return 'Cleanwatts RabbitMQ · community connection';
 }
 return connection.name;
}

export function chargingMeasurements(assetType?: string) {
 switch (assetType) {
   case 'ev_charger': case 'charger': return ['power_in_total','electric_vehicle'];
   case 'pv': case 'pv_panel': case 'pv_system': case 'solar_pv': case 'solar_panel': return ['power_out_total'];
   case 'battery': case 'storage': return ['state_of_charge'];
   case 'grid_meter': case 'meter': return ['power_in_total','power_in_l1','power_in_l2','power_in_l3'];
   default: return [];
 }
}

export function equipmentConnector(provider: string, assetType?: string) {
 if (isPriceSource(provider) || provider === 'predictor') return false;
 if (!assetType) return true;
 if (provider === 'icharging') return chargingMeasurements(assetType).length > 0;
 if (provider === 'cleanwatts_2') return assetType === 'grid_meter';
 if (provider === 'pulsecharge') return ['ev','electric_vehicle'].includes(assetType);
 if (provider === 'cleanwatts') return ['grid_meter','pv_panel','pv_system','solar_pv','solar_panel','battery','ev_charger'].includes(assetType);
 return true;
}
export async function api<T>(path:string,body?:unknown,method='GET'):Promise<T>{
 const response=await fetch(path,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!response.ok){const error=await response.json().catch(()=>({}));const failure=Object.assign(new Error(error.error?.message||(typeof error.detail==='string'?error.detail:JSON.stringify(error.detail||'Unable to save configuration'))),{status:response.status,code:error.error?.code});throw failure;}
 return response.json();
}
export function equipmentSource(owner:Owner,profile:Profile|null|undefined,sources:Source[],connections:Connection[]):Source|null{
 const stored=sources.find(source=>source.asset_id===owner.id);if(stored)return stored;
 const bindings=(profile?.capabilities||[]).filter(c=>c.enabled&&c.collection?.role==='input').map(c=>c.collection?.source_binding).filter(Boolean);
 const ids=new Set(bindings.map(b=>b!.connection_id));if(ids.size!==1)return null;
 const devices=new Set(bindings.map(b=>b!.fetch_key).filter(Boolean));
 return {asset_id:owner.id,connection_id:[...ids][0],device_id:devices.size===1&&['softcps','cleanwatts_2'].includes(connections.find(c=>c.id===[...ids][0])?.provider||'')?[...devices][0]!:null};
}

// A private node has no editable server-side connection. Match only channels
// registered by the collector for this house and the same applied revision.
export function homeAssistantChannels(profile: Profile | null | undefined, siteId?: string) {
  const selected = new Set<Channel>();
  if (!siteId || !profile?.entity_key) return selected;
  const revision = (channel: Channel) => {
    const binding = channel.mongo_binding as { percepta_site_id?: string; percepta_revision?: string; field?: string } | null;
    if (!channel.enabled || channel.capability_type !== 'sensor' || channel.collection ||
        binding?.percepta_site_id !== siteId || !binding.percepta_revision ||
        binding.field !== `payload.entities.${profile.entity_key}.parameters.${profile.entity_key}_${channel.quantity}.final_values.0.value`) return;
    return binding.percepta_revision;
  };
  for (const energy of profile.capabilities) {
    const version = revision(energy);
    if (!version || energy.source !== 'home_assistant' || !energy.tag?.startsWith('sensor.') ||
        energy.unit !== 'kWh' || !/^energy_(in|out)_total$/.test(energy.quantity || '')) continue;
    selected.add(energy);
    const derived = profile.capabilities.find(c => revision(c) === version && c.source === 'percepta' &&
      c.tag === `${profile.entity_key}_${energy.quantity}` && c.unit === 'kW' &&
      c.quantity === energy.quantity?.replace('energy_', 'power_'));
    if (derived) selected.add(derived);
  }
  return selected;
}
