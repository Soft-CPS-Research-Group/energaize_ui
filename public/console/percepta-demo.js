/* Demo adapter: domain inventory supplies source bindings; Telemetry supplies all readings.
   Visual thesis: retain the ceramic workspace and make live/history the primary working surface.
   Content: community exchange, site curves, prices; equipment detail with observed charging activity.
   Interaction: existing time controls and pills, site selection, sliding 15-second live window. */
'use strict';
function perceptaSource(site) {
 const ref=site?.sourcePayload?.external_references?.find(r=>r.system==='percepta-mongo');
 if(!ref)return null;const parts=ref.identifier.split('/');
 return parts.length===2?{database:parts[0],collection:parts[1]}:null;
}
function perceptaChartChannels(channels,assetType){
 const linked=channels.filter(c=>c.enabled&&(c.mongo_binding||c.simulation_binding));
 const meters=linked.filter(c=>/^energy_(in|out)_total$/.test(c.collection?.parameter_type_id||'')||/^observations\.grid_meters\.[^.]+\.energy_(in|out)_total$/.test(c.mongo_binding?.field||''));
 const defaults=new Set((meters.length?meters:linked.filter(c=>(c.collection?.parameter_type_id||c.name)==='state_of_charge')).map(c=>c.backendId));
 return linked.map(c=>{
  const result={...channelForChart(c),defaultVisible:defaults.has(c.backendId)};
  result.unit=c.mongo_binding?.value_unit||result.unit;
  if(c.mongo_binding?.field?.startsWith('payload.entities.')){
   const kind=c.collection?.parameter_type_id||c.quantity||c.name;
   const names={energy_in_total:'Grid import',energy_out_total:'Grid export',state_of_charge:'State of charge',...(assetType==='battery'?{energy_in:'Charge energy',energy_out:'Discharge energy'}:{}),...(assetType==='pv_system'?{energy:'Solar production'}:{})};
   result.title=names[kind]||result.title;
   if(kind==='state_of_charge'&&result.unit==='ratio'){result.unit='%';result.displayScale=100;}
  }
  if(c.mongo_binding?.database==='living_lab'&&c.mongo_binding.field.startsWith('observations.grid_meters.')&&c.unit==='kWh'){
   result.unit='kW';result.displayScale=240;result.title=result.title.replace(' energy','').replace(/^Energy in l(\d)$/,'Import · phase $1').replace(/^Energy out l(\d)$/,'Export · phase $1');
   result.note='Estimated mean power: interval energy × 240. Percepta proportionally trims upstream one-minute energy to a 15-second output window.';
  }
  return result;
 });
}
const chartEquipmentKinds={
 pv_system:'solar',pv_panel:'solar',solar_pv:'solar',solar_panel:'solar',ev_charger:'charger',
 ev:'vehicle',electric_vehicle:'vehicle',heat_pump:'thermal',heater:'thermal',thermal_storage:'thermal',
 micro_wind_turbine:'wind',grid_meter:'meter'
};
function equipmentChartChannels(channels,assetType){
 const rows=perceptaChartChannels(channels,assetType);
 const kind=chartEquipmentKinds[assetType];
 const catalogue=new Map(channels.map(c=>[c.backendId,c]));
 const names=row=>{const c=catalogue.get(row.id);return [c.collection?.parameter_type_id,c.quantity,c.name];};
 const find=(keys,check)=>keys.map(key=>rows.find(row=>names(row).includes(key)&&check(row,catalogue.get(row.id)))).find(Boolean);
 const power=keys=>find(keys,row=>['W','kW'].includes(row.unit));
 const set=(row,title,pairedAxis)=>{
  if(!row)return;
  if(row.unit==='W'){row.unit='kW';row.displayScale=.001;}
  if(row.unit==='ratio'){row.unit='%';row.displayScale=100;}
  Object.assign(row,{title,pairedAxis,defaultVisible:true});
 };
 if(kind==='solar'){
  set(power(['active_power_output','generation_power','solar_power','active_power','power']),'Solar power','primary');
  set(find(['energy','solar_generation','generation_energy','energy_generation'],(row,c)=>row.unit==='kWh'&&c.value_semantics==='interval'),'Solar energy per interval','secondary');
 }else if(kind==='charger'){
  set(power(['power','charging_power','active_power']),'Charging power','primary');
 }else if(kind==='vehicle'){
  set(find(['state_of_charge','soc'],row=>['%','ratio'].includes(row.unit)),'State of charge');
 }else if(kind==='thermal'){
  set(find(['indoors_temperature','current_temperature','temperature','storage_temperature'],row=>row.unit==='°C'),'Measured temperature','primary');
  set(power(['active_power','power_consumption','power']),'Electrical power','secondary');
 }else if(kind==='wind'){
  set(power(['active_power_output','generation_power','power']),'Wind power','primary');
  set(find(['wind_speed'],row=>row.unit==='m/s'),'Wind speed','secondary');
 }else if(kind==='meter'){
  set(find(['energy_in_total','grid_import_energy','energy_import'],row=>['kWh','kW'].includes(row.unit)),'Grid import');
  set(find(['energy_out_total','grid_export_energy','energy_export'],row=>['kWh','kW'].includes(row.unit)),'Grid export');
 }
 return rows;
}
function perceptaBatteryChart(asset,site,channels){
 if(asset?.assetType!=='battery'||!asset.backendId||!site?.id)return null;
 const roles={state_of_charge:'soc',energy_in:'charge',energy_out:'discharge'};
 const inputs=channels.filter(channel=>channel.enabled&&
   Object.hasOwn(roles,channel.collection?.parameter_type_id||channel.quantity)&&
   /^payload\.entities\.[^.]+\.parameters\.[^.]+\.final_values\./.test(channel.mongo_binding?.field||'')&&
   (!channel.mongo_binding.percepta_site_id||channel.mongo_binding.percepta_site_id===site.id));
 const at=channel=>roles[channel.collection?.parameter_type_id||channel.quantity];
 const unique=inputs.filter(channel=>inputs.filter(other=>at(other)===at(channel)).length===1);
 const soc=unique.find(channel=>at(channel)==='soc');
 const flows=unique.filter(channel=>at(channel)!=='soc'&&channel.mongo_binding.value_unit==='kWh');
 if(!soc||!flows.length||!unique.every(({mongo_binding:b})=>b.database===soc.mongo_binding.database&&b.collection===soc.mongo_binding.collection))return null;
 return {endpoint:'/assets/'+encodeURIComponent(asset.backendId)+'/battery-window',
   roles:new Map([soc,...flows].map(channel=>[channel.backendId,at(channel)]))};
}
function perceptaPath(source){return '/percepta/'+encodeURIComponent(source.database)+'/'+encodeURIComponent(source.collection);}
function matisseDemoSites(){const sites=scoped();return sites.filter(s=>perceptaSource(s));}
function matisseDemo(){const keys=matisseDemoSites().map(s=>perceptaSource(s).collection).sort();return keys.join('|')===['building_i-charging_headquarters_3Phase','building_R-H-01','building_R-H-02','building_R-H-03','building_R-H-04'].sort().join('|');}
function perceptaCommunityChannels(){
 return [['import','Grid import'],['export','Grid export']].map(([direction,title])=>({id:'matisse-power:'+direction,title,unit:'kW',expectedSeconds:15,defaultVisible:true,sourceKind:'derived',incremental:false,endpoint:'/percepta/matisse/power/'+direction+'/series',latestEndpoint:'/percepta/matisse/power/'+direction+'/latest',note:'Estimated mean power from the RH meters’ harmonized 15-second energy intervals. HQ is excluded until its meter unit is verified.'}));
}
const perceptaPreviousCommunityViews=communityMeasurementViews;
communityMeasurementViews=function(inventoryPending, measurementsPending){
 if(measurementsPending || !matisseDemo())return perceptaPreviousCommunityViews(inventoryPending, measurementsPending);
 const view=state.communityChartView==='prices'?'prices':'totals';
 const tabs=[['totals','Community'],['prices','Prices']];let items=[],note='';
 if(view==='totals'){
  items=perceptaCommunityChannels();note='Grid exchange · RH01–RH04 · HQ meter awaiting verification';
 }else{
  const hq=matisseDemoSites().find(s=>perceptaSource(s).collection==='building_i-charging_headquarters_3Phase'),base=perceptaPath(perceptaSource(hq))+'/prices';
  items=[{id:'percepta-price',title:'OMIE',unit:'EUR/kWh',expectedSeconds:15,endpoint:base+'/series',latestEndpoint:base+'/latest',forecastEndpoint:base+'/forecast',curve:'stepAfter',sourceKind:'derived'}];
 }
 return `<nav class="tabs" aria-label="Community measurements">${tabs.map(([key,label])=>`<button class="${view===key?'active':''}" data-community-chart-view="${key}">${label}</button>`).join('')}</nav>`+cChart('Community measurements',items,'percepta:'+comm().recId+':'+view,note);
};
function perceptaHouseArchive(site, assets) {
 const archived=assets.flatMap(a=>a.channels||[]).filter(c=>c.enabled && c.mongo_binding?.field?.startsWith('payload.entities.') && (!c.mongo_binding.percepta_site_id||c.mongo_binding.percepta_site_id===site.id));
 const first=archived[0]?.mongo_binding;
 if(!first || !archived.every(c=>c.mongo_binding.database===first.database && c.mongo_binding.collection===first.collection))return null;
 const meters=siteGridChannels({...site,assets}).filter(c=>c.enabled && c.mongo_binding);
 const meter=type=>{const matches=meters.filter(c=>(c.collection?.parameter_type_id||c.quantity)===type);return matches.length===1?matches[0].backendId:undefined;};
 const exportMeter=meter('energy_out_total');
 const zeroExport=!exportMeter && !meters.some(c=>(c.collection?.parameter_type_id||c.quantity)==='energy_out_total')
  && site.sourcePayload?.external_references?.some(r=>r.system==='energaize-grid-export' && r.identifier==='assumed-zero');
 return {site:site.id,database:first.database,collection:first.collection,meter:meter('energy_in_total'),exportMeter,zeroExport};
}
const defaultHouseMeasurements=ceramicHouseMeasurements;
ceramicHouseMeasurements=function(site, assets){
 const archive=perceptaHouseArchive(site,assets);
 if(archive)return `<div data-house-energy="${esc(JSON.stringify(archive))}"></div>`;
 if(!perceptaSource(site))return defaultHouseMeasurements(site,assets);
 const channels=siteGridChannels({...site,assets}).filter(c=>c.mongo_binding?.field?.startsWith('payload.')||(/^observations\.grid_meters\.[^.]+\.energy_(in|out)_total$/.test(c.mongo_binding?.field||'')&&c.unit==='kWh'));
 return channels.length?tPanel(channels,'site:'+site.id):'<div class="percepta-grid-unavailable"><h3>Site grid measurements unavailable</h3><p>Select equipment to see its own readings.</p></div>';
};
function perceptaChargerActivity(asset){
 if(!asset||asset.assetType!=='ev_charger')return undefined;
 const c=asset.channels.find(c=>{
  const field=c.mongo_binding?.field||'';
  return c.enabled&&(/^observations\.charging_sessions\.[^.]+\.power$/.test(field)||(
   /^(payload|model_inputs)\.entities\.[^.]+\.parameters\./.test(field)
   &&(c.collection?.parameter_type_id||c.quantity)==='power'));
 });
 if(!c)return undefined;
 if(asset.backendId)return '/assets/'+encodeURIComponent(asset.backendId)+'/charger-activity';
 const parts=c.mongo_binding.field.split('.');
 return perceptaPath(c.mongo_binding)+'/chargers/'+encodeURIComponent(parts[2])+'/activity';
}
// Attach activity to the same chart time controls used for charging power.
const perceptaLoad=tLoad;
tLoad=function(panel){
 if(!window.TelemetryCharts)return;
 const key=panel.dataset.telemetryPanel,channels=T.panels.get(key)||[];
 const assetKey=/^(?:asset|vehicle):(.+)$/.exec(key);
 const asset=assetKey?currentAssets().find(a=>a.id===assetKey[1]):null;
 const activityEndpoint=perceptaChargerActivity(asset);
 const site=key.startsWith('site:')?scoped().find(s=>s.id===key.slice(5)):chosen();
 const kind=chartEquipmentKinds[asset?.assetType];
 if(!kind&&!activityEndpoint&&!perceptaSource(site)&&!channels.some(c=>c.mongo_binding?.field?.startsWith('payload.entities.'))){perceptaLoad(panel);return;}
 const battery=perceptaBatteryChart(asset,site,channels);
 const series=equipmentChartChannels(channels,asset?.assetType).map(channel=>{
  const batteryRole=battery?.roles.get(channel.id);
  return batteryRole?{...channel,batteryRole,defaultVisible:true,unit:batteryRole==='soc'?'%':'kWh'}:channel;
 });
 window.TelemetryCharts.mount(panel.querySelector('[data-t-chart]'),{request:tRequest,title:asset?.name||site?.name||'Measurements',showChannelConfiguration:false,activityEndpoint,batteryWindow:battery?.endpoint,compactHeader:true,shaded:key.startsWith('site:')||kind==='solar',
  channels:series,onConfigureChannel:cid=>tConfigure(cid),onLinkChannel:cid=>tBind(panel,cid),onUnlinkChannel:cid=>tUnbind(panel,cid)},key);
};

// Describe the linked collection configuration without claiming a managed deployment.
const perceptaSiteDetail=siteDetailOriginal;
siteDetailOriginal=function(){
 const html=perceptaSiteDetail(),site=chosen(),source=perceptaSource(site);
 if(state.tab!=='percepta'||!source)return html;
 const assets=ceramicAssets(site),channels=assets.flatMap(a=>a.channels).filter(c=>c.enabled&&c.mongo_binding);
 const groups=ceramicGroups(assets);
 const steps=[['network','Connected sources','Equipment readings'],['cpu','Percepta','Processing & alignment'],['database','MongoDB','History & latest values'],['chart','Telemetry','Charts & applications']];
 const panel=`<section class="percepta-connected"><header><span class="percepta-connection-mark">${icon('network')}</span><div><span class="ceramic-kicker">DATA COLLECTION</span><h2>Percepta</h2><p>Configured source for ${esc(site.name)}</p></div><span class="percepta-configured"><i></i>Source linked</span></header><div class="percepta-flow">${steps.map(([symbol,name,caption])=>`<div>${icon(symbol)}<strong>${name}</strong><small>${caption}</small></div>`).join('')}</div><dl class="percepta-configuration"><div><dt>Update interval</dt><dd>15 seconds</dd></div><div><dt>Equipment</dt><dd>${assets.length}</dd></div><div><dt>Linked channels</dt><dd>${channels.length}</dd></div><div><dt>Measurement access</dt><dd>Telemetry API</dd></div></dl><div class="percepta-equipment-summary">${groups.map(g=>`<div>${ceramicArt(ceramicAssetIcon(g.items[0]))}<span><strong>${esc(ceramicGroupLabel(g.type))}</strong><small>${g.items.length} equipment · ${g.items.reduce((n,a)=>n+a.channels.filter(c=>c.enabled&&c.mongo_binding).length,0)} linked channels</small></span></div>`).join('')}</div><details><summary>Source details</summary><p>${esc(source.database)} / ${esc(source.collection)}</p><p>Existing collector connection. Runtime deployment management is configured separately.</p></details></section>`;
 return html.replace(/<div data-runtime-site="[^"]+"[^>]*><\/div>/,panel);
};
