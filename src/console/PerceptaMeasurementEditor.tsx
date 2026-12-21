import {useState} from 'react';
import {chargingMeasurements,isPriceSource,type Channel,type Connection,type Contract,type Owner,type Profile,type Source} from './perceptaSetupModel';
const labels:Record<string,string>={power_in_total:'Total input power',power_out_total:'Total output power',energy_in_total:'Total grid import',energy_out_total:'Total grid export',energy_in:'Energy imported',energy_out:'Energy exported',energy:'Solar energy',state_of_charge:'Battery charge',soc:'Vehicle charge',power:'Power',session_status:'Charging session',electric_vehicle:'Connected vehicle',flexibility:'Vehicle flexibility',price:'Electricity price',energy_price:'Electricity price',solar_generation:'Solar generation',non_shiftable_load:'Base household consumption',energy_consumption_prediction:'Consumption forecast',solar_energy_prediction:'Solar forecast',power_consumption_prediction:'Consumption forecast · Power',solar_power_prediction:'Solar forecast · Power'};
const available:Record<string,string[]>={grid_meter:['energy_in_total','energy_out_total',...['in','out'].flatMap(flow=>['l1','l2','l3'].map(phase=>'energy_'+flow+'_'+phase))],battery:['energy_in','energy_out','state_of_charge'],pv_panel:['energy'],pv_system:['energy'],solar_pv:['energy'],solar_panel:['energy'],ev_charger:['power','energy_in','session_status','electric_vehicle'],electric_vehicle:['soc','flexibility'],ev:['soc','flexibility']};
const forecasts:Record<string,string>={energy_consumption_prediction:'consumption',solar_energy_prediction:'production'};
export const displayMeasurementName = (name: string) =>
  labels[name] || (/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(name) ? name : '').replace(/^energy_(in|out)_(l[123])$/, (_, flow: string, phase: string) =>
    `Grid ${flow === 'in' ? 'import' : 'export'} · ${phase.toUpperCase()}`).replaceAll('_', ' ') || name;
export const measurementLabel = (parameter: string, assetType?: string) =>
  assetType === 'ev_charger' && parameter === 'energy_in' ? 'Charging energy' : displayMeasurementName(parameter);
export const equipmentMeasurements=(assetType?:string,provider?:string)=>
  provider==='icharging'?chargingMeasurements(assetType):available[assetType||'']||['energy_in_total'];
const chargingUnit=(parameter:string)=>parameter==='electric_vehicle'?'1':parameter==='state_of_charge'?'%':'kW';
const chargingField=(parameter:string)=>parameter==='power_out_total'?'pv.production':parameter==='state_of_charge'?'battery.soc':undefined;

// The native launcher requests one observation per site collection period.
function chargingInput(parameter:string,connectionId:string,frequency:number):Contract {
 const vehicle=parameter==='electric_vehicle';
 return {
   parameter_type_id:parameter,role:'input',necessary:false,privacy:'private',
   source_binding:{
     connection_id:connectionId,mapping_required:true,match_key:chargingField(parameter),
     ...(!vehicle?{source_measurement_unit:parameter==='state_of_charge'?'%' as const:'kW' as const}:{}),
   },
   ...(!vehicle?{temporal_behavior:{
     cumulative:false,periodicity:{value:frequency,unit:'seconds'},
     aggregation_operation:parameter==='state_of_charge'?'last':'mean',fill_operation:'none',
   }}:{}),
 };
}
const valueType=(p:string)=>p==='flexibility'?'object':['session_status','electric_vehicle'].includes(p)?'string':'float';
const shelly:Record<string,string>={energy_in_total:'total_act',energy_out_total:'total_act_ret',energy_in_l1:'a_total_act_energy',energy_in_l2:'b_total_act_energy',energy_in_l3:'c_total_act_energy',energy_out_l1:'a_total_act_ret_energy',energy_out_l2:'b_total_act_ret_energy',energy_out_l3:'c_total_act_ret_energy'};
const softcpsBatteryFields:Record<string,string>={energy_in:'energy_charged_kwh_window',energy_out:'energy_discharged_kwh_window',state_of_charge:'soc_pct'};
const defaultSoftcpsField=(parameter:string)=>softcpsBatteryFields[parameter]||parameter;
const shellyTopics={em:'/status/emdata:0',em1:'/status/em1data:0'};
type ShellyFormat=keyof typeof shellyTopics;
const shellyField=(format:ShellyFormat,parameter:string)=>{
 if(format==='em')return shelly[parameter];
 if(/^energy_in_(total|l1)$/.test(parameter))return 'total_act_energy';
 if(/^energy_out_(total|l1)$/.test(parameter))return 'total_act_ret_energy';
};
export function PerceptaMeasurementEditor({formId,channel,initialMeasurement,equipmentOptions,onSelectEquipmentMeasurement,owner,profile,source,connections,forecastSourceIds,houseMeasurementKind,frequency,vehicles,onSave,busy}:{formId:string;channel?:Channel;initialMeasurement?:string;equipmentOptions?:string[];onSelectEquipmentMeasurement:(kind:string)=>void;owner:Owner;profile:Profile|null;source:Source|null;connections:Connection[];forecastSourceIds?:string[];houseMeasurementKind?:'calculated'|'forecast';frequency:number;vehicles:Array<{id:string;name:string}>;onSave:(body:unknown)=>void;busy:boolean}){
 const [adapter,setAdapter]=useState(channel?.collection?.source_binding?.connection_id||source?.connection_id||'');
 const connection=connections.find(c=>c.id===adapter);
 const provider=connection?.provider;
 const legacyGen1=provider==='cleanwatts_2'&&connection?.settings?.shelly_format==='gen1_3em';
 const choices=owner.scope==='recs'?['energy_in_total','energy_out_total','price']:owner.scope==='sites'?houseMeasurementKind==='forecast'?Object.keys(forecasts):['solar_generation','non_shiftable_load']:equipmentMeasurements(profile?.asset_type,provider);
 const suggestedOptions=provider===connections.find(c=>c.id===source?.connection_id)?.provider?equipmentOptions:undefined;
 const forecastSources = connections.filter(c=>c.provider==='predictor'&&(!forecastSourceIds||forecastSourceIds.includes(c.id)||c.id===channel?.collection?.source_binding?.connection_id));
 const priceSources = connections.filter(c => isPriceSource(c.provider));
 const defaultPriceSource = priceSources.find(c => c.provider === 'omie') ?? priceSources[0];
 const priceBinding = (id: string, market = 'pt_spot_price') => {
   const native = priceSources.some(c => c.id === id && c.provider === 'omie');
   return {connection_id: id, match_key: native ? market : 'price', mapping_required: native};
 };
 const priceTiming = (native: boolean) => ({
   cumulative: false,
   periodicity: native ? {value: 15, unit: 'min'} : {value: frequency, unit: 'seconds'},
   aggregation_operation: 'mean',
   fill_operation: 'linear',
 });
 const make=(parameter:string,selected=connection):Contract=>{
  const provider=selected?.provider;
  const legacyGen1=selected?.settings?.shelly_format==='gen1_3em';
  const id=selected?.id||'';
  if(provider==='icharging'&&owner.scope==='assets')return chargingInput(parameter,id,frequency);
  const device=source?.connection_id===id ? source?.device_id : undefined;
  if(parameter==='price'||parameter==='energy_price')return {
    parameter_type_id: parameter, role: 'input', necessary: true, privacy: 'community',
    temporal_behavior: priceTiming(defaultPriceSource?.provider === 'omie'),
    source_binding: priceBinding(defaultPriceSource?.id ?? ''),
  };
  if(forecasts[parameter])return {parameter_type_id:parameter, role:'input', necessary:true, privacy:'private', source_binding:{connection_id:forecastSources[0]?.id||'',match_key:forecasts[parameter],source_measurement_unit:'kWh',mapping_required:true}};
  const output = owner.scope !== 'assets';
  const state = ['state_of_charge','soc','session_status','electric_vehicle','flexibility'].includes(parameter);
  const needsTemporal = provider !== 'pulsecharge' && !['session_status','electric_vehicle','flexibility'].includes(parameter);
  const temporal = {
    cumulative: parameter.startsWith('energy'),
    periodicity: {
      value: provider === 'cleanwatts_2' ? Math.max(60, Math.ceil(frequency / 60) * 60)
        : provider === 'cleanwatts' ? (profile?.asset_type === 'grid_meter' ? 900 : state ? 60 : 300) : frequency,
      unit: 'seconds',
    },
    aggregation_operation: state ? 'last' : parameter === 'power' ? 'mean' : 'sum',
    fill_operation: 'linear',
  };
  const sourceUnit = state ? (parameter === 'session_status' ? 'Status' : '%') : parameter === 'power' ? 'kW' : 'kWh';
  const existingShellyBinding=provider==='cleanwatts_2'?profile?.capabilities
   .filter(c=>c.enabled)
   .map(c=>c.collection?.source_binding)
   .find(binding=>binding?.connection_id===id&&binding?.fetch_key===device&&
     (binding?.topic===shellyTopics.em||binding?.topic===shellyTopics.em1)):undefined;
  const format=!legacyGen1&&existingShellyBinding?.topic===shellyTopics.em1?'em1':'em';
  const exampleField=(legacyGen1||existingShellyBinding)&&shellyField(format,parameter);
  return {
    parameter_type_id: parameter,
    role: output ? (owner.scope === 'recs' ? 'community_output' : 'site_output') : 'input',
    necessary: parameter !== 'session_status',
    privacy: owner.scope === 'recs' ? 'community' : 'private',
    ...(output ? {} : {
      ...(needsTemporal ? {temporal_behavior: temporal} : {}),
      source_binding: {
        connection_id: id,
        fetch_key: device || (provider==='cleanwatts'&&channel?.source==='cleanwatts'?channel.tag:undefined),
        match_key: provider==='softcps'?defaultSoftcpsField(parameter):exampleField||undefined,
        mapping_required: parameter !== 'electric_vehicle',
        ...(provider === 'cleanwatts_2' ? {
          shelly_accumulation:'lifetime',
          ...(exampleField?{topic:shellyTopics[format],source_measurement_unit:legacyGen1?'Wh':existingShellyBinding?.source_measurement_unit||'Wh'}:{}),
        } : {}),
        ...(['cleanwatts','pulsecharge','softcps'].includes(provider || '') &&
          !['electric_vehicle','flexibility'].includes(parameter) ? {source_measurement_unit: sourceUnit as 'kWh'|'kW'|'%'|'Status'} : {}),
      },
    }),
  };
 };
 const parameter=channel?.collection?.parameter_type_id||initialMeasurement||(channel&&choices.includes(channel.name)?channel.name:choices[0]);
 const [contract,setContract]=useState<Contract>(()=>{
  const current=channel?.collection?structuredClone(channel.collection):make(parameter);
  if(owner.scope!=='assets'||current.role!=='input')return current;
  const prior=current.source_binding;
  const inherited=source?.connection_id===adapter ? source.device_id : undefined;
  current.source_binding={mapping_required:true,...prior,connection_id:adapter,
    fetch_key:prior?.fetch_key || inherited || (provider==='cleanwatts'&&channel?.source==='cleanwatts'?channel.tag:undefined)};
  if(provider==='softcps'&&!current.source_binding.match_key)
    current.source_binding.match_key=defaultSoftcpsField(parameter);
  return current;
 });
 const defaultUnit=(parameter:string,adapter=provider)=>adapter==='icharging'?chargingUnit(parameter):parameter==='price'||parameter==='energy_price'?(defaultPriceSource?.provider==='omie'?'EUR/kWh':'EUR/MWh'):parameter==='state_of_charge'||parameter==='soc'?'ratio':parameter==='power'?'kW':parameter==='session_status'?'Status':['electric_vehicle','flexibility'].includes(parameter)?'':'kWh';
 const [name,setName]=useState(channel?.name||measurementLabel(parameter,profile?.asset_type)),[unit,setUnit]=useState(channel?.unit||defaultUnit(parameter));
 const [dataType,setDataType]=useState(channel?.data_type||valueType(parameter)),[enabled,setEnabled]=useState(channel?.collection?.source_binding && !initialMeasurement ? channel.enabled : true);
 const [missingSource,setMissingSource]=useState(false);
 const binding=contract.source_binding,chosenProvider=connections.find(c=>c.id===binding?.connection_id)?.provider;
 const shellySource = chosenProvider === 'cleanwatts_2';
 const chargingSource=chosenProvider==='icharging';
 const connector=chargingSource&&['ev_charger','charger'].includes(profile?.asset_type||'');
 const numericGen1=legacyGen1||/^Shelly-shellyem3?-/i.test(binding?.fetch_key||'');
 const unsupportedShelly=shellySource&&(numericGen1||profile?.asset_type!=='grid_meter');
 const formats=(['em','em1'] as const).filter(format=>shellyField(format,contract.parameter_type_id));
 const shellyFormat=formats.find(format=>binding?.topic===shellyTopics[format]&&
   binding?.match_key===shellyField(format,contract.parameter_type_id))||'';
 const forecast = !!forecasts[contract.parameter_type_id];
 const nativePrice=chosenProvider==='omie';
 const setBinding=(key:string,value:unknown)=>setContract({...contract,source_binding:{connection_id:binding?.connection_id||'',mapping_required:true,...binding,[key]:value}});
 return <form id={formId} onSubmit={e=>{
   e.preventDefault();
   if(busy)return;
   if(contract.role==='input'&&!binding?.connection_id){setMissingSource(true);return;}
   const collection=unsupportedShelly&&binding
    ? {...contract,source_binding:{connection_id:binding.connection_id,fetch_key:binding.fetch_key,topic:binding.topic?.startsWith('/emeter/') || !numericGen1 ? binding.topic : undefined,mapping_required:true}}
    : shellySource&&binding&&!binding.shelly_accumulation
      ? {...contract,source_binding:{...binding,shelly_accumulation:'lifetime'}} : contract;
   const cleanwattsTag=chosenProvider==='cleanwatts'&&collection.role==='input'&&collection.parameter_type_id!=='electric_vehicle'
    ? collection.source_binding?.fetch_key : undefined;
   const channelName=connector&&!channel&&name===measurementLabel(contract.parameter_type_id,profile?.asset_type)
     ? binding?.match_key+'_'+contract.parameter_type_id : name;
   onSave({name:channelName,unit,data_type:dataType,enabled:enabled&&!unsupportedShelly,collection,capability_type:contract.role==='actuator'?'actuator':'sensor',
    ...(cleanwattsTag?{source:'cleanwatts',tag:cleanwattsTag}:{}),
    ...(chargingSource?{source:'icharging',external_device_id:binding?.match_key,sampling_interval_seconds:frequency}:{}),
    ...(!channel?{source_kind:contract.role.includes('output')?'derived':'physical'}:{}),
   });}} className="percepta-channel-editor">
  <h4>{channel?.enabled?'Edit measurement':'Add measurement'}</h4><fieldset className="percepta-wizard-content" disabled={busy}><div className="percepta-fields">
  <label>Measurement<select autoFocus={!!equipmentOptions} value={suggestedOptions&&initialMeasurement?initialMeasurement:contract.parameter_type_id} onChange={e=>{
    const kind=e.target.value;
    if(suggestedOptions){onSelectEquipmentMeasurement(kind);return;}
    setContract(make(kind));
    setName(measurementLabel(kind,profile?.asset_type));
    setUnit(defaultUnit(kind));
    setDataType(valueType(kind));
  }}>{(suggestedOptions||[...new Set([...choices,contract.parameter_type_id])]).map(kind=><option key={kind} value={kind}>{measurementLabel(kind,profile?.asset_type)}</option>)}</select></label>
  <label>Name<input required value={name} onChange={e=>setName(e.target.value)}/></label>
  </div>
  {missingSource&&contract.role==='input'&&!binding?.connection_id&&<p role="alert">Connect a source before saving this measurement.</p>}
  {contract.role==='input'&&(forecast?<label>Forecast source<select required value={binding?.connection_id||''} onChange={event=>setBinding('connection_id',event.target.value)}><option value="">Choose a forecast source</option>{forecastSources.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><small>Includes the forecast horizon in 15-minute intervals.</small></label>:owner.scope!=='assets'?<label>Price source<select required value={binding?.connection_id||''} onChange={event=>{
    const id = event.target.value;
    const next = priceBinding(id);
    if (binding && nativePrice === next.mapping_required) {
      setBinding('connection_id', id);
      return;
    }
    setContract({...contract, source_binding: next, temporal_behavior: priceTiming(next.mapping_required)});
    setUnit(next.mapping_required ? 'EUR/kWh' : 'EUR/MWh');
  }}><option value="">Choose a price source</option>{priceSources.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>:<label>Measurement adapter<select required value={adapter} onChange={event=>{
    const next=connections.find(c=>c.id===event.target.value);
    setAdapter(next?.id||'');
    if(next?.provider==='icharging'||chargingSource){
      const available=equipmentMeasurements(profile?.asset_type,next?.provider);
      const kind=available.includes(contract.parameter_type_id)?contract.parameter_type_id:available[0];
      setContract(make(kind,next));
      setUnit(defaultUnit(kind,next?.provider));
      setName(measurementLabel(kind,profile?.asset_type));
      setDataType(valueType(kind));
    }else{
      const defaults=make(contract.parameter_type_id,next);
      setContract({...contract,source_binding:defaults.source_binding,temporal_behavior:defaults.temporal_behavior});
    }
  }}><option value="" disabled>Choose an adapter</option>{connections.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>)}
  {owner.scope==='assets'&&['softcps','cleanwatts_2'].includes(chosenProvider||'')&&<label>{shellySource?'Shelly exchange':'Source device identifier'}<input required value={binding?.fetch_key||''} onChange={e=>setBinding('fetch_key',e.target.value)}/></label>}
  {chargingSource&&!chargingField(contract.parameter_type_id)&&<label>{connector?'Connector identifier':'Meter identifier'}
    <input required pattern={connector?'[A-Za-z0-9_\\x2d]+_[0-9]+':'[A-Za-z0-9_\\x2d]+'}
      value={binding?.match_key||''} onChange={event=>setBinding('match_key',event.target.value)}/>
    {connector&&<small>Enter the serial number and plug, for example AC000001_1. The session supplies the connected vehicle.</small>}
  </label>}
  {chargingSource&&chargingField(contract.parameter_type_id)&&<p>Observation field · {chargingField(contract.parameter_type_id)}</p>}
  {chosenProvider==='softcps'&&<label>Observation field<input required value={binding?.match_key||''} onChange={e=>setBinding('match_key',e.target.value)}/></label>}
  {nativePrice&&<label>Market<select value={binding?.match_key||'pt_spot_price'} onChange={event=>setBinding('match_key',event.target.value)}><option value="pt_spot_price">Portugal</option><option value="es_spot_price">Spain</option></select><small>Day-ahead prices are supplied in 15-minute blocks.</small></label>}
  {contract.role==='input'&&chosenProvider==='cleanwatts'&&contract.parameter_type_id!=='electric_vehicle'&&<label>Measurement reference<input required value={binding?.fetch_key||''} onChange={e=>setBinding('fetch_key',e.target.value)}/><small>The tag supplied by Cleanwatts for this measurement.</small></label>}
  {contract.role==='input'&&chosenProvider==='pulsecharge'&&<label>Source user identifier<input required value={binding?.match_key||''} onChange={e=>setBinding('match_key',e.target.value)}/></label>}
  {chosenProvider==='cleanwatts'&&contract.parameter_type_id==='session_status'&&<p className="percepta-helper">Percepta uses the session reading to report the connected vehicle.</p>}
  {!chargingSource&&contract.parameter_type_id==='electric_vehicle'&&<label>Linked vehicle<select value={contract.vehicle_id||''} onChange={e=>setContract({...contract,vehicle_id:e.target.value||null})}><option value="">No fixed vehicle</option>{vehicles.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}
  {contract.role.includes('output')&&<p className="percepta-helper">Calculated by Percepta{owner.scope==='recs'?' for the whole community':''}. No source connection is needed.</p>}
  {owner.scope==='sites'&&contract.parameter_type_id==='non_shiftable_load'&&<p role="note" className="percepta-helper">This Percepta calculation currently omits solar generation. Its output needs validation before use.</p>}
  {unsupportedShelly&&<p role="status">Pending native Percepta support for this Shelly message format or equipment type.</p>}
  {shellySource&&!unsupportedShelly&&<fieldset className="percepta-source-fields">
    <legend>Shelly readings</legend>
    {formats.length>0&&<label>Shelly message format
      <select value={shellyFormat} onChange={event=>{
        const format=formats.find(candidate=>candidate===event.target.value);
        if(format&&binding)setContract({...contract,source_binding:{
          ...binding, topic:shellyTopics[format], match_key:shellyField(format,contract.parameter_type_id),
          source_measurement_unit:binding.source_measurement_unit||'Wh',
        }});
      }}>
        <option value="" disabled>Choose a format or fill in the fields below</option>
        {formats.map(format=><option key={format} value={format}>{format==='em'?'Three-phase · EM':'Single-phase · EM1'}</option>)}
      </select>
    </label>}
    <div className="percepta-fields">
      <label>Payload field<input required value={binding?.match_key||''} onChange={event=>setBinding('match_key',event.target.value)}/></label>
      <label>Topic suffix<input required value={binding?.topic||''} placeholder="/status/emdata:0" onChange={event=>setBinding('topic',event.target.value)}/></label>
      <label>Unit reported by the device
        <select required value={binding?.source_measurement_unit||''} onChange={event=>setBinding('source_measurement_unit',event.target.value||null)}>
          <option value="">Select a unit</option><option>Wh</option><option>kWh</option>
        </select>
      </label>
      <label>Counter reports
        <select value={binding?.shelly_accumulation||'lifetime'} onChange={event=>setBinding('shelly_accumulation',event.target.value)}>
          <option value="lifetime">Running total since installation</option><option value="interval">Energy in each reporting interval</option>
        </select>
      </label>
    </div>
    {binding?.shelly_accumulation!=='interval'&&<p className="percepta-helper">Percepta needs two readings to calculate the energy used between them.</p>}
  </fieldset>}
  <details><summary>Advanced measurement settings</summary><div className="percepta-fields"><label>Percepta output unit<input readOnly={chargingSource} value={unit} onChange={e=>setUnit(e.target.value)}/></label><label>Value type<select value={dataType} onChange={e=>setDataType(e.target.value)}>{['float','integer','boolean','string','object'].map(v=><option key={v}>{v}</option>)}</select></label><label>Percepta measurement ID<input value={contract.parameter_key||''} onChange={e=>setContract({...contract,parameter_key:e.target.value||null})}/><small>Used in Percepta messages. Leave blank for an automatic ID.</small></label><label>Privacy<select value={contract.privacy} onChange={e=>setContract({...contract,privacy:e.target.value})}>{['private','community','public'].map(v=><option key={v}>{v}</option>)}</select></label></div>
  {contract.role==='input'&&!nativePrice&&!forecast&&!shellySource&&!chargingSource&&!['cleanwatts','pulsecharge','softcps'].includes(chosenProvider||'')&&<div className="percepta-fields"><label>Field or match key<input value={binding?.match_key||''} onChange={e=>setBinding('match_key',e.target.value||null)}/></label><label>Topic<input value={binding?.topic||''} onChange={e=>setBinding('topic',e.target.value||null)}/></label></div>}
  {contract.role === 'input' && ['cleanwatts','pulsecharge','softcps'].includes(chosenProvider||'') && !['electric_vehicle','flexibility'].includes(contract.parameter_type_id) && (
    <label>
      Unit reported by the device
      <select
        value={binding?.source_measurement_unit ?? ''}
        onChange={event => setBinding('source_measurement_unit', event.target.value || null)}
      >
        <option value="">Select a unit</option>
        {['Wh','kWh','W','kW','%','ratio','Status'].map(value=><option key={value}>{value}</option>)}
      </select>
      <small>Required for the current Percepta format. The measurement unit above is the unit used after conversion.</small>
    </label>
  )}
  {contract.temporal_behavior&&!nativePrice&&!forecast&&<div className="percepta-fields"><label>Period<input type="number" required min="1" value={contract.temporal_behavior.periodicity.value} onChange={e=>setContract({...contract,temporal_behavior:{...contract.temporal_behavior!,periodicity:{...contract.temporal_behavior!.periodicity,value:Number(e.target.value)}}})}/></label><label>Time unit<select value={contract.temporal_behavior.periodicity.unit} onChange={e=>setContract({...contract,temporal_behavior:{...contract.temporal_behavior!,periodicity:{...contract.temporal_behavior!.periodicity,unit:e.target.value}}})}>{['seconds','min','hours'].map(v=><option key={v}>{v}</option>)}</select></label><label>Aggregation<select value={contract.temporal_behavior.aggregation_operation} onChange={e=>setContract({...contract,temporal_behavior:{...contract.temporal_behavior!,aggregation_operation:e.target.value}})}>{['sum','mean','last','min','max'].map(v=><option key={v}>{v}</option>)}</select></label><label>Fill missing periods<select value={contract.temporal_behavior.fill_operation} onChange={e=>setContract({...contract,temporal_behavior:{...contract.temporal_behavior!,fill_operation:e.target.value}})}>{['none','linear','ffill','zero'].map(v=><option key={v}>{v}</option>)}</select></label></div>}
  {contract.temporal_behavior&&!nativePrice&&!forecast&&<label className="percepta-check"><input type="checkbox" checked={contract.temporal_behavior.cumulative} onChange={e=>setContract({...contract,temporal_behavior:{...contract.temporal_behavior!,cumulative:e.target.checked}})}/>Sum readings over the collection period</label>}
  {contract.role==='input'&&!nativePrice&&!forecast&&<label className="percepta-check"><input type="checkbox" checked={binding?.mapping_required??true} onChange={e=>setBinding('mapping_required',e.target.checked)}/>External mapping required</label>}
  <label className="percepta-check"><input type="checkbox" checked={contract.necessary} onChange={e=>setContract({...contract,necessary:e.target.checked})}/>Required measurement</label></details>
  <label className="percepta-check"><input type="checkbox" checked={enabled&&!unsupportedShelly} disabled={unsupportedShelly} onChange={e=>setEnabled(e.target.checked)}/>Collect this measurement</label>
  </fieldset>
 </form>;
}
