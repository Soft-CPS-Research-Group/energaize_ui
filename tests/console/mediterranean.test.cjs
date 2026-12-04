const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
function workspace() {
  const dom = new JSDOM(
    '<div id="app"></div><div id="overlay"></div><div id="toast"></div>',
    {
      url: "http://localhost/",
      runScripts: "outside-only",
      pretendToBeVisual: true,
    },
  );
  const w = dom.window;
  w.workbookInventory = { entities: [] };
  w.structuredClone = structuredClone;
  w.fetch = () => new Promise(() => {});
  w.AbortSignal = AbortSignal;
  const run = (s) => vm.runInContext(s, dom.getInternalVMContext());
  for (const f of [
    "inventory-model",
    "app",
    "inventory-ui",
    "people-model",
    "people-ui",
    "backend-client",
    "connected-ui",
    "telemetry-ui",
    "domain-form",
    "operations-ui",
    "price-rules",
    "community-charts",
    "workspace-refinement",
    "equipment-wizard",
    "runtime-ui",
    "experience-ui",
    "product-art",
    "flexibility-calendar",
    "community-management",
    "mediterranean-scenes",
    "mediterranean-ui",
  ])
    run(fs.readFileSync("public/console/" + f + ".js", "utf8"));
  return { dom, w, run };
}

test("the directory renders community art and location from community records alone", () => {
  const { dom, run } = workspace();
  try {
    run("communities.splice(0, communities.length, {name:'River REC', place:'Porto'});");
    const html = run("communityList()");
    assert.match(html, /River REC/);
    assert.match(html, /Porto/);
    assert.match(html, /data-ceramic-kind="community"/);
    assert.doesNotMatch(html, /equipment|Needs setup/);
  } finally { dom.window.close(); }
});

test("architecture follows site type and exact equipment, with no invented devices", () => {
 const {dom,run}=workspace();
 try {
  run(`var site={id:'s',type:'residential',assets:[]}; var solar={id:'solar',assetType:'pv_system'}; var battery={id:'battery',assetType:'battery'}; var charger={id:'charger',assetType:'ev_charger'};`);
  assert.equal(run("MediterraneanScenes.select(site,[]).file"),'house-none');
  assert.equal(run("MediterraneanScenes.select(site,[solar]).file"),'house-solar');
  assert.equal(run("MediterraneanScenes.select(site,[solar,battery]).file"),'house-solar-battery');
  assert.equal(run("MediterraneanScenes.select(site,[battery,charger,solar]).file"),'house-solar-battery-charger');
  assert.equal(run("MediterraneanScenes.select({...site,type:'industrial'},[solar,battery,charger]).file"),'factory-solar-battery-charger');
  assert.equal(run("MediterraneanScenes.select({...site,subtype:'apartment'},[]).file"),'building-none');
  assert.equal(run("MediterraneanScenes.select(site,[charger]).exact"),false);
  assert.equal(run("MediterraneanScenes.select(site,[solar,{...solar,id:'solar-2'}]).exact"),false);
  assert.equal(run("Object.keys(MediterraneanScenes.select(site,[charger]).points).length"),0);
  assert.equal(run("MediterraneanScenes.select({...site,type:'utility'},[])") ,null);
  assert.equal(run("MediterraneanScenes.select(site,[{...solar,sourcePayload:{lifecycle_status:'retired'}}]).file"),'house-none');
  for(const file of JSON.parse(run("JSON.stringify(Object.values(MediterraneanScenes.registry).map(s=>s.file))"))) assert.ok(fs.existsSync('public/assets/mediterranean/'+file+'.webp'));
 } finally {dom.window.close();}
});

function setupScene(run) {
 run(`state.personId='manager'; connection.loading=false; connection.error=null; state.loggedIn=true;
 var sceneSite={id:'s',name:'Site A',type:'residential',sourcePayload:{},assets:[
 {id:'solar',backendId:'solar',assetType:'pv_system',name:'Roof solar',channels:[{backendId:'solar-power',capability_type:'sensor',enabled:true}],sourcePayload:{}},
 {id:'battery',backendId:'battery',assetType:'battery',name:'Home battery',channels:[],sourcePayload:{}},
 {id:'charger',backendId:'charger',assetType:'ev_charger',name:'EV charger',channels:[],sourcePayload:{}},
 {id:'meter',backendId:'meter',assetType:'grid_meter',name:'Grid meter',channels:[{backendId:'grid-import',name:'active_power_import',capability_type:'sensor',enabled:true}],sourcePayload:{}}]};
 for(const a of sceneSite.assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);communities[0].sites=[sceneSite];state.community=0;sessionAssets=()=>sceneSite.assets.map(a=>({id:a.id,asset_type:a.assetType}));
 render=()=>{app.innerHTML=siteGraph(sceneSite);};render();`);
}

test("equipment selection moves the marker, preserves the chart node and opens existing equipment actions", () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);
  const siteEnergy=w.document.querySelector('[data-med-site-energy]');
  const chart=siteEnergy.querySelector('[data-telemetry-panel]');
  const scorecard=w.document.querySelector('[data-kpi-scorecard]');
  assert.ok(chart,'House measurements are shown when the overview opens');
  assert.equal(siteEnergy.hidden,false);
  assert.equal(scorecard.nextElementSibling,siteEnergy);
  w.document.querySelector('[data-med-site-energy-link]').click();
  assert.equal(w.document.activeElement,siteEnergy.querySelector('h2'));
  w.document.querySelector('[data-med-select="solar"]').click();
  assert.equal(w.document.querySelector('.ceramic-hotspot').style.left,'52%');
  assert.equal(w.document.querySelector('.ceramic-inspector [data-asset]').dataset.asset,'solar');
  assert.equal(w.document.querySelector('[data-med-readings] [data-telemetry-panel]').dataset.telemetryPanel,'asset:solar');
  assert.equal(siteEnergy.hidden,true);
  assert.equal(w.document.querySelector('[data-kpi-scorecard]'),scorecard);
  w.document.querySelector('[data-med-select="battery"]').click();
  assert.equal(w.document.querySelector('.ceramic-hotspot').style.left,'64.8%');
  w.document.querySelector('[data-med-select="charger"]').click();
  assert.ok(w.document.querySelector('[data-equipment-session="charger"]'));
  w.document.querySelector('[data-med-select="meter"]').click();
  assert.equal(w.document.querySelector('.ceramic-hotspot'),null);
  assert.match(w.document.querySelector('.ceramic-inspector').textContent,/specifications have not been added/);
  assert.equal(w.document.querySelector('[data-med-select="meter"]'),w.document.activeElement);
  w.document.querySelector('[data-med-select=""]').click();
  assert.equal(siteEnergy.hidden,false);
  assert.equal(siteEnergy.querySelector('[data-telemetry-panel]'),chart);
  assert.equal(w.document.querySelector('[data-med-readings]').textContent,'');
 } finally {dom.window.close();}
});

test("resident image, equipment dock and graph exclude equipment outside access grants", () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);
  run(`state.personId='ana';connection.permissions.clear();availableSites=()=>[sceneSite];availableAssets=()=>[{id:'solar'}];render();`);
  assert.equal(w.document.querySelectorAll('.ceramic-equipment-dock [data-med-select]').length,2);
  assert.match(w.document.querySelector('.ceramic-photo img').src,/house-solar.webp$/);
  w.document.querySelector('[data-med-select="solar"]').click();
  assert.ok(w.document.querySelector('[data-personal-asset="solar"]'));
  assert.equal(w.document.querySelector('[data-med-select="battery"]'),null);
  assert.equal(w.document.querySelector('[data-equipment-session]'),null);
 } finally {dom.window.close();}
});

test("flexibility action is shown only for controllable equipment and user strings are escaped", () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);
  run(`state.personId='ana';connection.permissions.clear();availableSites=()=>[sceneSite];availableAssets=()=>[{id:'charger'}];sceneSite.assets[2].name='<img src=x onerror=alert(1)>';render();`);
  w.document.querySelector('[data-med-select="charger"]').click();
  assert.equal(w.document.querySelector('.ceramic-inspector img'),null);
  assert.equal(w.document.querySelector('[data-equipment-session]'),null);
  run(`connection.permissions.set(permissionKey('asset','charger','request'),true);render();`);
  assert.ok(w.document.querySelector('[data-equipment-session="charger"]'));
 } finally {dom.window.close();}
});


test("equipment groups preserve individual navigation and show registered specifications", () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);
  run(`sceneSite.assets[1].sourcePayload={capacity_kwh:9.6,max_charge_kw:4.8};sceneSite.assets[2].sourcePayload={max_charging_power:9.6,max_current_a:32};sceneSite.assets.push({...sceneSite.assets[2],id:'charger-2',backendId:'charger-2',name:'Garage charger'});render();`);
  assert.equal(w.document.querySelectorAll('.ceramic-equipment-dock [data-med-select="group:ev_charger"]').length,1);
  assert.equal(w.document.querySelector('.ceramic-equipment-dock [data-med-select="charger"]'),null);
  w.document.querySelector('[data-med-select="group:ev_charger"]').click();
  assert.equal(w.document.querySelectorAll('.ceramic-device-list button').length,2);
  w.document.querySelector('[data-med-select="charger-2"]').click();
  assert.ok(w.document.querySelector('[data-asset="charger-2"]'));
  assert.match(w.document.querySelector('.ceramic-facts').textContent,/9.6 kW/);
  assert.doesNotMatch(w.document.querySelector('.ceramic-inspector').textContent,/Measurements|Channels|AI-generated/);
  w.document.querySelector('[data-med-select="battery"]').click();
  assert.match(w.document.querySelector('.ceramic-facts').textContent,/Battery capacity9.6 kWh/);
  assert.match(w.document.querySelector('.ceramic-facts').textContent,/Charge power4.8 kW/);
 } finally {dom.window.close();}
});

test("a saved site topology opens as the selected view within Equipment", () => {
 const {dom,w,run}=workspace();
 try {
  const renderTabs = () => run("app.innerHTML=siteSections()");
  run("state.tab='topology'");
  renderTabs();
  const nav = w.document.querySelector('[aria-label="Site sections"]');
  assert.equal(nav.querySelector('[aria-current="page"]').textContent,'Equipment');
  assert.equal(nav.querySelector('[data-tab="topology"]'),null);
  const view = w.document.querySelector('[aria-label="Equipment views"]');
  assert.equal(view.querySelector('[aria-pressed="true"]').dataset.tab,'topology');
  run("state.tab='assets'");
  renderTabs();
  assert.equal(w.document.querySelector('[aria-label="Equipment views"] [aria-pressed="true"]').dataset.tab,'assets');
 } finally {dom.window.close();}
});

test("mouse wheel moves the equipment dock and releases page scrolling at its boundaries", () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);run(`app.innerHTML='<div class="ceramic-equipment-dock"><button>Site</button></div>'`);
  const strip=w.document.querySelector('.ceramic-equipment-dock');
  Object.defineProperties(strip,{scrollWidth:{value:1000},clientWidth:{value:300}});
  const wheel=delta=>{const e=new w.WheelEvent('wheel',{deltaY:delta,bubbles:true,cancelable:true});strip.firstChild.dispatchEvent(e);return e;};
  assert.equal(wheel(100).defaultPrevented,true);assert.equal(strip.scrollLeft,100);
  strip.scrollLeft=700;assert.equal(wheel(100).defaultPrevented,false);
  strip.scrollLeft=0;assert.equal(wheel(-100).defaultPrevented,false);
 } finally {dom.window.close();}
});

test("topology shows all sites without intersecting wires and limits resident equipment to access grants", () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);run(`state.site='s';app.innerHTML=communityTopology();`);
  assert.equal(w.document.querySelectorAll('.ceramic-topology-node[data-site]').length,1);
  assert.equal(w.document.querySelectorAll('.ceramic-topology .edge').length,0);
  assert.ok(w.document.querySelector('.ceramic-export image'));
  run(`state.personId='ana';connection.permissions.clear();availableSites=()=>[sceneSite];availableAssets=()=>[{id:'solar'}];app.innerHTML=siteTopology();`);
  assert.equal(w.document.querySelectorAll('.ceramic-topology-node').length,1);
  assert.ok(w.document.querySelector('[data-personal-asset="solar"]'));
  assert.doesNotMatch(w.document.querySelector('.ceramic-export').textContent,/Home battery|EV charger/);
 } finally {dom.window.close();}
});

test("topology export embeds Ceramic artwork and produces a self-contained SVG", async () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);run(`app.innerHTML=communityTopology();`);
  let exported, downloads=0, requested=0;
  w.fetch=async()=>{requested++;return {ok:true,blob:async()=>new w.Blob(['art'],{type:'image/webp'})};};
  w.URL.createObjectURL=blob=>{exported=blob;return 'blob:topology';};
  w.URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=function(){downloads++;assert.equal(this.download,'energy-topology.svg');};
  await run('exportTopology()');
  assert.equal(downloads,1);assert.equal(requested,1,'Shared icon sheet is fetched once');
  const content=await new Promise(resolve=>{const reader=new w.FileReader();reader.onload=()=>resolve(reader.result);reader.readAsText(exported);});
  const svg=new w.DOMParser().parseFromString(content,'image/svg+xml');
  assert.equal(svg.querySelector('parsererror'),null);
  assert.ok([...svg.querySelectorAll('image')].every(img=>img.getAttribute('href').startsWith('data:image/webp;base64,')));
  assert.equal(svg.documentElement.getAttribute('width'),'1040');
  assert.match(svg.querySelector('title').textContent,/equipment and membership/);
 } finally {dom.window.close();}
});

test("clicking visible equipment in the image selects the same device without replacing charts", () => {
 const {dom,w,run}=workspace();
 try { setupScene(run);const chart=w.document.querySelector('[data-med-site-energy] [data-telemetry-panel]');
 const target=w.document.querySelector('[data-med-from-image][data-med-select="solar"]');assert.ok(target);target.click();
 assert.equal(w.document.querySelector('.ceramic-hotspot').style.left,'52%');assert.ok(w.document.querySelector('.ceramic-inspector [data-asset="solar"]'));assert.equal(w.document.querySelector('[data-med-site-energy] [data-telemetry-panel]'),chart);
 run(`sceneSite.assets.push({...sceneSite.assets[2],id:'second-charger'});render();`);assert.equal(w.document.querySelectorAll('[data-med-from-image]').length,0,'No invented locations for duplicate devices');
 }finally{dom.window.close();}
});
test("topology retains directional limits and distinguishes missing values from zero", () => {
 const {dom,w,run}=workspace();
 try { setupScene(run);run(`state.site='s';sceneSite.importLimit=0;sceneSite.exportLimit=null;sceneSite.assets[1].sourcePayload={max_charge_kw:4.8,max_discharge_kw:3,min_discharge_kw:0};app.innerHTML=siteTopology();`);
 assert.match(w.document.querySelector('.ceramic-grid-link').textContent,/Import: ≤ 0.0 kW/);assert.match(w.document.querySelector('.ceramic-grid-link').textContent,/Export: not set/);
 const battery=w.document.querySelector('.ceramic-topology-node[data-asset="battery"]');assert.match(battery.textContent,/Charge: ≤ 4.8 kW/);assert.match(battery.textContent,/Discharge: 0.0–3.0 kW/);
 assert.match(w.document.querySelector('.ceramic-topology-node[data-asset="solar"]').textContent,/Generation: not set/);
 assert.match(w.document.querySelector('.ceramic-export').textContent,/Charge: ≤ 4.8 kW/);
 }finally{dom.window.close();}
});

test('garage bays are whole buttons and EV details separate channels and vehicle-specific sessions',()=>{
 const {dom,w,run}=workspace();
 try {
  run(`state.personId='ana';state.loggedIn=true;connection.loading=false;
  var cars=[{id:'ev-a',name:'Family EV',asset_type:'ev',capacity:60,sourcePayload:{battery_capacity_kwh:60,max_ac_charging_current_a:32}},{id:'ev-b',name:'City EV',asset_type:'ev',capacity:40,sourcePayload:{battery_capacity_kwh:40}}];
  demoVehicles.splice(0,demoVehicles.length,...cars);availableAssets=()=>cars;
  connection.raw={profiles:[],assets:cars.map(a=>({...a,data:{name:a.name}})),events:[{event_id:'ea',asset_id:'charger',title:'Family plan',starts_at:'2026-10-14T18:00:00Z',ends_at:'2026-10-14T20:00:00Z',session_type:'ev_charging',type_specific_data:{vehicle_id:'ev-a',soc_at_departure:.8}},{event_id:'eb',asset_id:'charger',title:'City plan',type_specific_data:{vehicle_id:'ev-b'}}]};
  sessionAssets=()=>[...connection.raw.assets,{id:'charger',asset_type:'ev_charger',data:{name:'Charger'}}];
  app.innerHTML=myVehicles();`);
  assert.equal(w.document.querySelectorAll('button.ceramic-parking-bay').length,2);
  run(`state.personalAsset='ev-a';state.vehicleTab='overview';app.innerHTML=vehicleView('ev-a');`);
  assert.equal(run('state.personalPage'),'vehicles');
  assert.equal(w.document.querySelector('table'),null);
  assert.match(w.document.querySelector('.ceramic-vehicle-detail').textContent,/Maximum AC charging current\s*32(?:\.0)? A/);
  assert.ok(w.document.querySelector('[data-med-vehicle-tab="channels"]'));
  assert.equal(w.document.querySelector('[data-med-vehicle-plan]'),null,'read access does not show control actions');
  run(`state.vehicleTab='sessions';app.innerHTML=vehicleView('ev-a');`);
  assert.match(w.document.body.textContent,/Family plan/);assert.doesNotMatch(w.document.body.textContent,/City plan/);
  run(`sessionAssets=()=>connection.raw.assets;app.innerHTML=vehicleView('ev-a');`);
  assert.doesNotMatch(w.document.body.textContent,/Family plan/,'sessions on inaccessible chargers remain hidden');
 }finally{dom.window.close();}
});
test('Equipment defaults to topology and the list uses a single full-row button per device',()=>{
 const {dom,w,run}=workspace();
 try {
  setupScene(run);run(`availableAssets=()=>sceneSite.assets.map(a=>({...a,asset_type:a.assetType,site_id:'s'}));state.site='s';app.innerHTML=personalEquipmentLanding(sceneSite);`);
  assert.ok(w.document.querySelector('[aria-label="Site equipment topology"]'));
  run(`state.ceramicEquipmentView='list';app.innerHTML=personalEquipmentLanding(sceneSite);`);
  assert.equal(w.document.querySelectorAll('button.ceramic-equipment-row').length,4);
  assert.equal(w.document.querySelector('[aria-label="Site equipment topology"]'),null);
  assert.doesNotMatch(w.document.querySelector('.ceramic-equipment-list').textContent,/Open/);
 }finally{dom.window.close();}
});

test('workspace loading reserves one empty React slot and keeps the error state usable',()=>{
 const {dom,w,run}=workspace();
 try {
  run(`connection.error=null;app.innerHTML=connectionScreen();`);
  assert.equal(w.document.querySelectorAll('[data-console-loader]').length,1);
  assert.equal(w.document.querySelector('[data-console-loader]').textContent,'','React supplies the loading message once, without a duplicated fallback');
  assert.match(w.document.querySelector('h1').textContent,/Preparing your workspace/);
  run(`connection.error='Connection unavailable';app.innerHTML=connectionScreen();`);
  assert.equal(w.document.querySelector('[data-console-loader]'),null);
  assert.equal(w.document.querySelector('[role=alert]').textContent,'Connection unavailable');
  assert.ok(w.document.querySelector('[data-reconnect]'));
 }finally{dom.window.close();}
});

test('site topology connects every visible device group to its site and exports individual branches',()=>{
 const {dom,w,run}=workspace();
 try {
  setupScene(run);run(`state.site='s';sceneSite.assets.push({...sceneSite.assets[2],id:'charger-2',backendId:'charger-2',name:'Second charger'});app.innerHTML=siteTopology();`);
  const branches=[...w.document.querySelectorAll('.ceramic-wired-members>[data-connection-from]')];
  assert.equal(branches.length,4,'Two chargers share one connected branch instead of overlapping icons');
  assert.ok(branches.every(node=>node.dataset.connectionFrom==='s'&&node.querySelector('.ceramic-connection-port')));
  assert.deepEqual(branches.map(node=>node.dataset.connectionTo),['solar','battery','group:ev_charger','meter']);
  assert.ok(w.document.querySelector('[data-connection-to="solar"][data-asset="solar"]'));
  assert.equal(w.document.querySelector('[data-med-topology-group="ev_charger"]').getAttribute('aria-expanded'),'false');
  assert.equal(w.document.querySelectorAll('.ceramic-export-connections [data-connection]').length,6,'Export connects the grid and each actual device, including grouped devices');
  run(`sceneSite.assets=[];app.innerHTML=siteTopology();`);
  assert.equal(w.document.querySelector('.ceramic-flow-bus'),null,'An empty site has no disconnected distribution rail');
  assert.match(w.document.querySelector('.ceramic-wiring-canvas').textContent,/No equipment registered/);
 }finally{dom.window.close();}
});

test('the HQ uses its official photo and opens PV directly with its production sensor', () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);
  run(`sceneSite.sourcePayload.external_references=[{system:'percepta-mongo',identifier:'i-charging_headquarters_3Phase/building_i-charging_headquarters_3Phase'}];
    sceneSite.assets[3].sourcePayload.is_simulated=true;
    sceneSite.assets[0].channels=[];
    sceneSite.assets.push({id:'pv-meter',assetType:'grid_meter',name:'Production meter',sourcePayload:{meter_role:'submeter',external_references:[{system:'OPEVA D6.3',identifier:'Demo 9 / Marechal Headquarters / Contador de produção fotovoltaica'}]},channels:[{backendId:'pv-production',name:'production',capability_type:'sensor',enabled:true}]});
    sceneSite.assets=[sceneSite.assets.at(-1),...sceneSite.assets.slice(1,-1),sceneSite.assets[0]];
    render();`);
  const image=w.document.querySelector('.ceramic-photo img');
  assert.match(image.src,/^https:\/\/i-charging\.tech\/.*i-charging-headquarters\.jpg$/);
  assert.equal(w.document.querySelector('.ceramic-photo figcaption'),null);
  assert.equal(w.document.querySelector('[data-med-from-image]'),null);
  image.dispatchEvent(new w.Event('error'));
  assert.match(image.src,/office-charging-hq\.webp$/);
  assert.equal(w.document.querySelector('.ceramic-photo figcaption'),null);
  assert.equal(w.document.querySelector('[data-med-select="group:grid_meter"]'),null);
  assert.match(w.document.querySelector('[data-med-select="meter"]').textContent,/Simulated grid meter/);
  assert.equal(w.document.querySelector('[data-med-select="group:pv_system"]'),null);
  assert.match(w.document.querySelector('[data-med-select="solar"]').textContent,/1 production sensor/);
  w.document.querySelector('[data-med-select="solar"]').click();
  const solar=w.document.querySelector('.ceramic-inspector');
  assert.match(solar.textContent,/Production sensor\s*Production meter/);
  assert.ok(solar.querySelector('[data-asset="solar"]'));
  assert.equal(solar.querySelector('.ceramic-device-list'),null);
  const readings=w.document.querySelector('[data-med-readings] [data-telemetry-panel]');
  assert.equal(readings.dataset.telemetryPanel,'asset:solar');
  assert.equal(run(`T.panels.get('asset:solar')[0].backendId`),'pv-production');
  run(`state.site='s';app.innerHTML=siteTopology();`);
  assert.equal(w.document.querySelector('.ceramic-wired-members').firstElementChild.dataset.asset,'solar');
  assert.ok(w.document.querySelector('.ceramic-topology-node[data-asset="solar"]'));
  assert.equal(w.document.querySelector('.ceramic-topology-node[data-asset="pv-meter"]'),null);
  assert.match(w.document.querySelector('.ceramic-export').textContent,/Production sensor: Production meter/);
 } finally {dom.window.close();}
});

test('São Mamede shows the factory photograph and three charger units on one board', () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);
  run(`sceneSite.sourcePayload.external_references=[{system:'percepta-mongo',identifier:'SaoMamede/building_SaoMamede'}];
    state.site='s';
    sceneSite.assets=sceneSite.assets.filter(a=>a.assetType!=='ev_charger');
    for (const serial of ['BB000SMI','M1123089-5','M1123089-6']) for (const plug of ['1','2']) {
      const id=serial+'_'+plug;
      sceneSite.assets.push({id,assetType:'ev_charger',name:'Charger · '+id,sourcePayload:{serial_number:serial,plugs:[{id:plug,phases:[]}],external_references:[{system:'energaize-inventory-charging-board',identifier:'common'}]}});
    }
    render();`);
  assert.match(w.document.querySelector('.ceramic-photo img').src,/sao-mamede-factory-exterior\.webp$/);
  assert.equal(w.document.querySelector('.ceramic-photo figcaption'),null);
  assert.match(w.document.querySelector('[data-med-select="group:ev_charger"]').textContent,/3 chargers/);
  run(`render=()=>{app.innerHTML=siteTopology();};render();`);
  const toggle=w.document.querySelector('[data-med-topology-group="ev_charger"]');
  assert.match(toggle.textContent,/View charging board/);
  toggle.click();
  const board=w.document.querySelector('.ceramic-board-diagram');
  assert.ok(board);
  assert.ok(board.querySelector('.ceramic-branch-split'));
  assert.doesNotMatch(board.textContent,/Common charging board/);
  assert.equal(board.querySelectorAll('[data-board-charger]').length,3);
  assert.equal(board.querySelectorAll('[data-asset]').length,6);
  assert.equal(board.querySelectorAll('.ceramic-board-phase').length,3);
  assert.match(board.querySelector('[data-board-charger="BB000SMI"]').textContent,/Phases unconfirmed/);
  assert.ok(board.querySelector('[data-asset="BB000SMI_2"]'));
  assert.equal(w.document.querySelector('.ceramic-topology-devices'),null);
 } finally {dom.window.close();}
});

test('clicking the active house in the sidebar toggles its equipment without leaving the current view', () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);
  run(`state.site='s'; state.page='sites'; state.tab='topology'; state.equipment='charger';
    render=()=>{app.innerHTML=tree();}; render();`);
  const site=w.document.querySelector('[data-site-tree]');
  const submenu=w.document.getElementById(site.getAttribute('aria-controls'));
  assert.equal(submenu.hidden,false);
  site.click();
  assert.equal(site.getAttribute('aria-expanded'),'false');
  assert.equal(submenu.hidden,true);
  assert.equal(run('state.tab'), 'topology');
  assert.equal(run('state.equipment'), 'charger');
  site.click();
  assert.equal(site.getAttribute('aria-expanded'),'true');
  assert.equal(submenu.hidden,false);
  assert.equal(run('state.site'), 's');
 } finally {dom.window.close();}
});

test('expanding the EV branch places each charger once on the physical or reference phases', () => {
 const {dom,w,run}=workspace();
 try {
  setupScene(run);
  run(`state.site='s';sceneSite.sourcePayload.grid_connection={phase_type:'three_phase'};
    sceneSite.assets[3].sourcePayload.is_simulated=true;
    const ref=identifier=>[{system:'energaize-inventory-phase-reference',identifier}];
    sceneSite.assets[2].sourcePayload={external_references:ref('L1')};
    sceneSite.assets.push(
      {id:'physical',assetType:'ev_charger',name:'Physical charger',sourcePayload:{phase_connection:{phases:[{index:2}]},external_references:ref('L3')}},
      {id:'three-phase',assetType:'ev_charger',name:'Blueberry',sourcePayload:{external_references:ref('L1+L2+L3')}},
      {id:'unconfirmed',assetType:'ev_charger',name:'Unconfirmed charger',sourcePayload:{}});
    render=()=>{app.innerHTML=siteTopology();};render();`);
  const toggle=()=>w.document.querySelector('[data-med-topology-group="ev_charger"]');
  assert.match(w.document.querySelector('.ceramic-grid-link').textContent,/Site limits unconfirmed/);
  assert.match(w.document.querySelector('[data-action="grid-info"]').textContent,/Grid meter · simulated/);
  assert.match(toggle().textContent,/View phases/);
  toggle().click();
  assert.equal(toggle().getAttribute('aria-expanded'),'true');
  assert.equal(w.document.activeElement,toggle());
  assert.equal(w.document.querySelector('.ceramic-topology-devices'),null);
  const lane=phase=>w.document.querySelector(`[data-charger-phase="${phase}"]`);
  assert.equal(w.document.querySelectorAll('.ceramic-phase-tree > .ceramic-phase-column').length,3);
  assert.ok(w.document.querySelector('.ceramic-phase-diagram > .ceramic-branch-split'));
  assert.ok(lane('L1').querySelector('[data-asset="charger"]'));
  assert.ok(lane('L2').querySelector('[data-asset="physical"]'));
  assert.equal(lane('L3').querySelector('[data-asset="physical"]'),null);
  assert.match(lane('multi').querySelector('[data-asset="three-phase"]').textContent,/L1 \+ L2 \+ L3/);
  assert.ok(lane('unknown').querySelector('[data-asset="unconfirmed"]'));
  assert.equal(w.document.querySelectorAll('.ceramic-phase-diagram [data-asset]').length,4);
  toggle().click();
  assert.equal(w.document.querySelector('.ceramic-phase-diagram'),null);
 } finally {dom.window.close();}
});
