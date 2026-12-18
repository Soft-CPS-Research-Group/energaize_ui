import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {PerceptaMeasurementEditor} from './PerceptaMeasurementEditor';
import {PerceptaConnectionEditor} from './PerceptaConnectionEditor';
import {equipmentConnector,sourceForHouse} from './perceptaSetupModel';

const connection={id:'ic',provider:'icharging',name:'Headquarters',site_id:'hq'};
afterEach(()=>vi.unstubAllGlobals());

it('scopes installation sources by house ID even if the exchange has no house number',()=>{
 expect(sourceForHouse(connection,'RH42','demo','hq')).toBe(true);
 expect(sourceForHouse(connection,'RH42','demo','factory')).toBe(false);
 expect(sourceForHouse({...connection,site_id:undefined},'RH42','demo','hq')).toBe(false);
 expect(equipmentConnector('icharging','electric_vehicle')).toBe(false);
 expect(equipmentConnector('icharging','ev_charger')).toBe(true);
});

it('saves the installation exchange, site and selected broker port',async()=>{
 const saved=vi.fn();
 const fetcher=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify(connection)));
 vi.stubGlobal('fetch',fetcher);
 render(<PerceptaConnectionEditor communityId="demo" siteId="factory"
   connectors={[{id:'icharging',name:'i-charging RabbitMQ',available:true,transport:'amqp',credentials:'optional',defaults:{host:'rabbit.example'}}]}
   onSave={saved} onBusyChange={vi.fn()} onCancel={vi.fn()}/>);
 fireEvent.change(screen.getByLabelText('Source exchange'),{target:{value:'SaoMamede'}});
 fireEvent.change(screen.getByLabelText('Port'),{target:{value:'5674'}});
 fireEvent.click(screen.getByText('Save source'));
 await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({
    site_id:'factory',community_id:'demo',provider:'icharging',configuration:{exchange:'SaoMamede',port:5674},
 });
});

function editor(assetType='ev_charger',frequency=60){
 const save=vi.fn();
 render(<><PerceptaMeasurementEditor formId="measure" owner={{id:'asset',scope:'assets',name:'Equipment'}}
    profile={{profile_id:'profile',asset_type:assetType,capabilities:[]}} source={{connection_id:'ic',asset_id:'asset',device_id:null}}
    connections={[connection,{id:'cw',provider:'cleanwatts',name:'Cleanwatts'}]} frequency={frequency} vehicles={[]}
    onSelectEquipmentMeasurement={vi.fn()} onSave={save} busy={false}/><button form="measure">Save</button></>);
 return save;
}

it('uses native kW for each plug and a session identifier for the vehicle',()=>{
 const save=editor();
 const submit=screen.getByText('Save');
 fireEvent.change(screen.getByLabelText(/Connector identifier/),{target:{value:'ABC'}});
 fireEvent.click(submit);
 expect(save).not.toHaveBeenCalled();
 fireEvent.change(screen.getByLabelText(/Connector identifier/),{target:{value:'ABC_2'}});
 fireEvent.click(submit);
 expect(save.mock.calls[0][0]).toMatchObject({name:'ABC_2_power_in_total',unit:'kW',external_device_id:'ABC_2',source:'icharging',sampling_interval_seconds:60,collection:{
   parameter_type_id:'power_in_total',source_binding:{match_key:'ABC_2',source_measurement_unit:'kW'},
   temporal_behavior:{periodicity:{value:60,unit:'seconds'},cumulative:false,aggregation_operation:'mean',fill_operation:'none'},
 }});
 fireEvent.change(screen.getByLabelText('Measurement'),{target:{value:'electric_vehicle'}});
 expect(screen.queryByLabelText('Linked vehicle')).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText(/Connector identifier/),{target:{value:'ABC_2'}});
 fireEvent.click(submit);
 expect(save.mock.calls[1][0]).toMatchObject({unit:'1',data_type:'string',collection:{parameter_type_id:'electric_vehicle',source_binding:{match_key:'ABC_2'}}});
 expect(save.mock.calls[1][0].collection.source_binding.source_measurement_unit).toBeUndefined();
 expect(save.mock.calls[1][0].collection.temporal_behavior).toBeUndefined();
});

it('uses the PV observation and resets units on an adapter change',()=>{
 const save=editor('pv_system',15);
 fireEvent.click(screen.getByText('Save'));
 expect(save.mock.calls[0][0]).toMatchObject({unit:'kW',sampling_interval_seconds:15,collection:{temporal_behavior:{periodicity:{value:15,unit:'seconds'}},parameter_type_id:'power_out_total',source_binding:{match_key:'pv.production'}}});
 fireEvent.change(screen.getByLabelText('Measurement adapter'),{target:{value:'cw'}});
 expect(screen.getByLabelText('Percepta output unit')).toHaveValue('kWh');
 fireEvent.change(screen.getByLabelText('Measurement adapter'),{target:{value:'ic'}});
 expect(screen.getByLabelText('Percepta output unit')).toHaveValue('kW');
});
