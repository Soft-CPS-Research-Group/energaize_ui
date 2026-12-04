/* One inventory status vocabulary across overview, sites and equipment. */
'use strict';
const technicalChecklist={
 battery:['capacity_kwh','max_charge_kw','max_discharge_kw','min_state_of_charge','max_state_of_charge'],
 pv_system:['inverter_capacity_kw','dc_peak_power_kwp'],ev:['battery_capacity_kwh','max_charging_power_kw'],
 ev_charger:['max_charging_power','plugs'],heat_pump:['nominal_power_kw','coefficient_of_performance','supported_modes'],
 heater:['nominal_power_kw','efficiency'],water_pump:['nominal_power_kw','pump_efficiency'],
 micro_wind_turbine:['rated_power_kw','power_curve'],thermal_storage:['capacity_kwh','loss_per_hour'],
 non_shiftable_load:['consumption_unit','coverage'],appliance:['appliance_type'],generic_device:['device_category'],grid_meter:['meter_role']
};
const importedMeasurementTypes={
 grid_meter:{grid_import_energy:'energy_in_total',grid_export_energy:'energy_out_total'},
 battery:{charge_energy:'energy_in',discharge_energy:'energy_out',state_of_charge:'state_of_charge'}
};
const hasDefinition=v=>v!==null&&v!==undefined&&v!==''&&(!Array.isArray(v)||v.length>0);
function eventBasedCollection(c){
 return c.collection?.role==='input'&&!c.collection.temporal_behavior&&['session_status','electric_vehicle','flexibility'].includes(c.collection.parameter_type_id);
}
function channelConfiguration(c){
 const missing=[],local=!!c.simulation_binding,stored=!!c.mongo_binding;
 const binding=c.collection?.role==='input'?c.collection.source_binding:null;
 const collectionSource=!!binding?.connection_id;
 const collectionReference=collectionSource&&(binding.mapping_required===false||binding.fetch_key||binding.match_key);
 const eventBased=eventBasedCollection(c);
 const unitless=eventBased&&['electric_vehicle','flexibility'].includes(c.collection.parameter_type_id);
 if(!local&&!stored){
  if(!c.source&&!collectionSource)missing.push('Source');
  if(!(collectionReference||c.tag||(c.external_device_id&&c.source_field)))missing.push('Tag or device reference + field');
 }
 if(!unitless&&(!c.unit||c.unit==='unknown'))missing.push('Unit');
 if(!c.value_semantics||c.value_semantics==='unknown')missing.push('Value meaning');
 if(c.capability_type==='sensor'&&!c.sampling_interval_seconds&&!eventBased&&!c.collection?.temporal_behavior?.periodicity?.value)missing.push('Sampling interval');
 if(c.capability_type==='actuator'&&!c.sign_convention&&!Object.keys(c.enum_mapping||{}).length)missing.push('Command definition');
 const configured=!!(local||stored||c.source||c.tag||c.external_device_id||collectionSource);
 return {tone:!missing.length?'complete':configured?'partial':'empty',missing};
}
function unusedChannelTemplate(c){
 return c.configuration_status==='template'&&!c.enabled&&!c.tag&&!c.external_device_id&&!c.mongo_binding&&!c.simulation_binding&&!c.collection;
}
function missingEquipmentFields(asset){
 const fields=technicalChecklist[asset.assetType||asset.asset_type]||[];
 const data=asset.sourcePayload||asset.specification||{};
 return fields.filter(key=>!hasDefinition(data[key]));
}
// Empty communities and sites, or a missing equipment specification, decide
// the chooser badge regardless of the channel definitions still in flight.
function communityStatusKnownFromInventory(community){
 return !community.sites.length || community.sites.some(site=>
  !site.assets.length || site.assets.some(asset=>missingEquipmentFields(asset).length>0));
}
function equipmentConfiguration(a){
 const type=a.assetType||a.asset_type,data=a.sourcePayload||a.specification||{},fields=technicalChecklist[type]||[];
 const missing=missingEquipmentFields(a).map(k=>DomainForm.label(k));
 const channels=(a.channels||[]).filter(c=>!unusedChannelTemplate(c));
 const reviews=channels.map(channel=>({channel,review:channelConfiguration(channel)}));
 const collecting=new Set(reviews.filter(({channel,review})=>
  channel.enabled&&channel.capability_type==='sensor'&&channel.collection?.role==='input'&&!review.missing.length
 ).map(({channel})=>channel.collection.parameter_type_id));
 for(const {channel,review} of reviews){
  const role=channel.collection?.role;
  const measurement=channel.collection?.parameter_type_id??importedMeasurementTypes[type]?.[channel.name];
  if(!channel.enabled&&channel.capability_type==='sensor'&&(!role||role==='input')&&measurement&&collecting.has(measurement))continue;
  if(review.missing.length)missing.push((channel.label||channel.description||channel.name)+': '+review.missing.join(', '));
 }
 if(!channels.length)missing.push('Configure measurement or control channels');
 const populated=fields.some(k=>hasDefinition(data[k]))||(a.channels||[]).some(c=>channelConfiguration(c).tone!=='empty');
 return {tone:!missing.length?'complete':populated?'partial':'empty',missing};
}
function siteConfiguration(s){
 const assets=s.assets||[],reviews=assets.map(equipmentConfiguration),missing=[];
 if(!assets.length)missing.push('No equipment registered');
 for(let i=0;i<assets.length;i++)if(reviews[i].missing.length)missing.push(assets[i].name+': '+reviews[i].missing.slice(0,3).join('; ')+(reviews[i].missing.length>3?' · '+(reviews[i].missing.length-3)+' more items in Equipment':''));
 return {tone:!missing.length?'complete':reviews.some(r=>r.tone!=='empty')?'partial':'empty',missing};
}
function configurationDot(review,label='Configuration'){
 const text=review.tone==='complete'?'Configuration complete':review.tone==='empty'?'Not configured':'Information missing';
 const detail=text+(review.missing.length?'\n'+review.missing.join('\n'):'\nInventory and channel definitions are filled in. This does not confirm live data or control readiness.');
 return `<span class="configuration-dot is-${review.tone}" role="img" tabindex="0" aria-label="${esc(label+': '+detail)}" title="${esc(detail)}"><i aria-hidden="true"></i></span>`;
}
siteIssues=s=>siteConfiguration(s).missing.length;
siteRows=function(list){return list.map(s=>`<tr class="action-row" data-site="${esc(s.id)}" tabindex="0" aria-label="Open ${esc(s.name)}"><td><span class="namebtn"><span class="square">${icon(s.icon)}</span><span>${esc(s.name)}<small>${esc(s.type)} · ${s.assets.length} equipment</small></span></span></td><td>${reportingMarker(s.id, undefined, true)}</td><td>${configurationDot(siteConfiguration(s),s.name)}</td><td>${esc(s.algorithm)}</td></tr>`).join('');};
siteTable=function(list){return `<div class="tablewrap"><table><thead><tr><th>Site</th><th>Equipment reporting</th><th>Inventory</th><th>Control</th></tr></thead><tbody>${siteRows(list)||'<tr><td colspan="4" class="empty">No sites match your search.</td></tr>'}</tbody></table></div>`;};
filteredSites=function(){return siteTable(scoped().filter(s=>s.name.toLowerCase().includes(state.search.toLowerCase())&&(state.filter==='all'||state.filter==='warnings'&&siteConfiguration(s).tone!=='complete'||state.filter==='complete'&&siteConfiguration(s).tone==='complete')));};
healthSection=function(){
 const list=scoped(),counts={complete:0,partial:0,empty:0};for(const s of list)counts[siteConfiguration(s).tone]++;
 return `<section class="community-health"><header><div><h2>Community health</h2><p>Inventory and channel configuration</p></div><button class="btn text" data-page="sites">View inventory ${icon('arrow')}</button></header><div class="health-summary">${[['complete','Complete'],['partial','Missing information'],['empty','Not configured']].map(([tone,label])=>`<div><span class="health-count">${counts[tone]}</span><span><i class="health-dot is-${tone}"></i>${label}</span></div>`).join('')}</div>${list.length?`<div class="health-site-list">${list.map(s=>`<button data-site="${esc(s.id)}"><span class="health-site-name">${icon(s.icon)}${esc(s.name)}</span>${configurationDot(siteConfiguration(s),s.name)}</button>`).join('')}</div>`:'<p class="muted">Add a site to start configuring your community.</p>'}</section>`;
};
assetTable=function(){return `<div class="sectionhead"><h2>Equipment</h2>${person().role==='manager'||P.sitePermission(person(),chosen()?.id,'manage')?button('Add equipment','add-asset','plus'):''}</div><div class="tablewrap"><table><thead><tr><th>Equipment</th><th title="One channel per measured quantity or command">Channels</th><th title="External collection references; several channels can share one tag">Tags</th><th>Status</th></tr></thead><tbody>${currentAssets().map(a=>`<tr class="action-row" data-asset="${esc(a.id)}" tabindex="0" aria-label="Open ${esc(a.name)}"><td><span class="namebtn"><span class="square">${icon(a.icon)}</span>${esc(a.name)}</span></td><td>${a.channels.length}</td><td>${new Set(a.channels.map(c=>c.tag).filter(Boolean)).size}</td><td>${configurationDot(equipmentConfiguration(a),a.name)}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">No equipment installed yet.</td></tr>'}</tbody></table></div>`;};
// Replace each channel's status cell independently, retaining its settings action.
channelTable=function(a){
 return ['sensor','actuator'].map(kind=>{
  const channels=a.channels.filter(c=>c.capability_type===kind);
  if(!channels.length)return '';
  const configured=channels.filter(c=>!unusedChannelTemplate(c));
  const templates=channels.filter(unusedChannelTemplate);
  const table=(items,isTemplate=false)=>`<div class="tablewrap"><table><thead><tr><th>Channel</th><th>Collection reference</th><th>Unit</th><th>Interval</th><th>Status</th></tr></thead><tbody>${items.map(c=>{
   const name=c.label||c.name;
   const collection=c.collection?.role==='input'?'Percepta input':c.mongo_binding?'Stored readings':'';
   const interval=kind==='sensor'?(eventBasedCollection(c)?'On event':intervalLabel(c.sampling_interval_seconds)):'—';
   return `<tr class="action-row" data-channel-edit="${esc(c.name)}" tabindex="0" aria-label="Configure ${esc(name)}"><td><strong>${esc(name)}</strong></td><td class="tag-value">${esc(c.tag||c.external_device_id||'—')}${collection?`<small>${collection}</small>`:''}${c.source_field?`<small>${esc(c.source_field)}</small>`:''}</td><td>${esc(c.unit||'—')}</td><td>${interval}</td><td>${isTemplate?'Unused':configurationDot(channelConfiguration(c),name)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
  return `<section class="channels-section"><div class="sectionhead"><h2>${kind==='sensor'?'Measurement channels':'Control channels'}</h2><span class="muted">${configured.length} channels</span></div>${configured.length?table(configured):''}${templates.length?`<details><summary>Unused templates (${templates.length})</summary>${table(templates,true)}</details>`:''}</section>`;
 }).join('');
};
function communitySettingsView(){
 const c = comm(), settings = c.sourcePayload || {}, contracts = settings.community_contracts || [];
 const fields = [['Name',communityLabel(c)],['Location',c.place],['Managing entity',c.manager],['Control interval',intervalLabel(c.cadence)]];
 const chartFields = [['Measurement groups',settings.measurement_groups?.length || 0],['Price sources',Object.values(settings.price_sources || {}).filter(Boolean).length]];
 return title('Community settings','Community details and shared tariffs.') + `
  <div class="community-administration community-settings">
    <section class="community-settings-section" aria-labelledby="community-general-heading">
      <header class="community-settings-heading">
        <span class="administration-symbol">${icon('community-cog')}</span><h2 id="community-general-heading">General</h2>
        ${button('Edit community','edit-community-details','edit')}
      </header>
      <dl class="community-settings-fields">${fields.map(([label,value]) => `<div><dt>${label}</dt><dd>${esc(value || 'Not set')}</dd></div>`).join('')}</dl>
    </section>
    <div class="community-settings-side">
      <section class="community-settings-section" aria-labelledby="community-tariff-heading">
        <header class="community-settings-heading">
          <span class="administration-symbol">${icon('file')}</span><h2 id="community-tariff-heading">Community tariff</h2>
          ${button(contracts.length?'Edit tariff':'Set tariff','contracts','edit')}
        </header>
        ${contracts.length ? `<ul class="community-tariff-list">${contracts.map(v => `<li>
          <strong>${esc(v.name)}</strong><span class="community-tariff-version">v${esc(v.version)}</span>
          <small>${esc(v.valid_from)} – ${esc(v.valid_until || 'Open ended')} · ${v.components.length} price component${v.components.length===1?'':'s'}</small>
        </li>`).join('')}</ul>` : '<p class="community-settings-empty">No community tariff configured.</p>'}
      </section>
      <section class="community-settings-section" aria-labelledby="community-chart-heading">
        <header class="community-settings-heading">
          <span class="administration-symbol">${icon('chart')}</span><h2 id="community-chart-heading">Energy charts</h2>
          ${button('Configure charts','chart-settings','settings')}
        </header>
        <dl class="community-settings-fields">${chartFields.map(([label,count]) => `<div><dt>${label}</dt><dd>${count}</dd></div>`).join('')}</dl>
      </section>
    </div>
  </div>`;
}
const refinementAction=action;
action=function(key){if(key==='community-settings'){state.page='settings';state.operationsPage=null;state.site=null;state.equipment=null;render();return;}if(key==='edit-community-details'){structuredEditor({title:'Community settings',schema:'RecUpdate',value:comm().sourcePayload,order:['name','localization','description','managing_entity','activity_period','action_interval_seconds'],requiredFields:['name'],omit:['community_contracts','measurement_groups','price_series'],method:'PUT',path:'/api/recs/'+comm().recId,permission:['rec',comm().recId],intro:'Community identity, location, managing entity and activity dates.'});return;}refinementAction(key);};
function siteSettingsSummary(s){
 const p=s.sourcePayload||{},address=p.address||{},location=p.location||{},grid=p.grid_connection||{};
 const rows=[['Name',s.name],['Type',s.type],['Subtype',s.subtype],['Address',[address.street,address.postal_code,address.city,address.country_code].filter(Boolean).join(', ')],['Location',location.latitude!=null&&location.longitude!=null?location.latitude+', '+location.longitude:null],['Timezone',p.timezone],['CPE',grid.cpe],['Electrical phases',grid.phase_type],['Import limit',s.importLimit!=null?s.importLimit+' kW':null],['Export limit',s.exportLimit!=null?s.exportLimit+' kW':null],['Contracted power',p.supply_survey?.contracted_power_kva!=null?p.supply_survey.contracted_power_kva+' kVA':null]];
 return '<h2>Site configuration</h2><dl class="definition-list">'+rows.map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value||'Not set')}</dd></div>`).join('')+'</dl>';
}
const refinementSite=siteDetailOriginal;
siteDetailOriginal=function(){let html=refinementSite();if(state.tab==='settings')html=html.replace(/<h2>Site configuration<\/h2><dl class="definition-list">[\s\S]*?<\/dl>/,siteSettingsSummary(chosen())).replace('Comparison contracts</button>','Comparison contract</button>').replace('Community conditions</button>','Site tariff overrides</button>').replace('<div class="actions"><button class="btn" data-action="site-contracts">','<p class="footnote">Comparison contract: your external supplier terms, used only for comparison. Site tariff overrides: exceptions to the community tariff; leave empty to inherit the shared rules.</p><div class="actions"><button class="btn" data-action="site-contracts">');return html;};
const refinementRender=render;
render=function(){refinementRender();if(connection.loading||connection.error||!state.loggedIn)return;document.querySelectorAll('.topbar-nav [data-page="insights"],.topbar-nav [data-op-page="contracts"]').forEach(n=>n.remove());if(person().role==='manager'&&state.page==='settings'){document.querySelector('main.content').innerHTML=communitySettingsView();document.querySelectorAll('.topbar-nav .is-active').forEach(n=>n.classList.remove('is-active'));}};
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr.action-row')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));}});

// Residents use the same row-sized targets without broadening their resource scope.
const refinementPersonalAssets=personalAssetsTable;
personalAssetsTable=function(assets){let html=refinementPersonalAssets(assets);return html.replace(/<tr><td><button class="namebtn" data-personal-asset="([^"]+)"/g,'<tr class="action-row" data-personal-asset="$1" tabindex="0"><td><button class="namebtn" data-personal-asset="$1"');};

const refinementTree=tree;
tree=function(){return refinementTree().replace(/(<button data-site="([^"]+)"[^>]*>[\s\S]*?)<i class="dot[^"]*"><\/i>/g,(all,start,id)=>{const site=scoped().find(s=>s.id===id);return site?start+`<i class="dot is-${siteConfiguration(site).tone}"></i>`:all;});};
