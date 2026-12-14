import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PerceptaMessages } from './PerceptaMessages';
import { runtimeRequest } from '../api/runtimeApi';
vi.mock('../api/runtimeApi', () => ({ runtimeRequest: vi.fn() }));
const api = vi.mocked(runtimeRequest);
const message = (id = 'one') => ({ id, timestamp: new Date().toISOString(), truncated: false, payload: { observations: { battery: { value: 68, generated: true } }, community: { energy_in_total: .01 }, forecasts: {}, decisions: {} } });
const batch = (id = 'one', site = 'house') => ({ site_id: site, checked_at: new Date().toISOString(), available: true, source: 'living_lab/building_R-H-01', messages: [message(id)], notice: null });
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

it('inspects real payload sections and JSON without requiring an inference', async () => {
  api.mockResolvedValue(batch());
  const back = vi.fn();
  render(<PerceptaMessages siteId="house" siteName="RH01" onBack={back}/>);
  expect(await screen.findByText('Receiving recent messages')).toBeInTheDocument();
  expect(api).toHaveBeenCalledWith('/api/runtime/percepta/sites/house/messages', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
  expect(screen.getByText(/"generated": true/)).toBeInTheDocument();
  expect(screen.getByText(/Source: living_lab/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Back to deployment/ }));
  expect(back).toHaveBeenCalledOnce();
});

it('shows meter exclusions and the charging deduction outside the original Percepta JSON', async () => {
  const response=batch();
  api.mockResolvedValue({...response,messages:[{...response.messages[0],calculations:{non_shiftable_load:{value:0.03,unit:'kWh',ev_charging_energy:0.02,missing_chargers:[],status:'estimated',grid_meter_status:'main_meters_only'}}}]});
  render(<PerceptaMessages siteId="house" siteName="RH01" onBack={()=>{}}/>);
  expect(await screen.findByRole('region',{name:'Platform calculation'})).toHaveTextContent('estimated from average power');
  expect(screen.getByRole('region',{name:'Platform calculation'})).toHaveTextContent('Submeters and logical meters are excluded.');
  fireEvent.click(screen.getByRole('button',{name:'JSON'}));
  expect(screen.queryByText(/"ev_charging_energy"/)).not.toBeInTheDocument();
});

it('shows configured names in the message inspector and keeps the original keys in JSON', async () => {
  const response = batch();
  api.mockResolvedValue({
    ...response,
    measurement_names: { 'reading-uuid': { equipment: 'RH03 grid meter', measurement: 'energy_in_total' } },
    messages: [{ ...response.messages[0], payload: { entities: {
      'equipment-uuid': { parameters: { 'reading-uuid': { measurement_unit: 'kWh', final_values: [{ value: 2 }] } } },
    } } }],
  });
  render(<PerceptaMessages siteId="house" siteName="RH03" onBack={() => {}}/>);
  expect(await screen.findByRole('heading', {name: 'RH03 grid meter'})).toBeVisible();
  expect(screen.getByText('Total grid import')).toBeVisible();
  expect(screen.getByText('2 kWh')).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name: 'JSON'}));
  expect(screen.getByText(/"equipment-uuid"/)).toBeVisible();
});

it('pauses polling and resumes while preserving an inspected message', async () => {
  vi.useFakeTimers(); api.mockResolvedValue(batch());
  render(<PerceptaMessages siteId="house" siteName="RH01" onBack={() => {}}/>);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: /Percepta output/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  await act(async () => { vi.advanceTimersByTime(15000); });
  expect(api).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Paused')).toBeInTheDocument();
  api.mockResolvedValue(batch('two'));
  fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
  await act(async () => { vi.advanceTimersByTime(5000); });
  expect(api).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: /Follow latest/ })).toHaveAttribute('aria-pressed', 'false');
});

it('waits for the configured house period between two automatic reads',async()=>{
  vi.useFakeTimers();api.mockResolvedValue(batch());
  render(<PerceptaMessages siteId="house" siteName="RH01" periodSeconds={60} onBack={()=>{}}/>);
  await act(async()=>{});
  await act(async()=>{vi.advanceTimersByTime(59000);});
  expect(api).toHaveBeenCalledTimes(1);
  await act(async()=>{vi.advanceTimersByTime(1000);});
  expect(api).toHaveBeenCalledTimes(2);
});
it('distinguishes missing sources, failures and stale output', async () => {
  api.mockResolvedValue({ ...batch(), available: false, source: null, messages: [], notice: 'No Percepta message source is linked to this house.' });
  render(<PerceptaMessages siteId="house" siteName="RH01" onBack={() => {}}/>);
  expect(await screen.findByText('Source not linked')).toBeInTheDocument();
  const stale = batch(); stale.messages[0].timestamp = '2020-01-01T00:00:00Z';
  api.mockResolvedValue(stale);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('No recent messages')).toBeInTheDocument();
  api.mockRejectedValue(new Error('Service unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Previously loaded messages remain visible');
});

it('clears the previous house and ignores late responses after a context switch', async () => {
  let resolveOld!: (value: unknown) => void;
  api.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
  const view = render(<PerceptaMessages siteId="old" siteName="Old house" onBack={() => {}}/>);
  api.mockResolvedValue(batch('new', 'new'));
  view.rerender(<PerceptaMessages siteId="new" siteName="New house" onBack={() => {}}/>);
  expect(await screen.findByText('Receiving recent messages')).toBeInTheDocument();
  await act(async () => resolveOld({ ...batch('old', 'old'), source: 'private-old-source' }));
  expect(screen.queryByText(/private-old-source/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Old house/)).not.toBeInTheDocument();
});

it('rejects a response for a different house', async () => {
  api.mockResolvedValue(batch('one', 'other'));
  render(<PerceptaMessages siteId="house" siteName="RH01" onBack={() => {}}/>);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('does not match this house'));
  expect(screen.queryByText(/living_lab/)).not.toBeInTheDocument();
});

it('shows the received forecast horizons and distinguishes zero solar from a missing forecast', async () => {
  const sample = batch();
  const interval = { period_start: '2026-11-22T03:30:00Z', period_end: '2026-11-22T03:45:00Z', value: 0 };
  const solar = { parameter_type_id: 'solar_energy_prediction', measurement_unit: 'kWh',
    generated: false, final_values: [interval] };
  api.mockResolvedValue({ ...sample, messages: [{ ...sample.messages[0], payload: { entities: { PR01: {
    entity_type_id: 'forecast_service', parameters: { solar, load: { ...solar,
      parameter_type_id: 'energy_consumption_prediction', generated: true } },
  } } } }] });
  render(<PerceptaMessages siteId="house" siteName="RH01" onBack={() => {}}/>);
  const forecasts = await screen.findByRole('region', { name: 'Predictor forecasts' });
  expect(forecasts).toHaveTextContent('Solar forecast1 interval · 0 kWh');
  expect(forecasts).toHaveTextContent('Consumption forecastNo received forecast');
});

it('separates the page check from the published house cycle',async()=>{
  api.mockResolvedValue(batch());
  render(<PerceptaMessages siteId="house" siteName="RH25" periodSeconds={900} onBack={()=>{}}/>);
  expect(await screen.findByText(/Page checks every 900 seconds.*900 seconds/)).toBeVisible();
});

it('separates measured draw, primary and shadow limits, and the allocation review', async () => {
  const data = batch();
  const first = data.messages[0];
  const proposed = (value: number) => ({
    state:'proposed', allocation_kw: value, proposal:[{equipment_id:'AC1',unit:'kW',value}]
  });
  const observation_route = {
    timestamp:first.timestamp, mode:'observe', dispatched:false, dispatch_authorized:false,
    allocation_only:true, physical_validation:false, selected:'primary',
    primary:proposed(4.6), shadow:proposed(3.2),
    native_minute:{outlets:1,occupied:0,measured_kw:0,solar_kw:1},
    fail_safe:{state:'evaluated', outcome:'would_correct', verified:true, preview:proposed(4.2).proposal}
  };
  api.mockResolvedValue({...data,messages:[{...first,calculations:{observation_route}}]});
  render(<PerceptaMessages siteId="house" siteName="RH42" onBack={()=>{}}/>);
  expect(await screen.findByText('Observation only · No dispatch')).toBeInTheDocument();
  expect(screen.getByText(/0 kW measured/)).toBeInTheDocument();
  expect(screen.getByText('Would adjust limits')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Limits by outlet (1)'));
  const table = screen.getByRole('table',{name:'Limits by outlet'});
  expect(table).toHaveTextContent('AC14.6 kW3.2 kW4.2 kW');
});

function batteryBatch(extra: Record<string,unknown>) {
  const data = batch();
  const first = data.messages[0];
  const proposed = (value: number) => ({state:"proposed", proposal:[
    {channel_id:"storage.power",equipment_id:"storage",unit:"kW",value},
  ]});
  const observation_route = {
    timestamp:first.timestamp,mode:"observe",dispatched:false,dispatch_authorized:false,
    actions:[],physical_validation:false,selected:"primary",projection:{basis:"meter_only",soc:0.65},
    primary:proposed(-0.4),shadow:proposed(1.6),fail_safe:{state:"passed"},...extra,
  };
  return {...data,messages:[{...first,calculations:{observation_route}}]};
}

it.each([
  ["missing_phase_data","phase readings unavailable"],
  ["unverified_battery_flows","battery flows unverified"],
])("distinguishes a limited battery assessment from a pass for %s", async (reason, explanation) => {
  api.mockResolvedValue(batteryBatch({
    fail_safe:{state:"withheld",assessment:"passed",reasons:[reason],preview:[]},
  }));
  render(<PerceptaMessages siteId="house" siteName="RH18" onBack={()=>{}}/>);
  const panel = await screen.findByRole("region",{name:"Battery simulation"});
  expect(panel).toHaveTextContent("Discharge 0.4 kW");
  expect(panel).toHaveTextContent("Charge 1.6 kW");
  expect(panel).toHaveTextContent("Withheld · "+explanation);
  expect(panel).not.toHaveTextContent("Within simulated limits");
  expect(panel).toHaveTextContent("No dispatch");
});

it.each([
  {timestamp:"2024-01-01T00:00:00Z"}, {actions:[{}]}, {dispatch_authorized:true},
  {physical_validation:true}, {dispatched:true}, {mode:"enforce"},
  {fail_safe:{state:"passed",dispatch_authorized:true}},
])("excludes mismatched or active receipts from simulations (%o)", async extra => {
  api.mockResolvedValue(batteryBatch(extra));
  render(<PerceptaMessages siteId="house" siteName="RH25" onBack={()=>{}}/>);
  await screen.findByText("Receiving recent messages");
  expect(screen.queryByRole("region",{name:"Battery simulation"})).toBeNull();
});

it('does not present a missing minute as zero power or a passed evaluation', async () => {
  const data=batch();
  const first=data.messages[0];
  const observation_route = {
    timestamp:first.timestamp, mode:'observe', dispatched:false, dispatch_authorized:false,
    allocation_only:true, physical_validation:false, selected:null, native_minute:null,
    primary:{state:'missing_native_minute'}, shadow:{state:'disabled'}, fail_safe:{state:'no_proposal'}
  };
  api.mockResolvedValue({...data,messages:[{...first,calculations:{observation_route}}]});
  render(<PerceptaMessages siteId="house" siteName="RH42" onBack={()=>{}}/>);
  expect(await screen.findByText('No complete readings at decision time')).toBeInTheDocument();
  expect(screen.getByText('No primary proposal')).toBeInTheDocument();
  expect(screen.queryByText('Within allocation limits')).toBeNull();
});
