import {render,screen,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ChargerActivity, useChargerActivity} from './ChargerActivity';
import {vehicleStatePoints} from './chargerObservations';
import type {MeasurementRequest, TimeWindow} from './measurementData';
const start=Date.parse('2026-10-15T12:00:00Z');
const point=(seconds:number,vehicle:string|null)=>({id:String(seconds),timestamp:new Date(start+seconds*1000).toISOString(),vehicle_id:vehicle,association_known:true,generated:false,power_kw:0,soc:null,soc_generated:null,soc_unit:'unconfirmed'});
function Sessions({ request, range }: { request: MeasurementRequest; range: TimeWindow }) {
 const activity = useChargerActivity('/charger/activity', request, range);
 return <ChargerActivity activity={activity} range={range} rightAxis={false} />;
}
it('keeps a connection across live refreshes and fetches only an overlapping tail',async()=>{
 const request=vi.fn().mockResolvedValueOnce({samples:[point(0,'A'),point(15,'A'),point(30,'A')],previous:point(-15,null),expected_seconds:15})
  .mockResolvedValueOnce({samples:[point(15,'A'),point(30,'A'),point(45,null)],previous:point(0,'A'),expected_seconds:15});
 const {rerender,unmount}=render(<Sessions request={request as MeasurementRequest} range={{start,end:start+45000}}/>);
 await waitFor(()=>expect(screen.getByText('A',{exact:true})).toBeInTheDocument());
 expect(screen.getByText('Not observed')).toBeInTheDocument();
 rerender(<Sessions request={request as MeasurementRequest} range={{start:start+15000,end:start+60000}}/>);
 await waitFor(()=>expect(screen.queryByText('Not observed')).not.toBeInTheDocument());
 expect(request).toHaveBeenCalledTimes(2);
 const q=new URL(request.mock.calls[1][0],'http://local').searchParams;
 expect(Date.parse(q.get('from_ts')!)).toBe(start+15000);
 expect(screen.getByText('Already present / start unknown')).toBeInTheDocument();
 const signal=request.mock.calls[1][1];unmount();expect(signal.aborted).toBe(true);
});

it('uses confirmed vehicle units and breaks the charge line across a change of vehicle', () => {
 const rows = vehicleStatePoints([
  {...point(0, 'A'), soc: .5, soc_unit: 'ratio'},
  {...point(15, 'B'), soc: 71, soc_unit: '%'},
  {...point(30, 'B'), soc: .72, soc_unit: 'unconfirmed'},
  {...point(45, null), soc: 76, soc_unit: '%'},
 ]);
 expect(rows.map(row => row.value)).toEqual([50, null, 71, null]);
});
