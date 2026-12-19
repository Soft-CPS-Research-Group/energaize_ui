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
    "flexibility-planning",
    "community-management",
  ])
    run(fs.readFileSync("public/console/" + f + ".js", "utf8"));
  return { dom, w, run };
}
test('a late Overview plan updates its cache without rebuilding a different view',async()=>{
 const {dom,w,run}=workspace();try{
  run(`state.personId='ana';var site={id:'home'};availableAssets=()=>[{id:'charger',site_id:'home',asset_type:'ev_charger'}];connection.raw={};var resolvePlan;var requests=0;var renders=0;B.request=()=>{requests++;return new Promise(resolve=>resolvePlan=resolve);};render=()=>{renders++;};app.innerHTML=personalChargingPlan(site);`);
  assert.match(w.document.querySelector('[data-home-plan]').textContent,/Loading your saved charging plan/);
  run(`app.innerHTML='<section data-calendar-sentinel>Flexibility</section>';`);
  const calendar=w.document.querySelector('[data-calendar-sentinel]');
  await run("resolvePlan({effective:[]});Promise.resolve().then(()=>{}).then(()=>{}).then(()=>{});");
  assert.equal(run('renders'),0);
  assert.equal(w.document.querySelector('[data-calendar-sentinel]'),calendar);
  run('app.innerHTML=personalChargingPlan(site)');
  assert.equal(run('requests'),1,'Returning to Overview uses the completed cached plan');
  assert.match(w.document.querySelector('[data-home-plan]').textContent,/No applicable charging request/);
  run('connection.raw={};app.innerHTML=personalChargingPlan(site)');
  await run("resolvePlan({effective:[]});Promise.resolve().then(()=>{}).then(()=>{}).then(()=>{});");
  assert.equal(run('renders'),1,'Overview still refreshes its own visible summary');
 }finally{dom.window.close();}
});
test('resident flexibility follows the selected home across calendar, filter and request choices', () => {
 const {dom,run}=workspace();
 try {
  run(`state.personId='ana';var home={id:'regua'};selectedPersonalSite=()=>home;
   var assets=[{id:'regua-evse',asset_type:'ev_charger',data:{site_id:'regua',name:'Regua charger'}},{id:'office-evse',asset_type:'ev_charger',data:{site_id:'office',name:'Office charger'}},{id:'vehicle',asset_type:'ev',data:{name:'My EV'}},{id:'private',asset_type:'appliance',data:{site_id:'regua',name:'Private washer'}},{id:'retired',asset_type:'appliance',data:{site_id:'regua',lifecycle_status:'retired'}}];
   connection.raw={assets,events:[]};availableAssets=()=>assets.filter(a=>a.id!=='private');
   for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);
   FlexPlan.asset='office-evse';`);
  assert.deepEqual(JSON.parse(run('JSON.stringify(sessionAssets().map(a=>a.id))')),['regua-evse','vehicle']);
  let doc=new JSDOM(run('sessionsView()')).window.document;
  assert.deepEqual(JSON.parse(doc.querySelector('[data-flex-calendar]').dataset.flexEquipment).map(a=>a.id),['regua-evse']);
  assert.equal(run('FlexPlan.asset'),'');
  assert.equal(run("sessionVisible({asset_id:'office-evse'})"),false);
  assert.equal(run("sessionVisible({asset_id:'regua-evse',type_specific_data:{vehicle_id:'vehicle'}})"),true);
  run("home={id:'office'};FlexPlan.asset='regua-evse'");
  doc=new JSDOM(run('sessionsView()')).window.document;
  assert.deepEqual(JSON.parse(doc.querySelector('[data-flex-calendar]').dataset.flexEquipment).map(a=>a.id),['office-evse']);
  assert.equal(run('FlexPlan.asset'),'');
  run("home={id:'no-charger'}");
  doc=new JSDOM(run('sessionsView()')).window.document;
  assert.deepEqual(JSON.parse(doc.querySelector('[data-flex-calendar]').dataset.flexEquipment),[]);
 } finally {dom.window.close();}
});
test('manager flexibility retains its community scope and direct equipment remains available without an assigned home',()=>{
 const {dom,run}=workspace();try{
  run(`state.personId='manager';state.community=0;communities[0].recId='rec';communities[0].sites=[{id:'a'},{id:'b'}];connection.raw={assets:[{id:'a-evse',asset_type:'ev_charger',data:{site_id:'a'}},{id:'b-evse',asset_type:'ev_charger',data:{site_Id:'b'}},{id:'other',asset_type:'ev_charger',data:{site_id:'outside'}}]};`);
  assert.deepEqual(JSON.parse(run('JSON.stringify(sessionAssets().map(a=>a.id))')),['a-evse','b-evse']);
  run("state.personId='ana';selectedPersonalSite=()=>undefined;availableAssets=()=>[{id:'other'}]");
  assert.deepEqual(JSON.parse(run('JSON.stringify(sessionAssets().map(a=>a.id))')),['other']);
 }finally{dom.window.close();}
});
test('house overview stays focused and deployment is restricted to the manager workspace', () => {
  const {dom, run} = workspace();
  try {
    run("state.community=0;state.site=communities[0].sites[0].id;state.equipment=null;");
    for (const tab of ['summary','settings']) {
      run(`state.tab='${tab}'`);
      const html=run('siteDetailOriginal()');
      assert.doesNotMatch(html,/data-site-machine=/);
    }
    run("state.personId='manager';state.tab='deployment'");
    assert.match(run('siteDetailOriginal()'),/data-deployment-site=/);
    assert.doesNotMatch(run('siteDetailOriginal()'),/data-tab="algorithm"/);
    run("state.personId=people.find(p=>p.role!=='manager').id");
    assert.doesNotMatch(run('siteDetailOriginal()'),/data-deployment-site=|data-tab="deployment"/);
  } finally {dom.window.close();}
});
test("calendar includes cross-midnight events without including exclusive end day", () => {
  const { dom, run } = workspace();
  try {
    run(
      `var events=[{starts_at:'2026-10-12T23:00:00',ends_at:'2026-10-14T00:00:00'}]`,
    );
    assert.equal(run("flexDayEvents(events,'2026-10-12').length"), 1);
    assert.equal(run("flexDayEvents(events,'2026-10-13').length"), 1);
    assert.equal(run("flexDayEvents(events,'2026-10-14').length"), 0);
  } finally {
    dom.window.close();
  }
});

test('calendar passes scoped equipment, programmes and date context to the React workspace', () => {
 const {dom,w,run}=workspace();try{
  run(`state.personId='manager';FlexCalendar.month=new Date(2026,9,1);FlexCalendar.day='2026-10-22';var assets=[{id:'washer',asset_type:'appliance',data:{name:'Laundry machine',power_profiles:[{id:'eco',name:'Eco'}]}}];sessionAssets=()=>assets;connection.permissions.set(permissionKey('asset','washer','request'),true);connection.raw={assets,events:[]};window.FlexRecurrence={expand(){throw Error('Client recurrence must not be authoritative');}};`);
  const html=run('sessionsView()');w.document.getElementById('app').innerHTML=html;
  const mount=w.document.querySelector('[data-flex-calendar]');assert.ok(mount);
  assert.deepEqual(JSON.parse(mount.dataset.flexEquipment),[{id:'washer',name:'Laundry machine',kind:'appliance',canEdit:true,cycles:[{id:'eco',name:'Eco'}]}]);
  assert.equal(mount.dataset.flexInitialDay,'2026-10-22');assert.equal(mount.dataset.flexActor,'manager');
  assert.doesNotMatch(html,/Request history|Rules & predictions|Prediction to review|data-flex-selection-asset/);
 }finally{dom.window.close();}
});

test('calendar action bridge preserves the date and equipment for the existing illustrated wizard', async () => {
 const {dom,w,run}=workspace();try{
  run(`render=()=>{};var opened=null;editSession=async(...args)=>{opened=args;};`);
  w.document.dispatchEvent(new w.CustomEvent('flex-calendar-state',{detail:{day:'2026-11-12',month:'2026-11-01T00:00:00Z',asset:'washer'}}));
  assert.equal(run('FlexCalendar.day'),'2026-11-12');assert.equal(run('FlexPlan.asset'),'washer');
  w.document.dispatchEvent(new w.CustomEvent('flex-calendar-action',{detail:{action:'create',day:'2026-11-13',assetId:'charger'}}));
  await new Promise(setImmediate);
  assert.deepEqual(JSON.parse(run('JSON.stringify(opened)')),[null,'charger']);assert.equal(run('FlexCalendar.day'),'2026-11-13');
 }finally{dom.window.close();}
});

test('appliance wizard selects a machine cycle and submits only its ID and availability', async () => {
 const {dom,w,run}=workspace();try{
  run(`state.personId='manager';var assets=[{id:'washer-a',asset_type:'appliance',data:{name:'Kitchen washer',power_profiles:[{id:'other',name:'Other machine cycle',duration_minutes:120}]}},{id:'washer-b',asset_type:'appliance',data:{name:'Utility washer',power_profiles:[{id:'eco',name:'Eco',duration_minutes:80,energy_consumption_kwh:.6}]}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[]};var writes=[];checkPermission=async()=>{};loadBackend=async()=>{};toast=()=>{};B.request=async(s,p,m,b)=>{if(p.endsWith('/access'))return {can_edit:true};if(p.includes('available-types'))return {session_types:['appliance']};writes.push({s,p,m,b});return {};};operationSchemas=async()=>({ApplianceSessionCreate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},selected_power_profile:{type:'string'},duration_minutes:{type:'integer',minimum:1},energy_required_kwh:{type:'number'},interruptible:{type:'boolean'}}}});`);
  await run("editSession(null,'washer-b')");
  const doc=w.document,submit=()=>doc.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  doc.querySelector('[data-field="starts_at"]').value='2026-10-22T22:00';doc.querySelector('[data-field="ends_at"]').value='2026-10-23T07:00';
  const cycle=doc.querySelector('[data-field="selected_power_profile"]');cycle.value='eco';cycle.dispatchEvent(new w.Event('change'));
  assert.equal(cycle.querySelector('[value=other]'),null);assert.equal(doc.querySelector('[data-field="duration_minutes"]'),null);assert.equal(doc.querySelector('[data-field="energy_required_kwh"]'),null);assert.match(doc.querySelector('[data-flex-fields]').textContent,/80 minutes/);
  submit();assert.equal(run('writes.length'),0);submit();await new Promise(setImmediate);
  assert.equal(run('writes[0].b.asset_id'),'washer-b');assert.equal(run('writes[0].b.selected_power_profile'),'eco');assert.equal(run('writes[0].b.duration_minutes'),undefined);assert.equal(run('writes[0].b.energy_required_kwh'),undefined);assert.equal(run('writes[0].b.interruptible'),undefined);
  assert.equal(run('writes[0].p'),'/api/flexibility-events/appliances');
 }finally{dom.window.close();}
});

test('editing a single recurring appliance occurrence sends an exception with both revisions', async () => {
 const {dom,w,run}=workspace();try{
  run(`state.personId='manager';var assets=[{id:'washer',asset_type:'appliance',data:{name:'Washer',power_profiles:[{id:'eco',name:'Eco',duration_minutes:60},{id:'intensive',name:'Intensive',duration_minutes:90}]}}];sessionAssets=()=>assets;sessionVisible=()=>true;var savedEvent={event_id:'event',asset_id:'washer',session_type:'appliance',mode:'recurrent',recurrence:{freq:'DAILY',count:7},title:'Wash',starts_at:'2026-10-22T18:00:00Z',ends_at:'2026-10-22T23:00:00Z',revision:4,type_specific_data:{selected_power_profile:'eco',cycle_snapshot:{name:'Eco',duration_minutes:60},duration_minutes:60,energy_required_kwh:.6}};var occurrence={...savedEvent,occurrence_at:'2026-10-23T18:00:00Z',starts_at:'2026-10-23T18:00:00Z',ends_at:'2026-10-23T23:00:00Z',exception_revision:2};for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[savedEvent]};var writes=[];checkPermission=async()=>{};loadBackend=async()=>{};toast=()=>{};B.request=async(s,p,m,b)=>{if(p.endsWith('/access'))return {can_edit:true};if(p.includes('available-types'))return {session_types:['appliance']};writes.push({s,p,m,b});return {};};operationSchemas=async()=>({ApplianceSessionUpdate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},selected_power_profile:{type:'string'},duration_minutes:{type:'integer',minimum:1},energy_required_kwh:{type:'number'}}}});`);
  await run("editSession('event',null,null,occurrence)");
  const doc=w.document,submit=()=>doc.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(doc.querySelector('.repeat-plan').hidden,true);
  doc.querySelector('[data-field="selected_power_profile"]').value='intensive';submit();submit();await new Promise(setImmediate);
  assert.equal(run('writes.length'),1);assert.equal(run('writes[0].p'),'/api/flexibility/events/event/exceptions');
  assert.equal(run('writes[0].b.expected_event_revision'),4);assert.equal(run('writes[0].b.expected_exception_revision'),2);assert.equal(run('writes[0].b.occurrence_at'),'2026-10-23T18:00:00Z');assert.equal(run('writes[0].b.selected_power_profile'),'intensive');assert.equal(run('writes[0].b.duration_minutes'),undefined);
 }finally{dom.window.close();}
});
test("request wizard writes only after review, converts SoC and preserves fields when going back", async () => {
  const { dom, w, run } = workspace();
  try {
    run(
      `state.personId='manager';var assets=[{id:'charger',asset_type:'ev_charger',data:{name:'Home charger'}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[]};var writes=[];checkPermission=async()=>{};loadBackend=async()=>{};toast=()=>{};B.request=async(s,p,m,b)=>{if(p.endsWith('/access'))return {can_edit:true};if(p.includes('available-types'))return {session_types:['ev_charging']};writes.push({s,p,m,b});return {};};operationSchemas=async()=>({EVChargingSessionCreate:{type:'object',required:['soc_at_departure'],properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},soc_at_departure:{type:'number',minimum:0,maximum:1},soc_at_arrival:{anyOf:[{type:'number'},{type:'null'}]},vehicle_id:{type:'string'}}}});`,
    );
    await run("editSession()");
    const doc = w.document,
      submit = () =>
        doc
          .querySelector("form")
          .dispatchEvent(
            new w.Event("submit", { bubbles: true, cancelable: true }),
          );
    submit();
    await new Promise(setImmediate);
    assert.equal(doc.querySelector('[data-flex-panel="1"]').hidden, false);
    assert.equal(doc.querySelector('[data-field="mode"]'), null);
    doc.querySelector('[data-field="soc_at_departure"]').value = "85";
    doc.querySelector("[data-flex-back]").click();
    submit();
    await new Promise(setImmediate);
    assert.equal(
      doc.querySelector('[data-field="soc_at_departure"]').value,
      "85",
    );
    submit();
    assert.equal(run("writes.length"), 0);
    assert.match(doc.querySelector("[data-flex-review]").textContent, /85%/);
    submit();
    submit();
    await new Promise(setImmediate);
    assert.equal(run("writes.length"), 1);
    assert.equal(run("writes[0].b.soc_at_departure"), 0.85);
    assert.equal(run("writes[0].b.asset_id"), "charger");
    assert.equal(run("writes[0].b.charger_id"), "charger");
    assert.equal(run("writes[0].b.mode"), "punctual");
    assert.equal(doc.querySelector('[role="dialog"]'), null);
  } finally {
    dom.window.close();
  }
});
test("request wizard rejects reversed windows before posting", async () => {
  const { dom, w, run } = workspace();
  try {
    run(
      `state.personId='manager';var assets=[{id:'heater',asset_type:'heater',data:{name:'Heater'}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[]};var writes=[];B.request=async(s,p,m,b)=>{if(p.endsWith('/access'))return {can_edit:true};if(p.includes('available-types'))return {session_types:['electric_heater']};writes.push(b);};operationSchemas=async()=>({ElectricHeaterSessionCreate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},setpoint:{type:'number'}}}});`,
    );
    await run("editSession(null,'heater')");
    const doc = w.document;
    doc.querySelector('[data-field="starts_at"]').value = "2026-10-15T20:00";
    doc.querySelector('[data-field="ends_at"]').value = "2026-10-15T18:00";
    doc.querySelector('[data-field="setpoint"]').value = "21";
    doc
      .querySelector("form")
      .dispatchEvent(
        new w.Event("submit", { bubbles: true, cancelable: true }),
      );
    assert.match(
      doc.querySelector('[role="alert"]').textContent,
      /end time after/,
    );
    assert.equal(run("writes.length"), 0);
  } finally {
    dom.window.close();
  }
});
test("generic create dialog keeps fields and requires review before submitting", () => {
  const { dom, w, run } = workspace();
  try {
    run(
      `var saved=0;drawer('Add channel',field('Name','name','')+field('Unit','unit',''),save(),()=>saved++);`,
    );
    const doc = w.document,
      form = doc.querySelector("form");
    doc.querySelector("[name=name]").value = "Power";
    doc.querySelector("[name=unit]").value = "kW";
    const submit = () =>
      form.dispatchEvent(
        new w.Event("submit", { bubbles: true, cancelable: true }),
      );
    submit();
    assert.equal(run("saved"), 0);
    assert.match(doc.querySelector(".stage-review").textContent, /Power/);
    submit();
    assert.equal(run("saved"), 1);
  } finally {
    dom.window.close();
  }
});
test("overview has chart first, the scorecard and compact actionable configuration status", () => {
  const { dom, run } = workspace();
  try {
    run(
      "communities[0].name='Community';state.community=0;communityMeasurementViews=()=>'<div>CHART</div>';healthSection=()=>'<div>HEALTH</div>';",
    );
    const html = run("overview()");
    assert.ok(html.indexOf("CHART") < html.indexOf("Scorecard"));
    assert.doesNotMatch(
      html,
      /Community sites|Linked channels|Power totals|overview-metrics/,
    );
    assert.doesNotMatch(html, /Calculations not connected|data needed|health-quiet/);
    // The scorecard asks the KPI module (still loading here); no example values stand in for it
    assert.match(html, /data-values="loading"/);
    assert.doesNotMatch(html, /107\.20|Reference/);
    assert.match(html, /data-action="edit-community-details"/);
    assert.match(html, /Community · Inventory details missing/);
  } finally {
    dom.window.close();
  }
});
test("editing keeps the target equipment and does not rewrite recurrence or unrelated metadata", async () => {
  const { dom, w, run } = workspace();
  try {
    run(
      `state.personId='manager';var assets=[{id:'charger',asset_type:'ev_charger',data:{name:'Home charger'}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[{event_id:'existing',asset_id:'charger',session_type:'ev_charging',title:'Morning commute',mode:'recurrent',recurrence:{freq:'WEEKLY'},starts_at:'2026-10-13T08:00:00Z',ends_at:'2026-10-13T17:00:00Z',timezone:'Europe/Lisbon',type_specific_data:{soc_at_departure:.8,soc_at_arrival:.2}}]};var writes=[];checkPermission=async()=>{};loadBackend=async()=>{};toast=()=>{};B.request=async(s,p,m,b)=>{if(p.endsWith('/access'))return {can_edit:true};if(p.includes('available-types'))return {session_types:['ev_charging']};writes.push({p,m,b});return {};};operationSchemas=async()=>({EVChargingSessionUpdate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},soc_at_departure:{type:'number'},soc_at_arrival:{anyOf:[{type:'number'},{type:'null'}]},vehicle_id:{type:'string'}}}});`,
    );
    await run("editSession('existing')");
    const doc = w.document;
    assert.equal(doc.querySelector('[data-flex-step="0"]').disabled, true);
    doc.querySelector('[data-field="soc_at_departure"]').value = "90";
    doc.querySelector('[data-field="soc_at_arrival"]').value = "";
    const submit = () =>
      doc
        .querySelector("form")
        .dispatchEvent(
          new w.Event("submit", { bubbles: true, cancelable: true }),
        );
    submit();
    submit();
    await new Promise(setImmediate);
    assert.equal(run("writes[0].m"), "PATCH");
    assert.equal(
      run("writes[0].p"),
      "/api/flexibility-events/ev-charging/existing",
    );
    assert.deepEqual(JSON.parse(run("JSON.stringify(writes[0].b)")), {
      soc_at_departure: 0.9,
      soc_at_arrival: null,
    });
  } finally {
    dom.window.close();
  }
});
test("calendar requests only scoped equipment and site navigation clears the prior operation view", async () => {
  const { dom, w, run } = workspace();
  try {
    run(
      `render=()=>{};state.personId='manager';sessionAssets=()=>[{id:'mine',asset_type:'appliance',data:{name:'Washer'}}];B.request=async(s,p,m,b)=>({occurrences:connection.raw.events.filter(e=>b.asset_ids.includes(e.asset_id)).map(e=>({...e,resolution:'eligible',occurrence_id:e.event_id})),predictions:[]});connection.raw={assets:[],events:[{event_id:'a',asset_id:'mine',title:'My request',session_type:'appliance',starts_at:'2026-10-13T10:00:00',ends_at:'2026-10-13T12:00:00',type_specific_data:{duration_minutes:60}},{event_id:'b',asset_id:'other',title:'Private request',session_type:'appliance',starts_at:'2026-10-13T10:00:00',ends_at:'2026-10-13T12:00:00',type_specific_data:{duration_minutes:60}}]};FlexCalendar.month=new Date(2026,9,1);FlexCalendar.day='2026-10-13';`,
    );
    run("sessionsView()");
    await new Promise(setImmediate);
    const html = run("sessionsView()");
    w.document.getElementById('app').innerHTML=html;
    const passed=JSON.parse(w.document.querySelector('[data-flex-calendar]').dataset.flexEquipment);
    assert.deepEqual(passed.map(a=>a.id),['mine']);
    assert.doesNotMatch(html, /Private request/);
    run(
      `render=()=>{};state.operationsPage='sessions';state.inventory='vehicles';app.innerHTML='<table><tbody><tr data-site="mine"><td>Home</td></tr></tbody></table>';`,
    );
    w.document.querySelector("td").click();
    assert.equal(run("state.site"), "mine");
    assert.equal(run("state.operationsPage"), null);
    assert.equal(run("state.inventory"), "sites");
  } finally {
    dom.window.close();
  }
});
test('recurring request saves the chosen weekdays and count; predictions cannot be edited', async()=>{
 const {dom,w,run}=workspace();try{
 run(`state.personId='manager';var assets=[{id:'charger',asset_type:'ev_charger',data:{name:'Charger'}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[]};var writes=[];checkPermission=async()=>{};loadBackend=async()=>{};toast=()=>{};B.request=async(s,p,m,b)=>{if(p.endsWith('/access'))return {can_edit:true};if(p.includes('available-types'))return {session_types:['ev_charging']};writes.push(b);return {};};operationSchemas=async()=>({EVChargingSessionCreate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},soc_at_departure:{type:'number',minimum:0,maximum:1}}}});`);
 await run('editSession(null,"charger")');const doc=w.document;const repeat=doc.querySelector('[data-repeat]');repeat.value='WEEKLY';repeat.dispatchEvent(new w.Event('change',{bubbles:true}));doc.querySelector('[data-repeat-day="MO"]').checked=true;doc.querySelector('[data-repeat-day="WE"]').checked=true;doc.querySelector('[data-repeat-count]').value='8';const slider=doc.querySelector('[type=range]');slider.value='75';slider.dispatchEvent(new w.Event('input',{bubbles:true}));const submit=()=>doc.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));submit();submit();await new Promise(setImmediate);
 assert.equal(run('writes[0].mode'),'recurrent');assert.equal(run('writes[0].soc_at_departure'),.75);assert.deepEqual(JSON.parse(run('JSON.stringify(writes[0].recurrence)')),{freq:'WEEKLY',interval:1,count:8,by_day:'MO,WE'});
 run(`connection.raw.events=[{event_id:'forecast',asset_id:'charger',mode:'forecast'}]`);await run('editSession("forecast")');assert.equal(doc.querySelector('[role=dialog]'),null);await run('cancelSession("forecast")');assert.equal(doc.querySelector('[role=dialog]'),null);
 }finally{dom.window.close();}
});
test('settings sections retain hidden values and reveal an invalid field before saving',async()=>{
 const {dom,w,run}=workspace();try{
 run(`var saved=[];toast=()=>{};saveRemote=async fn=>fn();B.request=async(s,p,m,b)=>saved.push(b);operationSchemas=async()=>({DemoUpdate:{type:'object',properties:{name:{type:'string'},max_charging_power:{type:'number',minimum:0}}}});`);
 await run(`structuredEditor({title:'Equipment settings',schema:'DemoUpdate',value:{name:'Battery',max_charging_power:5},method:'PATCH',path:'/test'})`);
 const doc=w.document;assert.equal(doc.querySelectorAll('.settings-section').length,2);doc.querySelector('[data-field=name]').value='Home battery';doc.querySelector('[data-field=max_charging_power]').value='-1';const submit=()=>doc.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));submit();assert.equal(run('saved.length'),0);assert.equal(doc.querySelector('[data-field=max_charging_power]').closest('section').hidden,false);doc.querySelector('[data-field=max_charging_power]').value='6';submit();await new Promise(setImmediate);assert.deepEqual(JSON.parse(run('JSON.stringify(saved[0])')),{name:'Home battery',max_charging_power:6});
 }finally{dom.window.close();}
});
test('visual site choices update the API fields and clear incompatible subtypes',async()=>{
 const {dom,w,run}=workspace();try{
 run(`operationSchemas=async()=>({SiteUpdate:{type:'object',properties:{name:{type:'string'},site_type:{type:'string'},subtype:{type:'string'}}}});`);
 await run(`structuredEditor({title:'Site settings',schema:'SiteUpdate',method:'PUT',path:'/sites/one',value:{name:'Home',site_type:'residential',subtype:'apartment'},choices:{site_type:[['residential','Residential'],['commercial','Commercial']],subtype:[['apartment','Apartment']]},onReady:node=>node.querySelector('[data-field=site_type]').addEventListener('change',()=>{node.querySelector('[data-field=subtype]').replaceChildren(new Option('Not set',''),new Option('Office','office'));})})`);
 const doc=w.document;const choose=(group,name)=>[...doc.querySelector(`[aria-label="${group}"]`).querySelectorAll('button')].find(b=>b.textContent===name).click();
 choose('Site type choices','Commercial');assert.equal(doc.querySelector('[data-field=site_type]').value,'commercial');assert.equal(doc.querySelector('[data-field=subtype]').value,'');assert.equal(doc.querySelector('[aria-label="Site subtype choices"]').textContent.includes('Apartment'),false);choose('Site subtype choices','Office');assert.equal(doc.querySelector('[data-field=subtype]').value,'office');
 }finally{dom.window.close();}
});

test('equipment technical details preserve zero and false, distinguish site phases, and report actual missing configuration',()=>{
 const {dom,run}=workspace();try{
 run(`state.personId='manager';var a={assetType:'grid_meter',name:'Meter',sourcePayload:{meter_role:'main',bidirectional:false,max_current_a:0,manufacturer:{name:'Maker',country:'PT'},electrical_connection_type:'three_phase',phase_connection:{phases:['L1','L2','L3']}},channels:[]};var s={sourcePayload:{grid_connection:{phase_type:'three_phase'}}};`);
 const html=run('equipmentDetails(a,s)+configurationNotice(equipmentConfiguration(a),a.name)');
 assert.match(html,/Site connection phases/);assert.match(html,/three phase/);assert.match(html,/Maker · PT/);assert.match(html,/L1 · L2 · L3/);assert.doesNotMatch(html,/\[object Object\]/);assert.match(html,/>No</);assert.match(html,/>0(?:\.0)? <small>A/);
 assert.match(html,/Configure measurement or control channels/);
 assert.match(html,/See Deployment for live readings and service status/);
 assert.doesNotMatch(html,/No missing|Equipment online/);
 }finally{dom.window.close();}
});

test('grid meter shows missing electrical details explicitly and header actions have accessible names',()=>{
 const {dom,run}=workspace();try{
 const html=run(`equipmentDetails({assetType:'grid_meter',sourcePayload:{lifecycle_status:'installed'}},{sourcePayload:{}})`);
 assert.match(html,/Electrical connection/);assert.match(html,/Connected phases/);assert.match(html,/Not set/);assert.doesNotMatch(html,/three phase/);
 const button=run(`identityIcon('Edit site','edit-site')`);assert.match(button,/aria-label="Edit site"/);assert.doesNotMatch(button,/>Edit site</);
 }finally{dom.window.close();}
});
const SCORECARD={community:'demflex',scope:'community',period:{start:'2026-11-19T00:00:00+00:00',end:'2026-11-26T00:00:00+00:00',days:7},
 coverage:{hours_expected:168,hours_with_data:160,houses_total:35,houses_reporting:24,updated_at:'2026-11-26T04:12:00+00:00'},
 bau:{days_expected:7,days_with_bau:5,houses_simulated:7},
 kpis:{EnergyCostKPI:{value:107.2,unit:'€',bau:{real:30,bau:34,delta_pct:-11.76,windows:120}},
  SelfSufficiencyRateKPI:{value:62,unit:'%',bau:{real:60,bau:58,delta_pct:3.45,windows:120}},
  SolarSelfConsumptionRateKPI:{value:78,unit:'%',bau:null},
  PeakDemandKPI:{value:18.6,unit:'kW',bau:{real:5,bau:4.8,delta_pct:4.17,windows:120}},
  ChargingSuccessRateKPI:{value:99,unit:'%',sessions:12,bau:null},ChargingOptimizationRateKPI:{value:null,unit:'%',bau:null},
  GiniBenefitsKPI:{value:0.31,unit:'0–1',bau:null},BatteryThroughputKPI:{value:170,unit:'kWh',bau:{real:170,bau:200,delta_pct:-15}}}};
test('the scorecard shows measured KPIs, the change against the BAU and how complete they are',async()=>{
 const {dom,run}=workspace();try{
 run(`communities[0].recId='rec-1';state.community=0;var asked=[];B.request=(service,path)=>{asked.push(service+' '+path);return Promise.resolve(${JSON.stringify(SCORECARD)});};render=()=>{};`);
 assert.match(run('energyIndicators()'),/Loading the KPIs/);
 await run('Promise.resolve().then(()=>{}).then(()=>{})');
 const html=run('energyIndicators()');
 assert.deepEqual(JSON.parse(run('JSON.stringify(asked)')),['community /api/recs/rec-1/kpi-scorecard?days=7']);
 assert.match(html,/data-values="measured"/);assert.match(html,/107\.20/);
 assert.match(html,/24 of 35 houses reporting/);assert.match(html,/data for 160 of 168 hours/);assert.match(html,/BAU on 7 houses, 5 of 7 days/);
 // A difference against the BAU, signed and never judged better or worse; no BAU: said so
 assert.match(html,/−11\.8% vs BAU/);assert.match(html,/\+4\.2% vs BAU/);assert.match(html,/No BAU comparison yet/);
 assert.doesNotMatch(html,/is-improved|is-worse/);
 assert.match(html,/On the simulated houses: 30\.00 vs BAU 34\.00/);
 assert.match(html,/Fairness/);assert.match(html,/Benefit inequality/);
 // A KPI without a value in the period shows a dash; KPIs with no data source are not on the card
 assert.match(html,/Within target tolerance<\/dt><dd>—/);assert.match(html,/No value in this period/);
 assert.doesNotMatch(html,/Departure shortfall|V2G/);
 }finally{dom.window.close();}
});
test("the community overview keeps the full KPI list open when the period changes", async () => {
  const { dom, w, run } = workspace();
  try {
    run(`communities[0].recId='rec-1';state.community=0;
      B.request=()=>Promise.resolve(${JSON.stringify({ ...SCORECARD, bau: null })});
      app.innerHTML=energyIndicators('community', true);`);
    const doc = w.document;
    await Promise.resolve();
    await new Promise(setImmediate);
    const details = () => doc.getElementById("community-kpi-details");
    const toggle = () => doc.querySelector("[data-kpi-expand]");
    assert.equal(details().hidden, true);
    assert.equal(toggle().textContent, "All KPIs");
    const readings = doc.querySelector(".energy-indicator-row");
    assert.deepEqual([...readings.querySelectorAll(".scorecard-delta-arrow")].map(el => el.textContent), ["↓", "↑", "↑"]);
    assert.match(readings.querySelector(".is-down").title, /Down 11\.8% compared with BAU/);
    assert.match([...readings.querySelectorAll(".is-up")].at(-1).title, /Up 4\.2% compared with BAU/);
    assert.ok([...readings.querySelectorAll(".scorecard-delta [aria-hidden]")].every(el => !el.textContent.includes("BAU")));
    assert.doesNotMatch(doc.querySelector(".energy-indicators").textContent, /no BAU comparison yet/i);

    toggle().click();
    assert.equal(toggle().getAttribute("aria-expanded"), "true");
    assert.equal(details().hidden, false);
    assert.equal(details().querySelectorAll("dt").length, 12);
    const row = label => [...details().querySelectorAll("dt")].find(el => el.textContent === label).nextElementSibling;
    assert.match(row("Minimum service met").textContent, /99\.0/);
    assert.match(row("Solar generation").querySelector(".is-unavailable").title, /No BAU comparison/);
    assert.match(row("Battery throughput").querySelector(".is-down").title, /Down 15\.0% compared with BAU/);

    doc.querySelector('[data-kpi-days="30"]').click();
    await new Promise(setImmediate);
    assert.equal(doc.querySelector('[data-kpi-days="30"]').getAttribute("aria-pressed"), "true");
    assert.equal(details().hidden, false);
    assert.equal(toggle().textContent, "Key KPIs");
    toggle().click();
    assert.equal(details().hidden, true);
    assert.equal(toggle().getAttribute("aria-expanded"), "false");
  } finally {
    dom.window.close();
  }
});
test('a period still being completed shows no values until it is, then the final ones',async()=>{
 const {dom,run}=workspace();try{
 run(`communities[0].recId='rec-1';state.community=0;B.request=()=>Promise.resolve(Object.assign(${JSON.stringify(SCORECARD)},{backfill:{pending_days:3,running:true}}));render=()=>{};`);
 run('energyIndicators()');await run('Promise.resolve().then(()=>{}).then(()=>{})');
 const computing=run('energyIndicators()');
 assert.match(computing,/data-values="computing"/);assert.match(computing,/3 of 7 days still to calculate/);
 assert.doesNotMatch(computing,/107\.20|vs BAU/);
 // Asked again after the short retry, now complete: the values appear
 run(`for (const e of kpiScorecards.values()) e.at-=KPI_SCORECARD_BACKFILL_RETRY+1;B.request=()=>Promise.resolve(Object.assign(${JSON.stringify(SCORECARD)},{backfill:{pending_days:0,running:false}}));`);
 run('energyIndicators()');await run('Promise.resolve().then(()=>{}).then(()=>{})');
 assert.match(run('energyIndicators()'),/107\.20/);
 }finally{dom.window.close();}
});
test('a visible scorecard recovers from a transient failure without a click', async () => {
  const { dom, w, run } = workspace();
  try {
    let retry;
    w.setTimeout = (cb, ms) => { if (ms === 5000) retry = cb; };
    run(`communities[0].recId='rec-1';state.community=0;var reads=0;
      B.request=()=>++reads===1?Promise.reject(Object.assign(new Error(),{status:503})):Promise.resolve(${JSON.stringify(SCORECARD)});
      app.innerHTML=energyIndicators();`);
    await new Promise(setImmediate);
    assert.ok(w.document.querySelector('[data-values="error"]'));
    retry();
    await new Promise(setImmediate);
    assert.equal(run('reads'), 2);
    assert.match(w.document.querySelector('[data-kpi-scorecard]').textContent, /107\.20/);
  } finally { dom.window.close(); }
});
test('a house asks for its own scorecard, and a missing Community route is not an error',async()=>{
 const {dom,run}=workspace();try{
 run(`communities[0].recId='rec-1';state.community=0;var asked=[];B.request=(service,path)=>{asked.push(path);return Promise.reject(Object.assign(new Error('community: Not Found'),{status:404}));};render=()=>{};`);
 run(`energyIndicators("site",true,{id:'local',backendId:'site-27'})`);
 await run('Promise.resolve().then(()=>{}).then(()=>{})');
 const html=run(`energyIndicators("site",true,{id:'local',backendId:'site-27'})`);
 assert.equal(run('asked[0]'),'/api/recs/rec-1/kpi-scorecard?days=7&site_id=site-27');
 assert.match(html,/KPIs are not available for this house yet/);assert.doesNotMatch(html,/role="alert"/);
 }finally{dom.window.close();}
});
test('personal site navigation excludes other households and equipment',()=>{
 const {dom,run}=workspace();try{
 run(`people.push({id:'resident-test',role:'prosumer',name:'Resident'});state.personId='resident-test';state.community=0;state.site='mine';communities[0].recId='rec';availableSites=()=>[{id:'mine',rec_id:'rec',name:'My home',assets:[{id:'my-meter',name:'My meter',channels:[],icon:'bolt'},{id:'private-meter',name:'Private meter',channels:[]}]}];availableAssets=()=>[{id:'my-meter'}];`);
 const html=run('tree()');assert.match(html,/My meter/);assert.doesNotMatch(html,/Private meter/);
 }finally{dom.window.close();}
});
test('configuration completeness never asserts live readings or working control',()=>{
 const {dom,run}=workspace();try{
 const html=run(`siteOperationalSummary({assets:[{assetType:'generic_device',specification:{device_category:'other'},channels:[{capability_type:'sensor',simulation_binding:{},unit:'kW',value_semantics:'instantaneous',sampling_interval_seconds:15}]}]})`);
 assert.match(html,/Complete/);assert.match(html,/Simulated source/);assert.match(html,/Physical collection not confirmed/);assert.match(html,/Control<\/span><strong>Not confirmed/);
 }finally{dom.window.close();}
});
test('inventory keeps warnings for measurements without an enabled replacement',()=>{
 const {dom,run}=workspace();try{
 const result=JSON.parse(run(`JSON.stringify(equipmentConfiguration({
  assetType:'grid_meter',specification:{meter_role:'main'},channels:[
   {name:'grid_import_energy',capability_type:'sensor',enabled:false,tag:'100'},
   {name:'grid_export_energy',capability_type:'sensor',enabled:false,tag:'101'},
   {name:'Total grid import',enabled:true,capability_type:'sensor',unit:'kWh',value_semantics:'interval',
    collection:{role:'input',parameter_type_id:'energy_in_total',source_binding:{connection_id:'broker',match_key:'total'},
      temporal_behavior:{periodicity:{value:60,unit:'seconds'}}}}
  ]
 }))`));
 assert.equal(result.tone,'partial');
 assert.deepEqual(result.missing.map(message=>message.split(':')[0]),['grid_export_energy']);
 }finally{dom.window.close();}
});

function managementSetup(run) {
  run(`state.personId='manager'; state.community=0; state.site=null;
    communities[0].recId='rec-1'; communities[0].sourcePayload={name:'Community',action_interval_seconds:15,localization:{name:'Porto',latitude:41,longitude:-8}};
    communities[0].sites=[{id:'home-1',name:'Home',type:'residential',assets:[],sourcePayload:{reference_contracts:[]}}];
    var writes=[];checkPermission=async()=>{};loadBackend=async()=>{};toast=()=>{};
    B.request=async(s,p,m,b)=>{writes.push({s,p,m,b});return {id:'resident-1'};};`);
}
function formSubmit(w){w.document.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));}
test('finishing the inventory review refresh leaves the active measurement chart mounted', () => {
 const {dom,w,run}=workspace();try{
  managementSetup(run);
  run(`connection.loading=false;state.loggedIn=true;state.page='overview';
    app.innerHTML=communityNotice()+'<div data-community-sensors="rec-1"><div aria-label="Measurement chart"></div></div>';`);
  const chart=w.document.querySelector('[aria-label="Measurement chart"]');
  run(`configurationWork.rows=[{rec_id:'rec-1',site_id:'home-1',status:'pending'}];updateInventoryReviewIndicators(true);`);
  assert.equal(w.document.querySelector('[aria-label="Measurement chart"]'),chart);
  assert.match(w.document.querySelector('[data-inventory-notice] summary').getAttribute('aria-label'),/1 inventory change to review/);
 }finally{dom.window.close();}
});
test('site navigation shows reporting independently of inventory reviews and keeps the Percepta decision', async () => {
 const {dom,w,run}=workspace();try{
  managementSetup(run);
  run(`state.page='sites';state.site='home-1';state.tab='deployment';`);
  assert.match(run('tree()'),/Home/);
  assert.match(run('tree()'),/Checking readings/);
  run(`state.tab='assets';B.request=async()=>[{id:'review',rec_id:'rec-1',site_id:'home-1',resource_name:'Home',reason:'site_created',created_at:'2026-10-16T12:00:00Z',status:'pending',resolutions:{percepta:{note:'Applied configuration verified',actor:'Reviewer',resolved_at:'2026-11-11T20:00:00Z'}}}];`);
  run(`reportingByScope.set('rec-1',{sites:new Map([['home-1',{equipment:[{state:'gaps'}]}]])});`);
  assert.match(run('tree()'),/data-tone="gaps".*reading gaps in the last hour/);
  await run('showConfigurationWork()');
  assert.match(run('tree()'),/data-tone="review".*1 inventory change awaiting review/);
  assert.match(run(`configurationNotice(siteConfiguration(chosen()),chosen().name,'','',pendingInventoryReviews(chosen().id))`),/Review changes/);
  assert.match(w.document.querySelector('.configuration-work-list').textContent,/Percepta reviewed.*Applied configuration verified/s);
  assert.equal(w.document.querySelector('[data-review-target="percepta"]'),null);
  assert.ok(w.document.querySelector('[data-review-target="algorithm"]'));
 }finally{dom.window.close();}
});
test('comparison contract wizard preserves existing components and history', async () => {
 const {dom,w,run}=workspace();try{
  managementSetup(run);
  run(`chosen().sourcePayload.reference_contracts=[{id:'old',valid_from:'2025-01-01',valid_until:'2026-01-01'},
   {id:'current',name:'Retail',version:2,valid_from:'2026-01-01',tariff_option:'single',components:[
   {code:'energy',flow:'grid_import',category:'energy',unit:'EUR/kWh',price:{kind:'fixed',value:'0.21'}},
   {code:'tax',flow:'standing',category:'tax',unit:'EUR/day',price:{kind:'fixed',value:'0.03'}},
   {code:'network',flow:'grid_import',category:'network_access',unit:'EUR/kWh',price:{kind:'fixed',value:'0.02'}}]}];`);
  await run("contractEditor('reference')");formSubmit(w);
  w.document.querySelector('[name=energy]').value='0.25';w.document.querySelector('[name=power]').value='6.9';formSubmit(w);formSubmit(w);
  assert.equal(run('writes.length'),0);formSubmit(w);await new Promise(setImmediate);
  const patch=JSON.parse(run('JSON.stringify(writes[0].b)'));
  assert.equal(patch.reference_contracts.length,2);assert.equal(patch.reference_contracts[0].id,'old');
  const v=patch.reference_contracts[1];assert.equal(v.contracted_power_kva,6.9);
  assert.equal(v.components.find(c=>c.code==='energy').price.value,0.25);
  assert.equal(v.components.find(c=>c.code==='tax').category,'tax');
  assert.equal(v.components.find(c=>c.code==='network').price.value,'0.02');
 }finally{dom.window.close();}
});
test('community price stores channel binding and the 80 percent member sale rule',async()=>{
 const {dom,w,run}=workspace();try{
  managementSetup(run);run(`communityChannels=()=>[{backendId:'channel-price',capability_type:'sensor',canonical_unit:'EUR/kWh',siteName:'Home',assetName:'Meter',label:'Price'}];`);
  await run("contractEditor('community')");formSubmit(w);
  w.document.querySelector('[name=channel]').value='channel-price';formSubmit(w);formSubmit(w);await new Promise(setImmediate);
  const patch=JSON.parse(run('JSON.stringify(writes[0].b)'));
  assert.equal(patch.price_sources.community_price,'channel-price');
  const [buy,sell]=patch.community_contracts[0].components;
  assert.equal(buy.price.source,'community_price');assert.equal(sell.price.reference_component,buy.code);assert.equal(sell.price.multiplier,.8);
 }finally{dom.window.close();}
});
test('resident is created with ownership and retry does not duplicate an account',async()=>{
 const {dom,w,run}=workspace();try{
  managementSetup(run);run(`var failAccess=true;B.request=async(s,p,m,b)=>{writes.push({s,p,m,b});if(s==='access'&&failAccess){failAccess=false;throw Error('Offline');}return {id:'new-resident'};};editProfile();`);
  w.document.querySelector('[name=name]').value='New resident';w.document.querySelector('[name=email]').value='resident@example.org';
  formSubmit(w);w.document.querySelector('[name=home]').checked=true;formSubmit(w);formSubmit(w);
  assert.equal(run('writes.length'),0);formSubmit(w);await new Promise(setImmediate);
  assert.match(w.document.querySelector('[role=alert]').textContent,/Account created/);
  formSubmit(w);await new Promise(setImmediate);
  const calls=JSON.parse(run('JSON.stringify(writes)'));assert.equal(calls.filter(c=>c.s==='community').length,1);
  assert.equal(calls[0].b.site_accesses[0].site_id,'home-1');assert.equal(calls[0].b.site_accesses[0].relation,'owner');
  assert.equal(calls.filter(c=>c.s==='access').length,2);
 }finally{dom.window.close();}
});
test('configuration resolution sends only the selected change and requires a note',async()=>{
 const {dom,w,run}=workspace();try{
  managementSetup(run);run(`configurationWork.rows=[{id:'change-1',rec_id:'rec-1',resource_name:'Battery',reason:'equipment_created'}];resolveConfigurationWork('change-1','percepta');`);
  formSubmit(w);assert.equal(run('writes.length'),0);
  w.document.querySelector('[name=note]').value='Regenerated and reviewed v3';formSubmit(w);formSubmit(w);await new Promise(setImmediate);
  assert.equal(run('writes[0].p'),'/api/configuration-reviews/change-1/resolve');assert.equal(run('writes[0].b.target'),'percepta');
  assert.equal(run('writes[0].b.note'),'Regenerated and reviewed v3');
 }finally{dom.window.close();}
});
test('community wizard keeps the chosen cadence and converts displayed kW to the API unit',async()=>{
 const {dom,w,run}=workspace();try{
  managementSetup(run);run('editCommunitySimple()');formSubmit(w);formSubmit(w);
  w.document.querySelector('[name=import_limit]').value='25';formSubmit(w);
  const review=w.document.querySelector('.stage-review').textContent;
  assert.match(review,/15 s/);assert.doesNotMatch(review,/30 min/);
  formSubmit(w);await new Promise(setImmediate);
  assert.equal(run('writes[0].b.action_interval_seconds'),15);assert.equal(run('writes[0].b.power_limit_import.megawatts'),.025);
  assert.equal(run('writes[0].b.localization.latitude'),41);
 }finally{dom.window.close();}
});

test("departure slider is a single visible control and keeps arrival charge and vehicle independent", async () => {
 const {dom,w,run}=workspace();
 try {
 run(`state.personId='manager';var assets=[{id:'charger',asset_type:'ev_charger',data:{name:'Home charger'}},{id:'ev-one',asset_type:'ev',data:{name:'First EV'}},{id:'ev-two',asset_type:'ev',data:{name:'Second EV'}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[]};B.request=async()=>({session_types:['ev_charging']});operationSchemas=async()=>({EVChargingSessionCreate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},soc_at_departure:{type:'number',minimum:0,maximum:1},soc_at_arrival:{anyOf:[{type:'number'},{type:'null'}]},vehicle_id:{type:'string'}}}});`);
 await run("editSession(null,'charger','ev-two')");
 const doc=w.document,slider=doc.querySelector('input[type="range"]'),arrival=doc.querySelector('[data-field="soc_at_arrival"]'),vehicle=doc.querySelector('[data-field="vehicle_id"]');
 assert.equal(vehicle.value,'ev-two','Vehicle detail preselects the requested EV even when it is not first');
 arrival.value='25';vehicle.value='ev-two';slider.value='90';slider.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(doc.querySelector('[data-field="soc_at_departure"]').value,'90');assert.equal(arrival.value,'25');assert.equal(vehicle.value,'ev-two');assert.equal(vehicle.querySelectorAll('option[value^="ev-"]').length,2);
 assert.equal(doc.querySelector('.charge-exact').hidden,true);assert.equal(slider.getAttribute('aria-label'),'Minimum departure charge');assert.equal(doc.querySelector('[data-charge-label]').textContent,'90%');
 }finally{dom.window.close();}
});

test('pump asks for total hours and minutes, rejects oversized windows and never sends flow',async()=>{
 const {dom,w,run}=workspace();try{
  run(`state.personId='manager';var assets=[{id:'pump',asset_type:'water_pump',data:{name:'Pool pump'}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[]};var writes=[];checkPermission=async()=>{};loadBackend=async()=>{};toast=()=>{};B.request=async(s,p,m,b)=>{if(p.endsWith('/access'))return {can_edit:true};if(p.includes('available-types'))return {session_types:['water_pump']};writes.push({p,b});return {};};operationSchemas=async()=>({WaterPumpSessionCreate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},duration_minutes:{type:'integer',minimum:1},setpoint:{type:'number'}}}});`);
  await run("editSession(null,'pump')");const doc=w.document;
  doc.querySelector('[data-field=starts_at]').value='2026-10-22T08:00';doc.querySelector('[data-field=ends_at]').value='2026-10-22T12:00';
  const hours=doc.querySelector('[data-runtime-hours]'),mins=doc.querySelector('[data-runtime-minutes]');
  hours.value='5';mins.value='15';hours.dispatchEvent(new w.Event('input',{bubbles:true}));formSubmit(w);
  assert.match(doc.querySelector('[role=alert]').textContent,/running time must fit/);assert.equal(run('writes.length'),0);
  hours.value='2';hours.dispatchEvent(new w.Event('input',{bubbles:true}));formSubmit(w);
  assert.match(doc.querySelector('[data-flex-review]').textContent,/2 h 15 min total running time/);assert.equal(doc.querySelector('[data-field=setpoint]'),null);
  formSubmit(w);await new Promise(setImmediate);assert.equal(run('writes[0].b.duration_minutes'),135);assert.equal(run('writes[0].b.setpoint'),undefined);
 }finally{dom.window.close();}
});

test('appliance without configured cycles cannot create a request and links to equipment setup',async()=>{
 const {dom,w,run}=workspace();try{
  run(`state.personId='manager';var assets=[{id:'washer',asset_type:'appliance',data:{name:'Washer',power_profiles:[]}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[]};var writes=[];B.request=async()=>({session_types:['appliance']});operationSchemas=async()=>({ApplianceSessionCreate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},selected_power_profile:{type:'string'}}}});var configured=null;editEquipment=async id=>configured=id;`);
  await run("editSession(null,'washer')");formSubmit(w);assert.equal(run('writes.length'),0);assert.equal(w.document.querySelector('[data-flex-panel="2"]').hidden,true);
  const setup=[...w.document.querySelectorAll('button')].find(n=>n.textContent==='Set up equipment cycles');assert.ok(setup);setup.click();assert.equal(run('configured'),'washer');
 }finally{dom.window.close();}
});

test('chosen machine cycle must fit the window before reviewing',async()=>{
 const {dom,w,run}=workspace();try{
  run(`state.personId='manager';var assets=[{id:'washer',asset_type:'appliance',data:{name:'Washer',power_profiles:[{id:'long',name:'Long wash',duration_minutes:180}]}}];sessionAssets=()=>assets;for(const a of assets)connection.permissions.set(permissionKey('asset',a.id,'request'),true);connection.raw={assets,events:[]};B.request=async()=>({session_types:['appliance']});operationSchemas=async()=>({ApplianceSessionCreate:{type:'object',properties:{starts_at:{type:'string',format:'date-time'},ends_at:{type:'string',format:'date-time'},selected_power_profile:{type:'string'}}}});`);
  await run("editSession(null,'washer')");const doc=w.document;doc.querySelector('[data-field=starts_at]').value='2026-10-22T08:00';doc.querySelector('[data-field=ends_at]').value='2026-10-22T10:00';doc.querySelector('[data-field=selected_power_profile]').value='long';formSubmit(w);
  assert.match(doc.querySelector('[role=alert]').textContent,/selected cycle needs to fit/);assert.equal(doc.querySelector('[data-flex-panel="2"]').hidden,true);
 }finally{dom.window.close();}
});


test('manager sees requests but only an author with current access gets edit actions',()=>{
 const {dom,run}=workspace();try{
  run(`state.personId='manager';var assets=[{id:'washer',asset_type:'appliance',data:{name:'Laundry'}}];connection.raw={assets,events:[]};var request={event_id:'r',occurrence_id:'r@time',asset_id:'washer',created_by:'resident',status:'active',revision:2,title:'Laundry',starts_at:'2026-10-23T18:00:00Z',ends_at:'2026-10-23T22:00:00Z',session_type:'appliance',type_specific_data:{duration_minutes:90},resolution:'eligible'};`);
  assert.doesNotMatch(run('flexRow(request)'),/data-flex-occ-edit/);
  run("connection.permissions.set(permissionKey('asset','washer','request'),true)");
  assert.doesNotMatch(run('flexRow(request)'),/data-flex-occ-edit/,'own access does not permit editing another author');
  run("request.created_by='manager'");assert.match(run('flexRow(request)'),/data-flex-occ-edit/);
  run('connection.permissions.clear()');assert.doesNotMatch(run('flexRow(request)'),/data-flex-occ-cancel/);
 }finally{dom.window.close();}
});

test('request details show live sharing, revisions and pending consumer delivery without claiming execution',async()=>{
 const {dom,w,run}=workspace();try{
  run(`connection.raw={events:[{event_id:'r',title:'Evening charge'}]};B.request=async(s,p)=>p.endsWith('/access')?{author_name:'Ana',can_edit:false,revision:3,readers:[{name:'Ana',is_author:true},{name:'REC manager'}],sharing:'Inherited from equipment access'}:p.endsWith('/revisions')?[{revision:3,recorded_at:'2026-10-23T10:00:00Z',snapshot:{status:'cancelled'}}]:{changes:[{deliveries:[{state:'pending'}]}]};`);
  await run("flexRequestDetails('r')");const text=w.document.querySelector('[role=dialog]').textContent;
  assert.match(text,/Ana/);assert.match(text,/REC manager/);assert.match(text,/revision 3/);assert.match(text,/Waiting for 1 consumer/);assert.match(text,/does not confirm a physical action/);assert.match(text,/Read only/);
 }finally{dom.window.close();}
});

test('stale permission is rechecked before opening another author request',async()=>{
 const {dom,w,run}=workspace();try{
  run(`connection.raw={events:[{event_id:'r',asset_id:'washer',created_by:'manager'}]};B.request=async()=>({can_edit:false});`);
  await assert.rejects(run("editSession('r')"),/Only the author/);
  assert.equal(w.document.querySelector('[role=dialog]'),null);
 }finally{dom.window.close();}
});

test('cancelled request history remains accessible and respects equipment scope and filter',()=>{
 const {dom,w,run}=workspace();try{
  run(`sessionAssets=()=>[{id:'washer'}];equipmentRecord=()=>({data:{name:'Washer'}});connection.raw={events:[{event_id:'a',asset_id:'washer',title:'Cancelled wash',status:'cancelled',revision:3},{event_id:'b',asset_id:'other',title:'Other home',status:'active',revision:1}]};flexRequestHistory();`);
  let text=w.document.querySelector('[role=dialog]').textContent;
  assert.match(text,/Cancelled wash/);assert.match(text,/cancelled/);assert.match(text,/revision 3/);assert.doesNotMatch(text,/Other home/);
  run("FlexPlan.asset='other';flexRequestHistory()");
  assert.match(w.document.querySelector('[role=dialog]').textContent,/No saved requests/);
 }finally{dom.window.close();}
});

test('site editor submits its opening version, hides metadata and keeps a conflicting draft',async()=>{
 const {dom,w,run}=workspace();try{
  run(`var original={name:'Old home',version:'a'.repeat(64)};var writes=[];var reloads=0;checkPermission=async()=>{};loadBackend=async()=>{reloads++;};toast=()=>{};operationSchemas=async()=>({SiteUpdate:{type:'object',properties:{name:{type:'string'},expected_version:{type:'string'}}}});B.request=async(s,p,m,b)=>{writes.push(b);throw Object.assign(Error('Stale'),{status:409,code:'resource.version_conflict'});};`);
  await run(`structuredEditor({title:'Site settings',schema:'SiteUpdate',value:original,method:'PUT',path:'/api/sites/home'})`);
  assert.equal(w.document.querySelector('[data-field="expected_version"]'),null);
  run(`original.version='b'.repeat(64)`);
  const form=w.document.querySelector('#overlay form'),name=form.querySelector('[data-field="name"]');name.value='My unsaved home';
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(setImmediate);
  assert.equal(run('writes[0].expected_version'),'a'.repeat(64));assert.equal(run('writes[0].name'),'My unsaved home');assert.equal(name.value,'My unsaved home');assert.equal(form.querySelector('[type="submit"]').disabled,true);
  assert.match(form.textContent,/Your edits are still here/);form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(setImmediate);assert.equal(run('writes.length'),1);assert.equal(run('reloads'),0);
  [...form.querySelectorAll('button')].find(b=>b.textContent==='Discard edits and reload').click();await new Promise(setImmediate);assert.equal(run('reloads'),1);assert.equal(w.document.querySelector('#overlay form'),null);
 }finally{dom.window.close();}
});
test('equipment settings use the envelope version and creation sends no version',async()=>{
 const {dom,run}=workspace();try{
  run(`connection.raw={assets:[{id:'battery',asset_type:'battery',version:'c'.repeat(64),data:{name:'Storage'}}]};var options;structuredEditor=async o=>{options=o;};`);
  await run(`editEquipment('battery')`);assert.equal(run('options.value.version'),'c'.repeat(64));assert.equal(run('options.path'),'/api/assets/batteries/battery');
 }finally{dom.window.close();}
});

test('legacy channel editor forwards each channel version and reports partial conflict',async()=>{
 const {dom,w,run}=workspace();try{
  run(`var channels=[{backendId:'one',name:'Power',version:'a'.repeat(64),capability_type:'sensor'},{backendId:'two',name:'Charge',version:'b'.repeat(64),capability_type:'sensor'}];currentAssets=()=>[{id:'asset',backendId:'asset',name:'Battery',channels}];channelForm=()=>'';M.validation=()=>null;M.payload=c=>({name:c.name});checkPermission=async()=>{};loadBackend=async()=>{};toast=()=>{};var writes=[];B.request=async(s,p,m,b)=>{writes.push(b);if(writes.length===2)throw Object.assign(Error('Stale'),{status:409});return {};};inspectAsset('asset');`);
  const form=w.document.querySelector('#overlay form');form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(setImmediate);
  assert.equal(run('writes[0].expected_version'),'a'.repeat(64));assert.equal(run('writes[1].expected_version'),'b'.repeat(64));assert.match(form.textContent,/1 of 2 channels saved/);assert.equal(form.querySelector('[type="submit"]').disabled,true);
 }finally{dom.window.close();}
});

test('older channel references remain inspectable without overriding active sensor status', () => {
 const {dom,run}=workspace();try{
  managementSetup(run);
  run(`state.page='sites';state.site='home-1';
   reportingByScope.set('rec-1',{sites:new Map([['home-1',{equipment:[
    {name:'PV',state:'reporting',channels:1,legacy_channels:1},
    {name:'Old meter',state:'unknown',channels:0,legacy_channels:1}
   ]}]])});`);
  assert.equal(run("siteReportingState('home-1').tone"),'reporting');
  assert.match(run("reportingDetails(siteReportingState('home-1'),'home-1')"),/2 older archive channels.*Old meter/);
  run("reportingByScope.get('rec-1').sites.get('home-1').equipment[0].state='missing'");
  assert.equal(run("siteReportingState('home-1').tone"),'missing');
 }finally{dom.window.close();}
});

test('pending Shelly updates stay distinct from missing readings and internal gaps', () => {
 const {dom,run}=workspace();try{
  managementSetup(run);
  run(`state.page='sites';state.site='home-1';
   reportingByScope.set('rec-1',{sites:new Map([['home-1',{equipment:[
    {name:'Meter',state:'unknown',channels:2,awaiting_channels:2}
   ]}]])});`);
  assert.equal(run("siteReportingState('home-1').tone"),'unknown');
  assert.match(run("siteReportingState('home-1').label"),/Waiting.*Shelly Cloud/);
  assert.match(run("reportingDetails(siteReportingState('home-1'),'home-1')"),/12 minutes/);
  run("reportingByScope.get('rec-1').sites.get('home-1').equipment.push({name:'PV',state:'gaps',channels:1})");
  assert.equal(run("siteReportingState('home-1').tone"),'gaps');
  run("reportingByScope.get('rec-1').sites.get('home-1').equipment[1].state='missing'");
  assert.equal(run("siteReportingState('home-1').tone"),'missing');
 }finally{dom.window.close();}
});
