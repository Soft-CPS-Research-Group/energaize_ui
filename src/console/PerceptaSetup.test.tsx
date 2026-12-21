import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeAll,expect,it,vi} from 'vitest';
import {PerceptaSetup} from './PerceptaSetup';
beforeAll(()=>{HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};});
afterEach(()=>vi.unstubAllGlobals());
function setup(initialSetup=false,failLaunch=false,community=false,equipment=false,configurationOnly=false,stored=false,currentCollector=false, planned: boolean | 'house'=false, deployActionLabel?: string){
 const channel={version:'a'.repeat(64),capability_id:'channel',name:'Total grid import',unit:'kWh',enabled:true,capability_type:'sensor',data_type:'float',collection:{parameter_type_id:'energy_in_total',role:'input',privacy:'private',necessary:true,source_binding:{connection_id:'connection',fetch_key:'meter',mapping_required:true}}};
 const total={...channel,capability_id:'total',name:'Community import',collection:{parameter_type_id:'energy_in_total',role:'community_output',privacy:'community',necessary:true}};
 const fetcher=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{const url=String(input);let data:unknown={};
  if(url.endsWith('/hosts'))data=[{id:'local',name:'Local collector',mode:'docker',allowed_images:['energaize/percepta:1','energaize/percepta:2'],...(planned?{percepta_collection_image:'energaize/percepta:1'}:{})}];
  else if(url.endsWith('/forecast-plan'))data={site_id:'site',lanes:[],ev_chargers:[]};
  else if(url.endsWith('/equipment-sources'))data=[];
  else if(url.endsWith('/equipment/asset/source'))data={asset_id:'asset',...JSON.parse(String(init?.body))};
  else if(url.endsWith('/connections')&&init?.method==='POST'){
   const body=JSON.parse(String(init.body));data={id:'new-source',provider:body.provider,name:body.name,site_id:body.site_id,settings:body.configuration};
  }
  else if(url.endsWith('/connector-types'))data=[
   {id:'cleanwatts_2',name:'Cleanwatts RabbitMQ',transport:'amqp',available:true,credentials:'optional',
     defaults:{host:'rabbit.example',port:5671,vhost:'iEnergy',queue_prefix:'isep_consumer_'}},{id:'softcps',name:'SoftCPS',transport:'http',available:true,credentials:'none',defaults:{data_path:'/assets/{entity_id}/observations?window_seconds={time_interval}'}},{id:'ren',name:'REN prices',transport:'http',available:true,credentials:'none',defaults:{}},{id:'omie',name:'OMIE day-ahead prices',transport:'scheduled',available:true,credentials:'none',defaults:{}},{id:'cleanwatts',name:'Cleanwatts HTTP',transport:'http',available:true,credentials:'required',defaults:{url:'https://operator-default.example',data_path:'/data/request/Instant?instantType=avg&tags='}},{id:'predictor',name:'Predictor forecasts',transport:'amqp',available:true,credentials:'optional',defaults:{host:'forecasts.example'}}];
  else if(url.endsWith('/launch'))data={instance_id:'instance',operation:{id:'operation',status:failLaunch?'failed':'succeeded',error:failLaunch?'Source unavailable':undefined}};
  else if(url.includes('/sites/site/signals'))data={capabilities:[]};
  else if(url.includes('/recs/rec/signals'))data={capabilities:[total]};
  else if(url.includes('/assets/asset/signals'))data={profile_id:'profile',asset_type:'grid_meter',capabilities:[channel,...(stored?[{...channel,capability_id:'history',name:'energy_out_l2',mongo_binding:{field:'history'},collection:null}]:[]),{...channel,capability_id:'actuator',name:'Set power',capability_type:'actuator',enabled:false,collection:null}]};
  else if(url.includes('/community-api/api/sites/site'))data={id:'site',name:'RH03',assigned_rec_id:'rec',external_references:[{system:'percepta-mongo',identifier:'living_lab/building_R-H-03'}]};
  else if(url.includes('/community-api/api/assets/'))data=[{id:'asset',data:{site_id:'site',name:'Grid meter'}}];
  else if(url.includes('/connections'))data=[{id:'connection',name:'Meter connection',provider:'softcps'},{id:'second',name:'Second source',provider:'softcps'},{id:'prices',name:'Market prices',provider:'ren'},{id:'shared',name:'Cleanwatts RabbitMQ · RH01 and RH02',provider:'cleanwatts_2'},{id:'foreign-forecast',name:'Predictor forecasts · RH01',provider:'predictor',settings:{exchange:'pred.R-H-01'}},{id:'foreign-vehicle',name:'Pulsecharge · RH01',provider:'pulsecharge',settings:{exchange:'building_R-H-01'}}];
  else if(url.split('?')[0].endsWith('/preview'))data={version:'123abc',channel_count:3,warnings:[],payload:{},executable:true,applied:false};
  else if(url.includes('/percepta/sites/site'))data={environment_key:'house',frequency_seconds:15,timezone:'UTC'};
  return new Response(JSON.stringify(data));
 });
 vi.stubGlobal('fetch',fetcher);
 render(<PerceptaSetup {...(community?{communityId:'rec'}:{siteId:'site'})} equipmentId={equipment?'asset':undefined} configured configurationOnly={configurationOnly} initialSetup={initialSetup} launchPlan={planned?{hostId:'local',revision:'revision',...(planned==='house'?{resolveRevision:async()=> 'reviewed-revision',deployActionLabel,services:[{name:'Percepta',destination:'Local collector'},{name:'Primary inference',destination:'Local collector'},{name:'Secondary inference',destination:'Cloud'},{name:'Fail-safe supervisor',destination:'Local collector'}]}:{replace:{instanceId:'instance',containerId:'a'.repeat(64),installedImage:'energaize/percepta:2'}})}:undefined} target={currentCollector?{host_id:'local',image:'energaize/percepta:1',recSharing:true}:undefined} onChange={vi.fn()}/>);
 return fetcher;
}
async function openEquipment(){fireEvent.click(screen.getByRole('button',{name:'Edit configuration'}));await screen.findByRole('button',{name:/Grid meter/});}
it('derives the forecast inputs and prepares their return in House data', async () => {
 const fetcher = setup();
 const fallback = fetcher.getMockImplementation()!;
 let series = ['consumption'];
 let prepared = false;
 fetcher.mockImplementation(async (url, init) => {
  if (!String(url).endsWith('/forecast-plan')) return fallback(url, init);
  if (init?.method === 'POST') prepared = true;
  return new Response(JSON.stringify({site_id:'site', return_available:true, ev_chargers:[],
   lanes:series.map(name => ({series:name, equipment:['Mapped meter'], input_state:'mapped',
    missing_inputs:[], forecast_channel_configured:prepared}))}));
 });
 await openEquipment();
 expect(screen.queryByRole('region',{name:'House forecast plan'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 const plan = () => within(screen.getByRole('region',{name:'House forecast plan'}));
 expect(await plan().findByText('Base consumption')).toBeVisible();
 expect(plan().queryByText('Solar production')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Back'}));
 series = ['consumption', 'production'];
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 expect(await plan().findByText('Solar production')).toBeVisible();
 expect(fetcher.mock.calls.every(([,opts]) => !opts?.method || opts.method === 'GET')).toBe(true);
 fireEvent.click(plan().getByRole('button',{name:'Configure forecast return'}));
 expect(await plan().findAllByText('Forecast input configured')).toHaveLength(2);
 expect(fetcher.mock.calls.filter(([url,opts]) => String(url).endsWith('/forecast-plan') && opts?.method === 'POST')).toHaveLength(1);
});
it('opens an editable form immediately with a save button in the wizard footer',async()=>{
 const fetcher=setup(false,false,false,true);
 fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByRole('button',{name:'Add measurement'}));
 const choices=screen.getByRole('combobox',{name:'Measurement'});
 expect(within(choices).queryByRole('option',{name:'Total grid import'})).not.toBeInTheDocument();
 expect(choices).toHaveValue('energy_out_total');
 const save=screen.getByRole<HTMLButtonElement>('button',{name:'Save measurement'});
 expect(save.closest('footer')).toHaveClass('percepta-wizard-footer');
 expect(save.form).toContainElement(choices);
 fireEvent.change(choices,{target:{value:'energy_in_l1'}});
 expect(screen.getByRole('textbox',{name:'Name'})).toHaveValue('Grid import · L1');
 fireEvent.change(screen.getByRole('combobox',{name:'Measurement'}),{target:{value:'energy_out_total'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Name'}),{target:{value:'Meter export'}});
 fireEvent.click(save);
 await screen.findByText('Measurement saved.');
 const write=fetcher.mock.calls.find(([url,request])=>String(url).endsWith('/assets/asset/signals')&&request?.method==='POST');
 expect(JSON.parse(String(write?.[1]?.body))).toMatchObject({name:'Meter export',unit:'kWh',collection:{parameter_type_id:'energy_out_total'}});
});
it('asks for a second confirmation before submitting a replacement',async()=>{
 const fetcher=setup(true,false,false,false,false,false,false,true);
 await openEquipment();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 fireEvent.click(screen.getByRole('button',{name:'Next: review'}));
 fireEvent.click(screen.getByRole('button',{name:'Generate configuration'}));
 await screen.findByText('Configuration ready');
 fireEvent.click(screen.getByRole('button',{name:/^Replace Percepta$/}));
 expect(screen.getByRole('region',{name:'Confirm replacement'})).toBeVisible();
 expect(fetcher.mock.calls.some(([url])=>String(url).endsWith('/launch'))).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Confirm replacement'}));
 await waitFor(()=>expect(fetcher.mock.calls.some(([url])=>String(url).endsWith('/launch'))).toBe(true));
 const launch=fetcher.mock.calls.find(([url])=>String(url).endsWith('/launch'));
 expect(JSON.parse(String(launch?.[1]?.body))).toMatchObject({image:'energaize/percepta:2',draft_revision:'revision',replace_instance_id:'instance',replace_container_id:'a'.repeat(64)});
 const preview=fetcher.mock.calls.find(([url])=>String(url).includes('/preview?'));
 expect(new URL(String(preview?.[0]),'http://localhost').searchParams.get('image')).toBe('energaize/percepta:2');
});
it.each([[undefined, 'Deploy house'], ['Fazer deployment', 'Fazer deployment']])('deploys the reviewed house plan with one Percepta request (%s)', async (actionLabel, expectedLabel) => {
 const fetcher=setup(true,false,false,false,false,false,false,'house',actionLabel);
 await openEquipment();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 fireEvent.click(screen.getByRole('button',{name:'Next: review'}));
 const review=screen.getByRole('region',{name:'House deployment plan'});
 expect(within(review).getByText('Secondary inference').parentElement).toHaveTextContent('Cloud');
 expect(within(review).getByText('Fail-safe supervisor').parentElement).toHaveTextContent('Local collector');
 fireEvent.click(screen.getByRole('button',{name:'Generate configuration'}));
 await screen.findByText('Configuration ready');
 expect(fetcher.mock.calls.some(([url])=>String(url).endsWith('/launch'))).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:expectedLabel}));
 await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 const launches=fetcher.mock.calls.filter(([url])=>String(url).endsWith('/launch'));
 expect(launches).toHaveLength(1);
 expect(JSON.parse(String(launches[0][1]?.body))).toMatchObject({draft_revision:'reviewed-revision',version:'123abc',host_id:'local'});
});
it('opens equipment first and saves a device assignment once for all its measurements',async()=>{
 const fetcher=setup();await openEquipment();
 expect(screen.queryByRole('combobox',{name:'Equipment or scope'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Grid meter.*1 measurement/}));
 fireEvent.click(screen.getByRole('button',{name:'Source settings'}));
 expect(screen.getByRole('combobox',{name:'Data source'})).toHaveValue('connection');
 fireEvent.change(screen.getByRole('textbox',{name:'Device identifier'}),{target:{value:'new-meter'}});
 expect(screen.getByRole('button',{name:'Next: house data'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Save equipment source'}));
 await screen.findByText('Equipment default saved.');
 const save=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/equipment/asset/source')&&init?.method==='PUT');
 expect(JSON.parse(String(save?.[1]?.body))).toEqual({connection_id:'connection',device_id:'new-meter'});
 expect(fetcher.mock.calls.some(([url,init])=>String(url).includes('/signals/')&&init?.method==='PUT')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:/Total grid import/}));
 expect(screen.queryByRole('combobox',{name:'Connection'})).not.toBeInTheDocument();
 expect(screen.getByRole('combobox',{name:'Measurement adapter'})).toHaveValue('connection');
 expect(screen.getByLabelText('Source device identifier')).toHaveValue('meter');
});
it('inherits community definitions read-only and offers no community or price source editor in a house',async()=>{
 const fetcher=setup();await openEquipment();
 expect(screen.queryByText('From your community')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 expect(screen.queryByRole('button',{name:'Add source'})).not.toBeInTheDocument();
 expect(screen.getByRole('heading',{name:'Calculated measurements'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Add forecast source'})).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/^Add forecast$/})).not.toBeInTheDocument();
 expect(screen.getByText('Community import')).toBeInTheDocument();
 expect(screen.getByText('Edit these in community Inventory → Community data.',{exact:false})).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Community data'})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/Community import|Market prices/})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Back'}));
 fireEvent.click(screen.getByRole('button',{name:/Grid meter/}));
 fireEvent.click(screen.getByRole('button',{name:'Source settings'}));
 expect(screen.queryByRole('option',{name:'Market prices'})).not.toBeInTheDocument();
 expect(screen.queryByRole('option',{name:'Pulsecharge · RH01'})).not.toBeInTheDocument();
 expect(screen.getByRole('option',{name:'Cleanwatts RabbitMQ · community connection'})).toBeInTheDocument();
 expect(fetcher.mock.calls.some(([url,init])=>String(url).includes('/recs/')&&(init?.method||'GET')!=='GET')).toBe(false);
});
it('lists built-in calculations and keeps forecasts optional for the current collector',async()=>{
 const fetcher=setup(false,false,false,false,false,false,true);await openEquipment();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 expect(screen.getByText('Solar generation')).toBeInTheDocument();
 expect(screen.getByText('Base household consumption')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Add calculation'})).not.toBeInTheDocument();
 expect(screen.getByText('Optional')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Next: review'}));
 expect(screen.getByRole('button',{name:'Generate configuration'})).toBeEnabled();
 expect(fetcher.mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
});
it('suggests the Predictor house route and keeps the edited route attached to that house',async()=>{
 const fetcher=setup();await openEquipment();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 fireEvent.click(screen.getByRole('button',{name:'Add forecast source'}));
 expect(screen.getByLabelText('Source exchange')).toHaveValue('pred.R-H-03');
 expect(screen.getByLabelText('Routing key')).toHaveValue('q.pred.R-H-03');
 fireEvent.change(screen.getByLabelText('Source exchange'),{target:{value:'forecast.direct'}});
 fireEvent.change(screen.getByLabelText('Routing key'),{target:{value:'house.custom'}});
 fireEvent.click(screen.getByRole('button',{name:'Save source'}));
 await screen.findByRole('button',{name:/^Add forecast$/});
 const write=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/connections')&&init?.method==='POST');
 expect(JSON.parse(String(write?.[1]?.body))).toMatchObject({site_id:'site',provider:'predictor',configuration:{exchange:'forecast.direct',routing_key:'house.custom'}});
 fireEvent.click(screen.getByRole('button',{name:'Edit Predictor forecasts · RH03'}));
 expect(screen.getByLabelText('Source exchange')).toHaveValue('forecast.direct');
 expect(screen.getByLabelText('Routing key')).toHaveValue('house.custom');
});
it('edits shared measurements from the community entry point',async()=>{
 const fetcher=setup(false,false,true);fireEvent.click(screen.getByRole('button',{name:'Community data'}));
 const dialog=await screen.findByRole('dialog',{name:'Community data'});
 fireEvent.click(await within(dialog).findByRole('button',{name:'Next: shared data'}));
 fireEvent.click(within(dialog).getByRole('button',{name:/Community import/}));
 fireEvent.click(within(dialog).getByRole('button',{name:'Save measurement'}));
 await screen.findByText('Shared measurement saved. Houses use this definition when their configuration is applied.');
 expect(fetcher.mock.calls.some(([url,init])=>String(url).endsWith('/recs/rec/signals/total')&&init?.method==='PUT')).toBe(true);
 expect(within(dialog).queryByRole('button',{name:'Generate configuration'})).not.toBeInTheDocument();
});
it('adds a native OMIE source without credentials and saves the selected market',async()=>{
 const fetcher=setup(false,false,true);
 fireEvent.click(screen.getByRole('button',{name:'Community data'}));
 fireEvent.click(await screen.findByRole('button',{name:'Add source'}));
 fireEvent.change(screen.getByRole('combobox',{name:/^Service$/}),{target:{value:'omie'}});
 expect(screen.queryByLabelText('Service address')).not.toBeInTheDocument();
 expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Save source'}));
 await screen.findByText('OMIE day-ahead prices');
 fireEvent.click(screen.getByRole('button',{name:'Next: shared data'}));
 fireEvent.click(screen.getByRole('button',{name:'Add measurement'}));
 fireEvent.change(screen.getByRole('combobox',{name:/^Measurement$/}),{target:{value:'price'}});
 const market=screen.getByRole('combobox',{name:/^Market/});
 expect(market).toHaveValue('pt_spot_price');
 fireEvent.change(market,{target:{value:'es_spot_price'}});
 fireEvent.click(screen.getByRole('button',{name:'Save measurement'}));
 await screen.findByText(/Shared measurement saved/);
 const source=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/connections')&&init?.method==='POST');
 const price=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/recs/rec/signals')&&init?.method==='POST');
 expect(JSON.parse(String(source?.[1]?.body))).toMatchObject({provider:'omie',configuration:{}});
 expect(JSON.parse(String(price?.[1]?.body))).toMatchObject({unit:'EUR/kWh',collection:{source_binding:{connection_id:'new-source',match_key:'es_spot_price'}}});
});
it('fills connector defaults and shows only equipment-compatible connectors',async()=>{
 setup(false,false,false,true);fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByRole('button',{name:'Source settings'}));
 fireEvent.click(screen.getByRole('button',{name:'Add data source'}));
 if (screen.queryByRole('option',{name:'SoftCPS'})) fireEvent.change(screen.getByRole('combobox',{name:'Service'}),{target:{value:'softcps'}});
 expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
 expect(screen.getByLabelText('Data endpoint')).toHaveValue('/assets/{entity_id}/observations?window_seconds={time_interval}');
 expect(screen.getByRole('option',{name:'Cleanwatts HTTP'})).toBeInTheDocument();
});

it('reuses the imported Cleanwatts reference and saves it consistently with the source mapping',async()=>{
 const fetcher=setup(false,false,false,true);
 const original=fetcher.getMockImplementation()!;
 const legacy={capability_id:'legacy',name:'energy_out',unit:'kWh',enabled:false,capability_type:'sensor',data_type:'float',source:'cleanwatts',tag:'31000'};
 const imported={...legacy,capability_id:'imported',name:'Total grid export',tag:'31001',collection:{parameter_type_id:'energy_out_total',role:'input',privacy:'private',necessary:true,source_binding:null}};
 fetcher.mockImplementation(async(input,init)=>{
  const url=String(input);
  if(url.endsWith('/equipment-sources'))return Response.json([{asset_id:'asset',connection_id:'http',device_id:null}]);
  if(url.endsWith('/assets/asset/signals'))return Response.json({profile_id:'profile',asset_type:'grid_meter',capabilities:[legacy,imported]});
  if(url.includes('/connections'))return Response.json([{id:'http',name:'Cleanwatts HTTP',provider:'cleanwatts'}]);
  return original(input,init);
 });
 fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByRole('button',{name:'Add measurement'}));
 fireEvent.change(screen.getByRole('combobox',{name:'Measurement'}),{target:{value:'energy_out_total'}});
 const reference=screen.getByRole('textbox',{name:/^Measurement reference/});
 expect(reference).toHaveValue('31001');
 fireEvent.change(reference,{target:{value:'31002'}});
 fireEvent.click(screen.getByRole('button',{name:'Save measurement'}));
 await screen.findByText('Measurement saved.');
 const write=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/signals/imported')&&init?.method==='PUT');
 expect(JSON.parse(String(write?.[1]?.body))).toMatchObject({source:'cleanwatts',tag:'31002',collection:{source_binding:{connection_id:'http',fetch_key:'31002'}}});
});

async function reviewInitial(){await openEquipment();fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));fireEvent.click(screen.getByRole('button',{name:'Next: review'}));fireEvent.click(screen.getByRole('button',{name:'Generate configuration'}));await screen.findByText('Configuration ready');}
it('starts only after Create & start and closes after confirmation',async()=>{
 const fetcher=setup(true);await reviewInitial();
 expect(screen.getByText('3 channels')).toBeInTheDocument();
 expect(fetcher.mock.calls.some(([url])=>String(url).endsWith('/launch'))).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Create & start'}));
 await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 const launch=fetcher.mock.calls.find(([url])=>String(url).endsWith('/launch'));
 expect(JSON.parse(String(launch?.[1]?.body))).toMatchObject({version:'123abc',host_id:'local',image:'energaize/percepta:1'});
});
it('keeps setup open when starting fails',async()=>{
 setup(true,true);await reviewInitial();fireEvent.click(screen.getByRole('button',{name:'Create & start'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Source unavailable');expect(screen.getByRole('dialog')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Create & start'})).toBeEnabled();
});

it('offers to regenerate a collection review after a launch conflict',async()=>{
 const fetcher=setup(true);
 const original=fetcher.getMockImplementation()!;
 fetcher.mockImplementation(async(input,init)=>String(input).endsWith('/launch')
  ?new Response(JSON.stringify({detail:'Configuration changed. Generate a new review before starting.'}),{status:409})
  :original(input,init));
 await reviewInitial();
 fireEvent.click(screen.getByRole('button',{name:'Create & start'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Configuration changed');
 expect(screen.getByRole('button',{name:'Generate configuration'})).toBeEnabled();
});

it('opens the same source and measurements directly from an equipment page',async()=>{
 const fetcher=setup(false,false,false,true);
 fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByRole('button',{name:'Source settings'}));
 expect(screen.getByRole('combobox',{name:'Data source'})).toHaveValue('connection');
 expect(screen.queryByRole('button',{name:'Next: review'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
 fireEvent.click(screen.getByRole('button',{name:/Set power/}));
 fireEvent.click(screen.getByRole('button',{name:'Save actuator'}));
 await screen.findByText('Actuator definition saved. No command was sent.');
 const saved=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/signals/actuator')&&init?.method==='PUT');
 expect(JSON.parse(String(saved?.[1]?.body))).toMatchObject({capability_type:'actuator',collection:{role:'actuator',parameter_type_id:'power_actuation'}});
 expect(fetcher.mock.calls.some(([url])=>/launch|operations|commands/.test(String(url)))).toBe(false);
});

it.each(['native','gen1_3em'])('creates a Cleanwatts source and saves %s counter mappings',async format=>{
 const fetcher=setup(false,false,false,true);
 fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByRole('button',{name:'Source settings'}));
 fireEvent.click(screen.getByRole('button',{name:'Add data source'}));
 fireEvent.change(screen.getByRole('combobox',{name:'Service'}),{target:{value:'cleanwatts_2'}});
 expect(screen.queryByLabelText('Meter format')).not.toBeInTheDocument();
 expect(screen.getByText(/rabbit.example:5671/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Save source'}));
 expect(await screen.findByRole('combobox',{name:'Data source'})).toHaveValue('new-source');
 const write=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/connections')&&init?.method==='POST');
 expect(JSON.parse(String(write?.[1]?.body)).configuration).toMatchObject({
   host:'rabbit.example',port:5671,vhost:'iEnergy',queue_prefix:'isep_consumer_',ssl_conf:{enabled:true},
 });
 fireEvent.change(screen.getByLabelText('RabbitMQ exchange'),{target:{value:format==='native'?'Shelly-meter':'Shelly-shellyem3-AABBCCDDEEFF'}});
 fireEvent.click(screen.getByRole('button',{name:'Save equipment source'}));
 await screen.findByText('Equipment default saved.');
 fireEvent.click(screen.getByRole('button',{name:'Add measurement'}));
 expect(screen.getByRole('combobox',{name:'Measurement'})).toHaveValue('energy_out_total');
 if(format==='native'){
   expect(screen.getByLabelText('Counter reports')).toHaveValue('lifetime');
   fireEvent.change(screen.getByLabelText('Shelly message format'),{target:{value:'em'}});
   expect(screen.getByLabelText('Payload field')).toHaveValue('total_act_ret');
   expect(screen.getByLabelText('Topic suffix')).toHaveValue('/status/emdata:0');
   fireEvent.change(screen.getByLabelText('Shelly message format'),{target:{value:'em1'}});
   expect(screen.getByLabelText('Payload field')).toHaveValue('total_act_ret_energy');
   fireEvent.change(screen.getByLabelText('Counter reports'),{target:{value:'interval'}});
   expect(screen.getByLabelText('Unit reported by the device')).toHaveValue('Wh');
 }else{
   expect(screen.getByText(/Pending native Percepta support/)).toBeVisible();
   expect(screen.queryByLabelText('Counter reports')).not.toBeInTheDocument();
 }
 fireEvent.click(screen.getByRole('button',{name:'Save measurement'}));
 await screen.findByText('Measurement saved.');
 const measurement=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/assets/asset/signals')&&init?.method==='POST');
 const saved=JSON.parse(String(measurement?.[1]?.body));
 if(format==='native')expect(saved.collection.source_binding).toMatchObject({shelly_accumulation:'interval',topic:'/status/em1data:0',match_key:'total_act_ret_energy',source_measurement_unit:'Wh'});
 else expect(saved.enabled).toBe(false);
});

it('returns to the last equipment from house data before going to the equipment list',async()=>{
 setup();
 await openEquipment();
 expect(screen.queryByText('Meter connection')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Grid meter.*1 measurement/}));
 expect(screen.getAllByText('Grid meter')).toHaveLength(1);
 expect(within(screen.getByRole('region',{name:'Data source'})).getByText('Meter connection')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 fireEvent.click(screen.getByRole('button',{name:'Back'}));
 expect(screen.getByRole('heading',{name:'Grid meter'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'All equipment'}));
 expect(screen.getByRole('heading',{name:'Equipment in RH03'})).toBeVisible();
});

it('creates a source inline and asks before assigning it to an equipment item',async()=>{
 const fetcher=setup(false,false,false,true);
 fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByRole('button',{name:'Source settings'}));
 fireEvent.click(screen.getByRole('button',{name:'Add data source'}));
 if (screen.queryByRole('option',{name:'SoftCPS'})) fireEvent.change(screen.getByRole('combobox',{name:'Service'}),{target:{value:'softcps'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Name'}),{target:{value:'New meter source'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Service address'}),{target:{value:'https://meters.example'}});
 fireEvent.click(screen.getByRole('button',{name:'Save source'}));
 expect(await screen.findByRole('combobox',{name:'Data source'})).toHaveValue('new-source');
 expect(screen.getByRole('textbox',{name:'Device identifier'})).toHaveValue('');
 expect(screen.getByRole('button',{name:'Save equipment source'})).toBeDisabled();
 expect(fetcher.mock.calls.some(([,init])=>init?.method==='PUT')).toBe(false);
 fireEvent.change(screen.getByRole('textbox',{name:'Device identifier'}),{target:{value:'new-meter'}});
 fireEvent.click(screen.getByRole('button',{name:'Save equipment source'}));
 await screen.findByText('Equipment default saved.');
 expect(fetcher.mock.calls.some(([url,init])=>String(url).endsWith('/equipment/asset/source')&&init?.method==='PUT')).toBe(true);
});
it('edits source settings in place and preserves the existing assignment',async()=>{
 const fetcher=setup(false,false,false,true);fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByRole('button',{name:'Source settings'}));
 fireEvent.click(screen.getByRole('button',{name:'Edit shared source'}));
 expect(screen.getByLabelText('Name')).toHaveValue('Meter connection');
 expect(fetcher.mock.calls.some(([,init])=>init?.method==='PUT')).toBe(false);
});
it('keeps the correct phase and direction when adding collection to an existing historical channel',async()=>{
 const fetcher=setup(false,false,false,true,false,true);
 fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByText('Stored readings (1)'));
 fireEvent.click(screen.getByRole('button',{name:/Grid export · L2/}));
 expect(screen.getByRole('combobox',{name:'Measurement'})).toHaveValue('energy_out_l2');
 fireEvent.click(screen.getByRole('button',{name:'Save measurement'}));
 await screen.findByText('Measurement saved.');
 const save=fetcher.mock.calls.find(([url,init])=>String(url).endsWith('/signals/history')&&init?.method==='PUT');
 expect(JSON.parse(String(save?.[1]?.body))).toMatchObject({collection:{parameter_type_id:'energy_out_l2'}});
});
it('keeps house measurements in the general step and restores the owner when navigating back',async()=>{
 const fetcher=setup();await openEquipment();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 fireEvent.click(screen.getByRole('button',{name:'Next: review'}));
 fireEvent.click(screen.getByRole('button',{name:'Back'}));
 expect(screen.getByRole('heading',{name:'Calculated measurements'})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Add calculation'}));
 expect(screen.queryByRole('button',{name:'Next: review'})).not.toBeInTheDocument();
 expect(screen.queryByRole('region',{name:'From your community'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Save measurement'}));
 await screen.findByText('Measurement saved.');
 expect(fetcher.mock.calls.some(([url,init])=>String(url).endsWith('/sites/site/signals')&&init?.method==='POST')).toBe(true);
 expect(fetcher.mock.calls.some(([url,init])=>String(url).includes('/recs/')&&(init?.method||'GET')!=='GET')).toBe(false);
 expect(screen.getByRole('region',{name:'From your community'})).toBeInTheDocument();
});

it('keeps a channel draft after a conflict and reloads only at the user’s request',async()=>{
 const fetcher=setup(false,false,false,true);const original=fetcher.getMockImplementation()!;
 fetcher.mockImplementation(async(input,init)=>init?.method==='PUT'&&String(input).endsWith('/signals/channel')?new Response(JSON.stringify({detail:'Stale',error:{code:'resource.version_conflict'}}),{status:409}):original(input,init));
 fireEvent.click(screen.getByRole('button',{name:'Collection settings'}));
 fireEvent.click(await screen.findByRole('button',{name:/Total grid import/}));
 fireEvent.change(screen.getByRole('textbox',{name:'Name'}),{target:{value:'My unsaved measurement'}});
 fireEvent.click(screen.getByRole('button',{name:'Save measurement'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Your edits have been kept');
 expect(screen.getByRole('textbox',{name:'Name'})).toHaveValue('My unsaved measurement');
 expect(screen.getByRole('button',{name:'Save measurement'})).toBeDisabled();
 const writes=()=>fetcher.mock.calls.filter(([url,init])=>String(url).endsWith('/signals/channel')&&init?.method==='PUT');
 expect(writes()).toHaveLength(1);expect(JSON.parse(String(writes()[0][1]?.body)).expected_version).toBe('a'.repeat(64));
 fireEvent.click(screen.getByRole('button',{name:'Discard edits and reload'}));
 await screen.findByText('Latest data loaded. Select the measurement again to review and edit.');
 expect(screen.queryByRole('textbox',{name:'Name'})).not.toBeInTheDocument();expect(writes()).toHaveLength(1);
});

it('configures sources and measurements without offering or calling runtime launch in deployment mode',async()=>{
 const fetcher=setup(true,false,false,false,true);
 fireEvent.click(screen.getByRole('button',{name:'Edit configuration'}));
 expect(screen.getByRole('status')).toHaveClass('ev-loader');
 await screen.findByRole('button',{name:/Grid meter/});
 expect(screen.getByText(/step 1 of 2/)).toBeInTheDocument();
 expect(screen.queryByText(/Review & start|Collection starts only/)).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 fireEvent.click(screen.getByRole('button',{name:'Add calculation'}));
 expect(screen.queryByRole('button',{name:'Done'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Save measurement'}));
 await screen.findByText('Measurement saved.');
 expect(fetcher.mock.calls.some(([url,init])=>String(url).endsWith('/sites/site/signals')&&init?.method==='POST')).toBe(true);
 expect(screen.queryByRole('button',{name:/Create & start|Generate configuration|Next: review/})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Done'}));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(fetcher.mock.calls.some(([url])=>/\/(hosts|launch|preview|operations)(\/|$)/.test(String(url)))).toBe(false);
});
it('uses the Telemetry site code for a new forecast source without a legacy reference',async()=>{
 const fetcher=setup();
 const reply=fetcher.getMockImplementation()!;
 fetcher.mockImplementation(async(input,init)=>{
  if(String(input).endsWith('/community-api/api/sites/site'))return new Response(JSON.stringify({id:'site',name:'RH24',assigned_rec_id:'rec'}));
  return reply(input,init);
 });
 await openEquipment();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 fireEvent.click(screen.getByRole('button',{name:'Add forecast source'}));
 expect(screen.getByLabelText('Source exchange')).toHaveValue('pred.RH24');
 expect(screen.getByLabelText('Routing key')).toHaveValue('q.pred.RH24');
});

it('shows only this installation’s locally managed Home Assistant signals as read only',async()=>{
 const fetcher=setup();
 const fallback=fetcher.getMockImplementation()!;
 fetcher.mockImplementation(async(url,init)=>{
   if(!String(url).endsWith('/assets/asset/signals'))return fallback(url,init);
   const reading=(quantity:string,source:string,tag:string,unit:string,id='site')=>({
     quantity,source,tag,unit,enabled:true,capability_id:quantity,name:quantity,capability_type:'sensor',data_type:'float',
     mongo_binding:{percepta_site_id:id,percepta_revision:'v1',field:`payload.entities.GR01.parameters.GR01_${quantity}.final_values.0.value`},
   });
   return new Response(JSON.stringify({profile_id:'profile',entity_key:'GR01',asset_type:'grid_meter',capabilities:[
     reading('energy_in_total','home_assistant','sensor.import','kWh'),
     reading('power_in_total','percepta','GR01_energy_in_total','kW'),
     reading('energy_out_total','home_assistant','sensor.export','kWh','other'),
   ]}));
 });
 await openEquipment();
 fireEvent.click(screen.getByRole('button',{name:/Home Assistant · 2 measurements/}));
 expect(screen.getByText('Local collection · read only · every minute')).toBeVisible();
 expect(screen.getByRole('button',{name:/Calculated by Percepta/})).toBeDisabled();
 expect(screen.queryByText('Connect source')).not.toBeInTheDocument();
 expect(screen.getByText('Stored readings (1)')).toBeVisible();
 expect(fetcher.mock.calls.some(([,init])=>init?.method==='PUT')).toBe(false);
});

it('includes private meter forecast returns without claiming delivery',async()=>{
 const fetcher=setup();
 const fallback=fetcher.getMockImplementation()!;
 fetcher.mockImplementation(async(url,init)=>{
   const path=String(url);
   const reading={enabled:true,capability_type:'sensor',data_type:'float',unit:'kWh'};
   if(path.endsWith('/assets/asset/signals'))return new Response(JSON.stringify({
     profile_id:'meter',asset_type:'grid_meter',entity_key:'G',capabilities:[{...reading,capability_id:'m',name:'Import',source:'home_assistant',tag:'sensor.grid',quantity:'energy_in_total',
     mongo_binding:{field:'payload.entities.G.parameters.G_energy_in_total.final_values.0.value',percepta_site_id:'site',percepta_revision:'v1'}}]}));
   if(path.endsWith('/sites/site/signals'))return new Response(JSON.stringify({profile_id:'house',capabilities:[
     {...reading,capability_id:'f',name:'Consumption forecast',collection:{role:'input',parameter_type_id:'energy_consumption_prediction'}}]}));
   return fallback(url,init);
 });
 await openEquipment();
 fireEvent.click(screen.getByRole('button',{name:'Next: house data'}));
 expect(await screen.findByText(/Forecast return configured · 96 intervals/)).toBeVisible();
 expect(screen.queryByText(/only sends measurements/)).not.toBeInTheDocument();
});
