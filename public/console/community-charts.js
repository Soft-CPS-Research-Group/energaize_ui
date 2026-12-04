'use strict';
const CommunityCharts={panels:new Map(),priceChannels:new Map()};
function communityChannels(){return scoped().flatMap(s=>s.assets.flatMap(a=>a.channels.filter(c=>c.capability_type==='sensor').map(c=>({...c,siteName:s.name}))));}
function cChart(title,channels,key,note=''){CommunityCharts.panels.set(key,{title,channels});return `<section class="surface chart-section" data-community-chart="${esc(key)}">${note?`<p class="subtitle">${esc(note)}</p>`:''}<div data-c-chart></div></section>`;}
function channelForChart(c){return {id:c.backendId,title:c.label||c.name,assetId:c.assetId,assetName:c.siteName?c.siteName+' · '+c.assetName:c.assetName,name:c.name,unit:c.canonical_unit||c.unit,expectedSeconds:c.sampling_interval_seconds,endpoint:c.mongo_binding||c.simulation_binding?'/capabilities/'+c.backendId+'/series':undefined,latestEndpoint:c.mongo_binding||c.simulation_binding?'/capabilities/'+c.backendId+'/latest':undefined,sourceKind:c.source_kind,simulated:!!c.simulation_binding,note:c.simulation_binding?'Simulated signal.':c.mongo_binding?.note};}
function totalChannels(){return (comm().sourcePayload.measurement_groups||[]).map(g=>({id:'total:'+g.key,title:g.name,unit:'kW',expectedSeconds:Math.max(...g.capability_ids.map(id=>communityChannels().find(c=>c.backendId===id)?.sampling_interval_seconds||15)),name:g.key,sourceKind:'derived',simulated:g.capability_ids.some(id=>communityChannels().some(c=>c.backendId===id&&!!c.simulation_binding)),incremental:false,endpoint:'/totals/series?capability_ids='+g.capability_ids.join(','),latestEndpoint:'/totals/latest?capability_ids='+g.capability_ids.join(','),note:'Sum of configured power channels. Missing contributors leave gaps; overlapping meters must not be selected together.'}));}
function priceChannels(){
 const community=comm(), versions=community.sourcePayload.community_contracts||[];
 const capabilities=connection.raw.profiles.flatMap(profile=>profile.capabilities);
 return versions.flatMap(version=>version.components.map(component=>{
  const id=version.id+':'+component.code, source=PriceRules.chain(version,component.code).source;
  const capability=capabilities.find(c=>c.capability_id===community.sourcePayload.price_sources?.[source]);
  const endpoint='/contract-prices/'+encodeURIComponent(id);
  CommunityCharts.priceChannels.set(id,{version,component,community});
  return {
   id,title:DomainForm.label(component.code)+(component.period!=='all'?' · '+DomainForm.label(component.period):'')+(versions.length>1?' · v'+version.version:''),
   unit:component.unit,expectedSeconds:capability?.sampling_interval_seconds||900,sourceKind:'derived',simulated:!!capability?.simulation_binding,
   contractSchedule:!source,incremental:false,curve:'stepAfter',endpoint:endpoint+'/series',latestEndpoint:source ? endpoint+'/latest' : undefined,
   note:'Contract tariff component. Time-of-use components are shown separately.',
  };
 }));
}
async function communityChartRequest(path,signal){
 if(!path.startsWith('/contract-prices/'))return tRequest(path,signal);
 const url=new URL(path,'http://console.local'),parts=url.pathname.split('/'),{version,component,community}=CommunityCharts.priceChannels.get(decodeURIComponent(parts[2])),rule=PriceRules.chain(version,component.code),timezone=community.sourcePayload.timezone||'Europe/Lisbon';
 const action=parts[3];let data;
 if(rule.source){const id=community.sourcePayload.price_sources?.[rule.source],cap=connection.raw.profiles.flatMap(p=>p.capabilities).find(c=>c.capability_id===id);if(!id)throw Error('Link the price source “'+rule.source+'” in Chart settings.');if(!cap?.enabled||(cap.canonical_unit||cap.unit)!=='EUR/kWh')throw Error('Price source must be an enabled channel normalized to EUR/kWh.');if(!cap.mongo_binding&&!cap.simulation_binding)throw Error('Price source has no linked readings.');
  // A clipped/indexed rule needs actual values, not a precomputed envelope.
  const query=new URLSearchParams(url.searchParams);query.delete('max_points');query.set('limit','1000');let points=[],cursor=null,pages=0;
  if(action==='latest'){data=await tRequest('/capabilities/'+id+'/latest',signal);return {points:[],point:data.point?{...data.point,value:PriceRules.valid(data.point.timestamp,version,timezone)?rule.evaluate(data.point.value):null}:null};}
  do{if(cursor)query.set('cursor',cursor);data=await tRequest('/capabilities/'+id+'/series?'+query,signal);points.push(...data.points);cursor=data.next_cursor;if(++pages>50&&cursor)throw Error('Too many price readings for this window; choose a shorter period.');}while(cursor);
  data={...data,points,next_cursor:null,truncated:false};
 }else{if(action==='latest'){const now=new Date().toISOString();return {points:[],point:PriceRules.valid(now,version,timezone)?{id:'fixed:now',timestamp:now,value:rule.evaluate(null)}:null};}
  const start=Date.parse(url.searchParams.get('from_ts')),end=Date.parse(url.searchParams.get('until_ts')),width=Math.max(60000,Math.ceil((end-start)/1000));data={points:[],next_cursor:null,truncated:false};for(let t=start;t<end;t+=width)data.points.push({id:'fixed:'+t,timestamp:new Date(t).toISOString(),value:0});if(end>start)data.points.push({id:'fixed:'+(end-1),timestamp:new Date(end-1).toISOString(),value:0});}
 const projected=PriceRules.project(data,version,component.code,timezone);return {...(action==='chart'?PriceRules.compact(projected,Date.parse(url.searchParams.get('from_ts')),Date.parse(url.searchParams.get('until_ts'))):projected),unit:component.unit};
}
function mountCommunityCharts(){if(!window.TelemetryCharts)return;document.querySelectorAll('[data-community-chart]').forEach(node=>{const key=node.dataset.communityChart,config=CommunityCharts.panels.get(key);window.TelemetryCharts.mount(node.querySelector('[data-c-chart]'),{...config,request:communityChartRequest},key);});}
async function chartSettings(){const c=comm(),defs=await operationSchemas('community'),all=communityChannels(),power=all.filter(c=>c.enabled&&(c.mongo_binding||c.simulation_binding)&&c.value_semantics==='instantaneous'&&['W','kW','MW'].includes(c.canonical_unit||c.unit)),prices=connection.raw.profiles.flatMap(p=>p.capabilities.map(c=>({...c,backendId:c.capability_id,label:c.description||c.name}))).filter(c=>(c.canonical_unit||c.unit)==='EUR/kWh'&&c.enabled);let editor;
 const schema={type:'object',properties:{measurement_groups:defs.RecUpdate.properties.measurement_groups,price_sources:defs.RecUpdate.properties.price_sources}};
 drawer('Chart settings',`<p class="subtitle">Choose one non-overlapping set of meters per power total. Do not combine a site meter with its downstream equipment. Unknown units and energy counters are excluded. Price source names must match the indexed contract rules.</p><div id="chart-settings"></div>`,save(),()=>saveRemote(async()=>{await checkPermission('rec',c.recId);const next=editor.read();for(const group of next.measurement_groups)if(group.capability_ids.some(id=>!power.some(c=>c.backendId===id)))throw Error('Select power channels from this community.');await B.request('community','/api/recs/'+c.recId,'PUT',next);}));
 editor=DomainForm.build(schema,{measurement_groups:c.sourcePayload.measurement_groups||[],price_sources:c.sourcePayload.price_sources||{}},defs,{choices:{'Capability ids 1':power.map(c=>[c.backendId,c.siteName+' · '+c.assetName+' · '+c.label]),value:prices.map(c=>[c.backendId,c.label])},arrayChoices:{capability_ids:power.map(c=>[c.backendId,c.siteName+' · '+c.assetName+' · '+c.label])}},'',true);document.getElementById('chart-settings').append(editor.node);
}
// DEMFLEX uses RH01’s verified OMIE archive for its market-reference view.
const demflexCommunity = '51ddd34d-99d0-5bf4-b4df-0e851292c167';
const demflexMarketSite = 'ab7a6c88-f6fb-50a9-8c87-332ba47f6d2a';
function communityMeasurementViews(inventoryPending = false, measurementsPending = false) {
 const community = comm();
 const selected = community?.recId || sessionStorage.getItem('console-community');
 const energyCoverage = selected === demflexCommunity;
 const totals = measurementsPending ? [] : totalChannels();
 const tabs=[['totals','Community'],['prices','Prices']];
 if(energyCoverage)tabs.push(['sensors','Sensors']);
 if(energyCoverage && totals.length)tabs.push(['power','Power totals']);
 const view=tabs.some(([key])=>key===state.communityChartView)?state.communityChartView:'totals';
 const nav=`<nav class="tabs" aria-label="Community measurements" data-community-measurements-scope="${esc(selected || '')}">${tabs.map(([key,label])=>`<button type="button" aria-pressed="${view===key}" class="${view===key?'active':''}" data-community-chart-view="${key}">${label}</button>`).join('')}</nav>`;
 if (measurementsPending) return nav + '<div class="rec-chart-pending" role="status"><span class="entry-vehicle" aria-hidden="true"></span>Loading measurements…</div>';
 const marketSite=energyCoverage?scoped().find(site=>site.id===demflexMarketSite):undefined;
 if(energyCoverage && (view==='totals'||view==='sensors')){
  const sites=scoped().map(site=>({id:site.id,name:site.name,zeroExport:site.sourcePayload?.external_references?.some(reference=>reference.system==='energaize-grid-export'&&reference.identifier==='assumed-zero')}));
  const slot = view === 'totals' ? 'data-community-energy' : 'data-community-sensors';
  return nav+`<div ${slot}="${esc(community.recId)}" ${inventoryPending ? '' : 'data-community-coverage-sites="'+esc(JSON.stringify(sites))+'"'}></div>`;
 }
 if(view==='prices' && marketSite){
  const source=perceptaHouseArchive(marketSite,marketSite.assets);
  const archive=source?esc(JSON.stringify({database:source.database,collection:source.collection})):'';
  return nav+`<div data-community-market-site="${esc(marketSite.id)}" data-community-market-name="${esc(marketSite.name)}" data-community-market-archive="${archive}"></div>`;
 }
 const pricing=view==='prices';
 const items=pricing?priceChannels():totals;
 if(items.length)return nav+cChart(tabs.find(([key])=>key===view)[1],items,'community:'+community.recId+':'+view);
 return nav+`<section class="measurement-empty"><h2>${pricing?'No community contract yet':'Choose the channels for your totals'}</h2><p>${pricing?'Add contract terms and link each indexed price source to a Telemetry channel.':'Select the power channels to include in community totals.'}</p><button class="btn" data-action="${pricing?'contracts':'chart-settings'}">${pricing?'Edit contracts':'Chart settings'}</button></section>`;
}
const chartsOverview=overview;
overview=function(){const channels=communityChannels(),list=scoped(),old=chartsOverview().replace('Workbook inventory · data service not connected','Community inventory and connected measurements').replace(/<div class="overview-metrics">[\s\S]*?<\/div><\/div>/,`<div class="overview-metrics"><div><span>Sites</span><strong>${list.length}</strong><small>Registered sites</small></div><div><span>Equipment</span><strong>${list.reduce((n,s)=>n+s.assets.length,0)+ownedCommunityVehicles().length}</strong><small>Installed assets and owned vehicles</small></div><div><span>Linked channels</span><strong>${channels.filter(c=>c.mongo_binding||c.simulation_binding).length}</strong><small>Historical or live sources</small></div><div><span>Power totals</span><strong>${comm().sourcePayload.measurement_groups?.length||0}</strong><small>Explicit channel selections</small></div></div>`).replace('Inventory configuration · measurements not connected','Configuration review · measurement freshness is shown in each chart');return old.replace(/<section class="measurement-empty community-waiting">[\s\S]*?<\/section>/,`<div class="sectionhead"><h2>Community energy</h2>${button('Chart settings','chart-settings','settings')}</div>${communityMeasurementViews()}`);};
const chartsInsights=insights;
insights=function(){return title('Insights','Community measurements and contract component curves.',button('Chart settings','chart-settings','settings'))+communityMeasurementViews()+`<p class="footnote">KPI and benchmark calculations are a separate next step. Graphs only use connected Telemetry sources and saved contract rules.</p>`;};
const chartsAction=action;action=function(key){if(key==='chart-settings'){chartSettings().catch(e=>toast(e.message));return;}chartsAction(key);};
const chartsRender=render;render=function(){chartsRender();if(!connection.loading&&!connection.error&&state.loggedIn)mountCommunityCharts();};
window.addEventListener('telemetry-charts-ready',mountCommunityCharts);
document.addEventListener('click',e=>{const b=e.target.closest('[data-community-chart-view]');if(b){state.communityChartView=b.dataset.communityChartView;render();}});
function ownedCommunityVehicles(){return demoVehicles.filter(a=>people.some(u=>u.rec_memberships.some(m=>m.rec_id===comm().recId&&m.membership_status==='active')&&u.asset_ownerships.some(o=>o.energy_asset_id===a.id)));}
function completeVehicle(a){const p=connection.raw.profiles.find(p=>p.asset_id===a.id);return {...a,backendId:a.id,kindKey:'ev',assetType:'ev',kind:'ev',icon:'car',profileId:p?.profile_id,specification:a.sourcePayload,channels:(p?.capabilities||[]).map(c=>({...c,backendId:c.capability_id,assetId:a.id,assetName:a.name,label:c.description||c.name,observation:null}))};}
function vehicleChannels(){return ownedCommunityVehicles().flatMap(a=>completeVehicle(a).channels.filter(c=>c.capability_type==='sensor'));}
const currentSiteAssets=currentAssets;
currentAssets=function(){const ev=demoVehicles.find(a=>a.id===state.equipment);return [...currentSiteAssets(),...(ev?[completeVehicle(ev)]:[])];};
function vehicleView(id){const a=completeVehicle(demoVehicles.find(a=>a.id===id));state.equipment=id;return title(a.name,'Vehicle measurements and technical characteristics.',`<div class="actions"><button class="btn" data-vehicle-back>All vehicles</button>${button('Equipment settings','edit-equipment','gear')}</div>`)+`<div class="sectionhead"><div><h2>Battery & charging</h2><p class="subtitle">${a.capacity??'—'} kWh · A registered vehicle is not necessarily connected to a charger.</p></div></div>`+tPanel(a.channels.filter(c=>c.capability_type==='sensor'),'vehicle:'+id)+`<section class="surface"><div class="sectionhead"><h2>Channels</h2><button class="btn" data-new-channel>Add channel</button></div>${channelTable(a)}</section>`;}
vehicles=function(){if(state.vehicleDetail&&demoVehicles.some(a=>a.id===state.vehicleDetail))return vehicleView(state.vehicleDetail);return title('Electric vehicles','Vehicles belonging to members of this community.',button('Add vehicle','add-vehicle','plus'))+`<div class="tablewrap"><table><thead><tr><th>Vehicle</th><th>Battery capacity</th><th>Owners</th><th></th></tr></thead><tbody>${ownedCommunityVehicles().map(a=>`<tr><td><button class="namebtn" data-open-vehicle="${a.id}">${esc(a.name)}</button></td><td>${a.capacity??'—'} kWh</td><td>${people.filter(u=>u.asset_ownerships.some(o=>o.energy_asset_id===a.id)).map(u=>esc(u.name)).join(', ')}</td><td><span class="muted">Observed data</span></td></tr>`).join('')||'<tr><td colspan="4">No vehicles assigned to community members. Assign ownership in Administration.</td></tr>'}</tbody></table></div>`;};
myVehicles=function(){return personalTitle('My vehicles','Your vehicles and observed charging data.')+`<div class="tablewrap"><table><thead><tr><th>Vehicle</th><th>Battery capacity</th><th></th></tr></thead><tbody>${availableAssets().filter(a=>a.asset_type==='ev').map(a=>`<tr><td><button class="namebtn" data-personal-asset="${a.id}">${esc(a.name)}</button></td><td>${a.capacity??'—'} kWh</td><td><span class="muted">Observed data</span></td></tr>`).join('')||'<tr><td colspan="3">No vehicle assigned.</td></tr>'}</tbody></table></div>`;};
const personalSiteEquipment=personalEquipmentView;
personalEquipmentView=function(){if(availableAssets().some(a=>a.id===state.personalAsset&&a.asset_type==='ev'))return vehicleView(state.personalAsset);return personalSiteEquipment();};
const vehicleAction=action;action=function(key){if(key==='add-vehicle'){createEquipment('ev');return;}vehicleAction(key);};
document.addEventListener('click',e=>{const b=e.target.closest('[data-open-vehicle],[data-vehicle-back]');if(!b)return;if(b.hasAttribute('data-vehicle-back')){state.vehicleDetail=null;state.personalAsset=null;state.personalPage='vehicles';state.equipment=null;}else{state.vehicleDetail=b.dataset.openVehicle;state.equipment=null;}render();});
document.addEventListener('click',e=>{if(e.target.closest('[data-community],[data-page],[data-personal-page],[data-inventory-tab],[data-site]')){state.vehicleDetail=null;if(!state.site)state.equipment=null;}},true);
