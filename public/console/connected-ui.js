'use strict';
window.connectedConsole=true;
const B=ConsoleBackend;
const connection={loading:true,error:null,status:{},permissions:new Map(),history:new Map(),raw:null};
const beforeConnectedRender=render;
const permissionKey=(kind,id,action)=>`${kind}:${id}:${action}`;
async function checkPermission(kind,id,action='manage'){
 const answer=await B.request('access','/api/access/check?'+new URLSearchParams({user_id:person().id,scope_type:kind,scope_id:id,action,resource_type:kind}));
 if(!answer.allowed)throw Error('You no longer have permission for this resource.');return answer;
}
let catalogueVersion = 0;
async function loadBackend(){
 const version = ++catalogueVersion;
 const directory = {
  recs:['community','/api/recs/'], sites:['community','/api/sites/'],
  assets:['community','/api/assets/'], users:['community','/api/users/'],
  roles:['access','/api/roles/'], grants:['access','/api/grants/'],
 };
 if(window.AppBridge?.session)directory.permissions=['community','/api/identity/permissions'];
 const details = {
  profiles:['telemetry','/api/telemetry-profiles/'],
  events:['flexibility','/api/flexibility-events/'], calendars:['flexibility','/api/calendars/'],
 };
 const rows = {};
 async function read([key,[service,path]]) {
  try {
   rows[key] = await B.request(service,path,'GET',undefined,key==='profiles'?AbortSignal.timeout(45000):undefined);
   connection.status[service]='Connected';
  } catch(error) {
   connection.status[service]=error.message;
   throw error;
  }
 }
 let presentedChooser = false;
 const firstChooser = window.AppBridge?.session?.role==='rec_manager' && !connection.raw;
 const readDirectory = Promise.all(Object.entries(directory).map(read)).then(()=>{
  if(!firstChooser || version!==catalogueVersion || state.page!=='communities')return;
  const list=B.model(rows.recs,rows.sites,rows.assets,[]);
  if(!list.length || !list.every(communityStatusKnownFromInventory))return;
  applyBackendModel({...rows,profiles:[],events:[],calendars:[]},list);
  presentedChooser=true;
  connection.chooserOnly=true;
  connection.loading=false;
  connection.error=null;
  render();
 });
 // A failed detail read may arrive before the directory. Keep an authorised,
 // definitive chooser usable even if an equipment service is unavailable.
 const detailRead=Promise.all(Object.entries(details).map(read)).then(()=>null,error=>error);
 try {
  await readDirectory;
  const error=await detailRead;
  if(error){
   if(version!==catalogueVersion)return;
   if(presentedChooser && error.status!==401 && error.status!==403){
    connection.detailError=error.message;
    if(state.page!=='communities' || state.operationsPage)render();
    return;
   }
   throw error;
  }
 } catch(error) {
  if(version!==catalogueVersion)return;
  ++catalogueVersion;
  connection.chooserOnly=false;
  throw error;
 }
 if(version!==catalogueVersion)return;
 const keepChooser=presentedChooser && state.page==='communities' && !connection.loading;
 applyBackendModel(rows,B.model(rows.recs,rows.sites,rows.assets,rows.profiles));
 connection.chooserOnly=false;connection.detailError=null;
 connection.loading=false;connection.error=null;document.body.classList.remove('connecting');
 if(!keepChooser)render();
}
function applyBackendModel(result,list){
 const selected=sessionStorage.getItem('console-community')||communities[state.community]?.recId;
 connection.raw=result;
 const managers=new Set(result.roles.filter(r=>r.role_name==='rec_manager').map(r=>r.role_id||r.id)),today=P.today();
 const managerIds=new Set(result.grants.filter(g=>managers.has(g.role_id)&&g.grant_status==='active'&&g.validity.start<=today&&today<=g.validity.end).map(g=>g.user_id));
 communities.splice(0,communities.length,...list);
 people.splice(0,people.length,...result.users.map(u=>({...u,role:managerIds.has(u.id)?'manager':'member'})));
 demoVehicles.splice(0,demoVehicles.length,...result.assets.filter(a=>a.asset_type==='ev').map(a=>({id:a.id,name:a.data.name,asset_type:'ev',site_id:null,capacity:a.data.battery_capacity_kwh,sourcePayload:a.data})));
 for(const c of communities)c.vehicles=demoVehicles.filter(a=>people.some(u=>u.rec_memberships.some(m=>m.rec_id===c.recId&&m.membership_status==='active')&&u.asset_ownerships.some(o=>o.energy_asset_id===a.id)));
 state.community=Math.max(0,communities.findIndex(c=>c.recId===selected));
 const email=window.AppBridge?.session.email;const current=people.find(u=>u.email.toLowerCase()===email?.toLowerCase());
 if(email&&!current)throw Error('This account is not registered in the community backend.');
 if(current&&((current.role==='manager')!==(window.AppBridge.session.role==='rec_manager')))throw Error('Your workspace permissions have changed. Sign out and sign in again.');
 state.loggedIn=!!current;state.personId=current?.id||null;
 connection.permissions.clear();
 if(current){
  const effective=result.permissions;
  for(const kind of ['site','asset'])for(const action of ['read','manage','control','request'])for(const id of effective[action+'_'+kind]||[])connection.permissions.set(permissionKey(kind,id,action),true);
 }
}
availableSites=function(u=person()){return peopleCatalog().sites.filter(s=>P.sitePermission(u,s.id)&&(u.id!==state.personId||connection.permissions.get(permissionKey('site',s.id,'read'))===true));};
availableAssets=function(u=person()){return peopleCatalog().assets.filter(a=>P.assetPermission(u,a)&&(u.id!==state.personId||connection.permissions.get(permissionKey('asset',a.id,'read'))===true));};
function selectedPersonalSite(){const sites=availableSites();const id=state.activePersonalSite||sessionStorage.getItem('console-site-'+person().id);return sites.find(s=>s.id===id)||sites[0];}
function sitePicker(){const sites=availableSites(),selected=selectedPersonalSite();return `<label class="personal-site-picker"><span>My site</span><select id="personal-site-picker" aria-label="Select my site">${sites.map(s=>`<option value="${s.id}" ${s.id===selected?.id?'selected':''}>${esc(s.name)}</option>`).join('')||'<option>No assigned site</option>'}</select></label>`;}
personalHeader=function(){return `<header class="topbar"><div class="topbar-left"><button class="brand" data-personal-page="overview" aria-label="My energy"><img class="brand-logo" src="assets/energaize-light.png" alt="EnergAIze"></button>${sitePicker()}</div><nav class="topbar-nav" aria-label="Primary navigation">${[['overview','Overview'],['sites','Equipment'],['vehicles','My vehicles']].map(([id,label])=>`<button class="top-tab ${state.personalPage===id?'is-active':''}" data-personal-page="${id}">${label}</button>`).join('')}</nav><div class="topbar-right"><button class="avatar-btn" data-action="account" aria-label="Open user menu">${userChip(person())}</button>${userMenu()}</div></header>`;};
function connectionScreen(){
 if(!connection.error)return '<main class="workspace-connection"><section><h1>Preparing your workspace</h1><div data-console-loader></div></section></main>';
 return `<main class="workspace-connection"><section><img src="/assets/logos/energaize-light.webp" alt="EnergAIze"><h1>Unable to open your workspace</h1><p role="alert">${esc(connection.error)}</p><div class="actions"><button class="btn primary" data-reconnect>Try again</button><button class="btn" data-action="logout">Sign out</button></div></section></main>`;
}

function personalEquipmentLanding(site){return personalTitle('Equipment',site?esc(site.name):'Direct equipment associations')+personalAssetsTable(availableAssets().filter(a=>a.asset_type!=='ev'&&(!site||a.site_id===site.id)));}
function siteGraph(s){return '<p>Loading Telemetry…</p>';}
async function refreshHistory(){}
personalSiteView=function(){
 const site=selectedPersonalSite();
 if(!site)return personalTitle('My home','Your community manager can associate a site with your account.')+`<section class="personal-empty"><h2>No site assigned yet</h2><p>Once a site is associated with your account, its equipment and energy overview will appear here.</p></section>`;
 focusSite(site.id);state.activePersonalSite=site.id;sessionStorage.setItem('console-site-'+person().id,site.id);
 const assets=availableAssets().filter(a=>a.site_id===site.id),channels=assets.flatMap(a=>a.channels),link={site:channels.some(c=>c.mongo_binding)};
 const header=`<header class="resident-heading"><div class="resident-home-icon">${icon(site.icon)}</div><div><span class="eyebrow">MY HOME · ${esc(communityLabel())}</span><h1>${esc(site.name)}</h1><p>${esc(site.sourcePayload.address?.city||site.type)}${site.subtype?' · '+esc(site.subtype.replaceAll('_',' ')):''}</p></div>${connection.permissions.get(permissionKey('site',site.id,'manage'))?button('Settings','edit-site','gear'):''}</header>`;
 const summary=`<div class="resident-summary"><div><span>Equipment</span><strong>${assets.length}</strong></div><div><span>Linked measurements</span><strong>${channels.filter(c=>c.capability_type==='sensor'&&(c.mongo_binding||c.simulation_binding)).length}<small> / ${channels.filter(c=>c.capability_type==='sensor').length}</small></strong></div><div><span>Energy data</span><strong class="summary-text">${link.site?'Source linked':'Not connected'}</strong></div></div>`;
 const equipment=`<section class="personal-section resident-equipment"><div class="sectionhead"><h2>Your equipment</h2><button class="btn text" data-personal-page="sites">View all ${icon('right')}</button></div><div class="resident-equipment-list">${assets.map(a=>`<button class="resident-equipment-row" data-personal-asset="${a.id}"><span class="equipment-symbol">${icon(a.icon)}</span><span><strong>${esc(a.name)}</strong><small>${esc(a.asset_type.replaceAll('_',' '))}</small></span><span class="equipment-connection">${a.channels.filter(c=>c.tag).length} tags · ${a.channels.length} channels</span>${icon('right')}</button>`).join('')||'<p class="muted">No equipment installed yet.</p>'}</div></section>`;
 return `<div class="resident-overview">${header}<nav class="tabs" aria-label="Site views"><button data-personal-site-tab="overview" class="${state.personalSiteTab!=='topology'?'active':''}">Overview</button><button data-personal-site-tab="topology" class="${state.personalSiteTab==='topology'?'active':''}">Topology</button></nav>${state.personalSiteTab==='topology'?siteTopology():summary+siteGraph(site)}</div>`;
};
const connectedUsersPage=usersPage;
usersPage=function(){return connectedUsersPage().replace(/<button[^>]*data-person-switch[^>]*>[\s\S]*?<\/button>/g,'').replace('Demo users are separate from the people named in the workbook. Ownership is assigned explicitly, never inferred from a site name.','Ownership is assigned explicitly. Names in the inventory do not establish ownership.');};
const connectedUserDetail=userDetail;
userDetail=function(id){connectedUserDetail(id);overlay.querySelectorAll('[data-person-switch]').forEach(b=>b.remove());};
vehicles=function(){return title('Electric vehicles','Registered vehicles. Current charging connections are not confirmed.')+`<div class="tablewrap"><table><thead><tr><th>Vehicle</th><th>Capacity</th><th>Owners / users</th></tr></thead><tbody>${demoVehicles.map(a=>`<tr><td>${esc(a.name)}</td><td>${a.capacity??'—'} kWh</td><td>${people.filter(u=>u.asset_ownerships.some(o=>o.energy_asset_id===a.id)).map(u=>esc(u.name)).join(', ')||'Unassigned'}</td></tr>`).join('')}</tbody></table></div>`;};
const connectedVehicles=myVehicles;
myVehicles=function(){return connectedVehicles().replace(/<button[^>]*data-session-new[^>]*>[\s\S]*?<\/button>/g,'');};
render=function(){
 if(connection.loading||connection.error){app.innerHTML=connectionScreen();document.body.classList.remove('connecting');return;}
 if(!state.loggedIn){app.innerHTML=loginPage();return;}
 if(!people.some(u=>u.id===state.personId)){state.loggedIn=false;render();return;}
 if(person().role==='manager'){
  if(!communities.length){app.innerHTML=`${personalHeader()}<main class="main"><h1>No communities yet</h1>${button('New community','new-community','plus')}</main>`;return;}
  beforeConnectedRender();
  document.querySelectorAll('.prototypebar').forEach(el=>el.remove());
  document.querySelectorAll('[data-person-switch]').forEach(el=>el.remove());
  document.querySelectorAll('.subtitle,.footnote,.inventory-summary,.device-status').forEach(el=>{el.innerHTML=el.innerHTML.replaceAll('Workbook inventory','Backend inventory').replaceAll('tags from the workbook','configured tags').replaceAll('Imported from workbook','Registered sites');});
 }else{
  if(state.personalSite){state.activePersonalSite=state.personalSite;state.personalSite=null;state.personalPage='overview';}
  const site=selectedPersonalSite();if(site)focusSite(site.id);
  const content=state.personalAsset?personalEquipmentView():state.personalPage==='vehicles'?myVehicles():state.personalPage==='sites'?personalEquipmentLanding(site):personalSiteView();
  app.innerHTML=personalHeader()+`<div class="shell resident-shell"><main class="main content">${content}</main></div>`;
 }
};
async function saveRemote(operation,after){
 const form=overlay.querySelector('form'),submit=form?.querySelector('[type="submit"]');
 if(form?.dataset.versionConflict==='true')return;
 if(submit)submit.disabled=true;
 try{await operation();await loadBackend();closeDrawer();after?.();toast('Saved to backend.');}
 catch(e){
  const conflict=B.isConflict(e);toast(conflict?B.conflictMessage:e.message);
  const msg=form?.querySelector('[data-save-error]')||document.createElement('p');
  msg.dataset.saveError='true';msg.setAttribute('role','alert');msg.textContent=conflict?`${e.partialSave||''}${B.conflictMessage}`:e.message;form?.append(msg);
  if(conflict&&form){
   form.dataset.versionConflict='true';
   const reload=document.createElement('button');reload.type='button';reload.className='btn';reload.textContent='Discard edits and reload';
   reload.onclick=async()=>{reload.disabled=true;try{await loadBackend();closeDrawer();toast('Latest data loaded. Open settings again to review and edit.');}catch(error){msg.textContent=error.message;reload.disabled=false;}};
   msg.append(document.createElement('br'),reload);
  }
 }finally{if(submit)submit.disabled=form?.dataset.versionConflict==='true';}
}
editProfile=function(id){window.AppBridge?.navigate(id===person().id?'/app/account':'/app/people');};
editRelation=function(){window.AppBridge?.navigate('/app/people');};
async function removeRelation(){window.AppBridge?.navigate('/app/people');}

inspectAsset=function(id,focus=null){const a=currentAssets().find(a=>a.id===id);if(!a)return;state.channelFocus=a.channels.some(c=>c.name===focus)?focus:null;drawer(a.name+' settings',`<p class="subtitle">Each sensor is a measurement channel of this equipment. Configure its external tag, source, unit and expected interval here. Commands are separate channels.</p>${a.channels.map(channelForm).join('')}`,save(),d=>saveRemote(async()=>{
 await checkPermission('asset',a.backendId);
 // Validate every edited channel before sending any writes; report partial failures explicitly.
 const changes=a.channels.map((c,i)=>{const next={...c,description:String(d.get(`description_${i}`)||c.description||c.name).trim(),source_kind:d.get(`source_kind_${i}`)||'unconfirmed',external_device_id:String(d.get(`device_${i}`)||'').trim()||null,source_field:String(d.get(`source_field_${i}`)||'').trim()||null,simulation_binding:c.capability_type==='sensor'&&d.has(`simulate_${i}`)?{baseline:Number(d.get(`baseline_${i}`)),amplitude:Number(d.get(`amplitude_${i}`)),period_seconds:Number(d.get(`period_${i}`)),start_at:String(d.get(`sim_start_${i}`))}:null,tag:String(d.get(`tag_${i}`)).trim()||null,source:String(d.get(`source_${i}`)).trim()||null,unit:String(d.get(`unit_${i}`)).trim(),sampling_interval_seconds:c.capability_type==='sensor'?(d.get(`interval_${i}`)?Number(d.get(`interval_${i}`)):null):c.sampling_interval_seconds,value_semantics:d.get(`semantics_${i}`),enabled:d.has(`enabled_${i}`)};if(next.simulation_binding){next.source_kind='simulated';next.mongo_binding=null;}if(c.capability_type==='actuator'){next.sign_convention=String(d.get(`sign_${i}`)).trim()||null;next.enum_mapping={};for(const line of String(d.get(`enum_${i}`)||'').split('\n').filter(x=>x.trim())){const i=line.indexOf('=');if(i<1)throw Error('Use code = description for mode codes.');next.enum_mapping[line.slice(0,i).trim()]=line.slice(i+1).trim();}}const issue=M.validation(next);if(issue)throw Error(issue);return next;});
 let saved=0;try{for(const c of changes){await B.request('community','/api/assets/'+a.backendId+'/signals/'+c.backendId,'PUT',B.versioned(M.payload(c),c));saved++;}}catch(e){e.partialSave=`${saved} of ${changes.length} channels saved. `;e.message=e.partialSave+e.message+'. Reload before retrying.';throw e;}
}));};
addChannel=function(){const a=currentAssets().find(a=>a.id===state.equipment);drawer('Add channel',field('Name','name','')+field('Description','description','')+field('Unit','unit','')+`<label class="formlabel">Type<select name="kind"><option value="sensor">Measurement</option><option value="actuator">Command</option></select></label>`+optionalField('External tag','tag',''),save(),d=>saveRemote(async()=>{await checkPermission('asset',a.backendId);if(!a.profileId)throw Error('Signal profile is not available yet. Refresh and try again.');await B.request('community','/api/assets/'+a.backendId+'/signals','POST',{name:d.get('name'),description:d.get('description'),unit:d.get('unit'),capability_type:d.get('kind'),data_type:'float',tag:d.get('tag')||null,enabled:false});}));};
function editConnectedSite(){const s=chosen(),p=s.sourcePayload;drawer('Site settings',field('Name','name',s.name)+optionalField('CPE','cpe',p.grid_connection?.cpe)+`<div class="formcolumns">${optionalField('Import limit (kW)','import',s.importLimit,'number','min="0" step="any"')}${optionalField('Export limit (kW)','export',s.exportLimit,'number','min="0" step="any"')}</div><p class="footnote">Measurement sources are linked to individual equipment channels in the Measurements view.</p>`,save(),d=>saveRemote(async()=>{await checkPermission('site',s.id);await B.request('community','/api/sites/'+s.id,'PUT',B.versioned({name:d.get('name'),grid_connection:{...(p.grid_connection||{}),cpe:d.get('cpe')||null,import_limit_kw:d.get('import')===''?null:Number(d.get('import')),export_limit_kw:d.get('export')===''?null:Number(d.get('export'))}},p));}));}
function editConnectedCommunity(create=false){const c=comm(),p=c?.sourcePayload||{};drawer(create?'New community':'Community settings',field('Name','name',create?'':c.name)+field('Location','location',create?'':c.place)+`<div class="formcolumns">${field('Latitude','latitude',create?'':p.localization.latitude,'number','min="-90" max="90" step="any"')}${field('Longitude','longitude',create?'':p.localization.longitude,'number','min="-180" max="180" step="any"')}</div><label class="formlabel">Control interval<select name="cadence">${[1,5,10,15,30,60,300,900,1800,3600].map(n=>`<option value="${n}" ${n===(c?.cadence||900)?'selected':''}>${intervalLabel(n)}</option>`).join('')}</select></label>`+optionalField('Managing entity','manager',p.managing_entity?.name),save(),d=>saveRemote(async()=>{if(!create)await checkPermission('rec',c.recId);const saved=await B.request('community',(create?'/api/identity/communities':'/api/recs/'+c.recId),create?'POST':'PUT',{name:d.get('name'),localization:{name:d.get('location'),latitude:Number(d.get('latitude')),longitude:Number(d.get('longitude'))},action_interval_seconds:Number(d.get('cadence')),managing_entity:d.get('manager')?{...(p.managing_entity||{}),name:d.get('manager')}:null});}));}
const previousConnectedAction=action;
action=function(key){if(key==='contracts'){drawer('Community contracts',`<p class="subtitle">${(comm().sourcePayload.community_contracts||[]).length} contract rules registered.</p><p>Contract editing is not connected in this console yet.</p>`);return;}if(key==='logout'){window.AppBridge?.logout();return;}if(key==='profile'){window.AppBridge?.navigate('/app/account');return;}if(key==='edit-site'){editConnectedSite();return;}if(key==='community-settings'||key==='new-community'){editConnectedCommunity(key==='new-community');return;}if(['add-site','add-asset','algorithm','assign-algorithm','apply-algorithm','edit-contract','activity'].includes(key)){toast('This operation is not connected in this workspace yet.');return;}previousConnectedAction(key);};
administrationServices=function() {
 const services = [['community','Community & Infrastructure'],['access','Access Control'],['telemetry','Telemetry'],['flexibility','Flexibility']];
 return `<section class="administration-section">
   <h2>Connected services</h2>
   <dl class="administration-services">${services.map(([key,label]) => {
     const state = connection.status[key] || 'Not checked';
     return `<div><dt>${label}</dt><dd data-connected="${state === 'Connected'}">${esc(state)}</dd></div>`;
   }).join('')}</dl>
 </section>`;
};
document.addEventListener('change',e=>{if(e.target.id==='personal-site-picker'){state.operationsPage=null;state.activePersonalSite=e.target.value;sessionStorage.setItem('console-site-'+person().id,e.target.value);state.personalSite=null;state.personalAsset=null;state.personalPage='overview';state.personalSiteTab='overview';render();refreshHistory();}if(e.target.id==='history-range'){state.historyMinutes=Number(e.target.value);refreshHistory();}});
document.addEventListener('click',e=>{if(e.target.closest('[data-history-refresh]'))refreshHistory();if(e.target.closest('[data-reconnect]')){connection.chooserOnly=false;connection.detailError=null;connection.loading=true;connection.error=null;render();loadBackend().catch(showConnectionError);}});
function showConnectionError(e){connection.loading=false;connection.error=e.message;state.loggedIn=false;render();}
// Measurement views and refresh are supplied by telemetry-ui.js.
state.page=window.AppBridge?.path==='/communities'?'communities':'overview';
state.site=null;state.equipment=null;
document.addEventListener('click',e=>{const choice=e.target.closest('[data-community]');if(choice){const c=communities[Number(choice.dataset.community)];if(c)sessionStorage.setItem('console-community',c.recId);}},true);
render();loadBackend().then(()=>refreshHistory()).catch(showConnectionError);

function flexCanRequest(assetId) {
  return connection.permissions.get(permissionKey('asset', assetId, 'request')) === true;
}
function flexCanEdit(event) {
  return !!event && event.created_by === person().id && flexCanRequest(event.asset_id) &&
    ['vehicle_id', 'charger_id'].every(field => !event.type_specific_data?.[field] || flexCanRequest(event.type_specific_data[field])) &&
    event.status !== 'cancelled' && event.mode !== 'forecast';
}
