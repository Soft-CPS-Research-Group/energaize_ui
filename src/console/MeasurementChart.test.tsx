import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeasurementChart } from './MeasurementChart';
vi.mock('../components/charts/TimeseriesPlot', () => ({ TimeseriesPlot: ({children, data}: {children: ReactNode; data: unknown[]}) => <div data-testid="chart-plot" data-points={JSON.stringify(data)}>Chart{children}</div> }));
vi.mock('recharts', () => ({ Area: () => <span data-testid="chart-shade"/>, Bar: () => null, Line: ({data,type}:{data:unknown[];type:string}) => <span data-testid="chart-series" data-curve={type} data-points={JSON.stringify(data)}/>, ReferenceArea: () => null, ReferenceLine: () => <span>Live boundary</span>, Tooltip: ({content}: {content: (state: {active:boolean; label:number}) => ReactNode}) =>
  <div data-testid="hover-quarter">{content({active:true, label:now + 9 * 60000})}</div>, XAxis: ({label}:{label:{value:string}}) => <span data-testid="x-axis-label">{label.value}</span>, YAxis: ({label}:{label:{value:string}}) => <span data-testid="y-axis-label">{label.value}</span> }));
const now = Date.parse('2026-10-11T12:00:00Z');
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
afterEach(() => vi.useRealTimers());
describe('Live chart lifecycle', () => {
  it('leaves a gap at zero on the reporting line and preserves the interval detail', async () => {
    const timestamps = [now - 3000, now - 2000, now - 1000];
    const point = (channelId: string, timestamp: number, value: number) => ({
      id: channelId + timestamp, channelId, timestamp: new Date(timestamp).toISOString(), value,
    });
    const request = async () => ({points: timestamps.flatMap((timestamp, index) => [
      point('reporting', timestamp, [50, 0, 49][index]), point('incomplete', timestamp, [2, 52, 3][index]),
    ])});
    render(<MeasurementChart title="Sensors" endpoint="/series" initialEnd={now} request={request}
      series={[
        { id: 'reporting', title: 'Channels reporting', color: 'green', unit: 'count', breakAtZero: true },
        { id: 'incomplete', title: 'Incomplete channels', color: 'gold', unit: 'count' },
      ]}
      inspectIntervals={{ barSeries: ['incomplete'], renderDetail: (result, timestamp) =>
        <p>{result.points.find(row => row.channelId === 'reporting' && Date.parse(row.timestamp) === timestamp)?.value} channels reporting in this interval</p>,
      }} />);
    await flush();
    const data = JSON.parse(screen.getByTestId('chart-plot').getAttribute('data-points')!);
    expect(data).toMatchObject([
      { reporting: 50, incomplete: 2 }, { reporting: null, incomplete: 52 }, { reporting: 49, incomplete: 3 },
    ]);
    fireEvent.keyDown(screen.getByLabelText('Measurement chart'), { key: 'ArrowLeft' });
    expect(screen.getByText('0 channels reporting in this interval')).toBeInTheDocument();
  });

  it('lets an in-flight Live read complete when the refresh timer fires', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const sample = { id: 'received', timestamp: new Date(now - 1000).toISOString(), value: 2 };
    let finish!: (value: { points: typeof sample[] }) => void;
    const request = vi.fn(async (_path: string, _signal: AbortSignal) =>
      new Promise<{ points: typeof sample[] }>(resolve => { finish = resolve; }));
    render(<MeasurementChart title="Grid" endpoint="/grid/series" request={request} startLive shaded />);
    await flush();
    const signal = request.mock.calls[0][1];
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(request).toHaveBeenCalledTimes(1);
    expect(signal.aborted).toBe(false);
    await act(async () => finish({ points: [sample] }));
    expect(screen.getByTestId('chart-series')).toHaveAttribute('data-points', expect.stringContaining('"value":2'));
    expect(screen.getByTestId('chart-shade')).toBeInTheDocument();
  });
  it('shows what is missing without conflating grid export and solar production', async () => {
    const timestamp = new Date(now - 60000).toISOString();
    const request = async () => ({ points: [
      { id: 'exported', channelId: 'grid_out', timestamp, value: 0 },
      { id: 'solar', channelId: 'solar', timestamp, value: null, generated: true },
    ] });
    render(<MeasurementChart title="House energy" endpoint="/energy/series" initialEnd={now} request={request} showMissingSeries
      series={[
        {id:'grid_out',title:'Grid export',unit:'kW',color:'purple'},
        {id:'solar',title:'Solar production',unit:'kW',color:'orange'},
      ]}/>);

    expect(await screen.findByText('No stored readings in this window for Solar production.')).toBeInTheDocument();
    expect(screen.queryByText(/No stored readings in this window for Grid export/)).not.toBeInTheDocument();
  });
  it('flags an incomplete archived interval and keeps its sample evidence', async () => {
    const request = vi.fn(async () => ({
      points: [{
        id: 'partial', timestamp: new Date(now - 900000).toISOString(), value: 0.3864,
        quality: 'partial', source_samples: 2, expected_source_samples: 3,
      }],
    }));
    render(<MeasurementChart title="Grid import" endpoint="/a/series" initialEnd={now} request={request} expectedSeconds={900} />);
    await flush();
    expect(screen.getByText('Some readings in this window are incomplete or unverified.')).toBeInTheDocument();
    expect(screen.getByTestId('chart-series')).toHaveAttribute('data-points', expect.stringContaining('2 of 3 source samples'));
  });
  it('retains source quality in chart data without adding a provenance banner', async () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    let generated = true;
    const request = vi.fn(async (path: string) => {
      const point = { id: 'latest', timestamp: new Date(Date.now() - 1000).toISOString(), value: 0, generated };
      return path.endsWith('/latest') ? { points: [], point } : { points: [point] };
    });
    render(<MeasurementChart title="Charger" endpoint="/a/series" latestEndpoint="/a/latest" request={request} expectedSeconds={15} />);
    await flush();
    expect(screen.getByRole('button', { name: 'Live' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(/Includes source-generated values/)).not.toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId('chart-series').getAttribute('data-points')!)[0].generated).toBe(true);
    generated = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(screen.queryByText(/Includes source-generated values/)).not.toBeInTheDocument();
  });
  it('polls only the incremental tail every 15 seconds and stops after unmount', async () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const request = vi.fn(async (path: string, _signal: AbortSignal) => path.endsWith('/latest')
      ? { points: [], point: { id: 'latest', timestamp: new Date(now - 15000).toISOString(), value: 4 } }
      : { points: [{ id: 'last', timestamp: new Date(Date.now() - 15000).toISOString(), value: 4 }] });
    const view = render(<MeasurementChart title="Import" endpoint="/capabilities/a/series" latestEndpoint="/capabilities/a/latest" request={request} expectedSeconds={15} />);
    await flush(); expect(screen.getByRole('button', { name: 'Live' })).toHaveAttribute('aria-pressed', 'true');
    const count = request.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(request.mock.calls.length).toBe(count + 1);
    const url = new URL(request.mock.calls[request.mock.calls.length - 1][0], 'http://local');
    expect(Date.parse(url.searchParams.get('until_ts')!) - Date.parse(url.searchParams.get('from_ts')!)).toBe(45000);
    expect(screen.getByRole('button', { name: 'Live' })).toHaveAttribute('aria-pressed', 'true');
    const signal = request.mock.calls[request.mock.calls.length - 1][1]; view.unmount(); expect(signal.aborted).toBe(true);
    const stopped = request.mock.calls.length; await act(async () => { await vi.advanceTimersByTimeAsync(45000); });
    expect(request).toHaveBeenCalledTimes(stopped);
  });
  it('queries the exact dates typed into the calendar controls', async () => {
    const request = vi.fn(async (_path: string, _signal: AbortSignal) => ({ points: [] }));
    render(<MeasurementChart title="Dates" endpoint="/a/series" initialEnd={now} request={request} />); await flush();
    fireEvent.click(screen.getByRole('button', { name: /10 Oct.*11 Oct/ }));
    fireEvent.input(screen.getByLabelText('Start date and time'), { target: { value: '2026-09-29T12:00' } });
    fireEvent.input(screen.getByLabelText('End date and time'), { target: { value: '2026-09-29T18:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply range' })); await flush();
    const path = request.mock.calls[request.mock.calls.length - 1][0];
    const params = new URL(path, 'http://local').searchParams;
    expect(Date.parse(params.get('from_ts')!)).toBe(Date.parse('2026-09-29T12:00'));
    expect(Date.parse(params.get('until_ts')!)).toBe(Date.parse('2026-09-29T18:00'));
  });
  it('keeps old history visible while waiting for current readings, then shows arriving live data', async () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const old = now - 11 * 86400000; let resumed = false;
    const request = vi.fn(async (path: string, _signal: AbortSignal) => {
      if (path.endsWith('/latest')) return { points: [], point: { id: 'old', timestamp: new Date(old).toISOString(), value: 4 } };
      const from = Date.parse(new URL(path, 'http://local').searchParams.get('from_ts')!);
      return { points: from < old ? [{ id: 'old', timestamp: new Date(old).toISOString(), value: 4 }] : resumed ? [{ id: 'new', timestamp: new Date(Date.now() - 1).toISOString(), value: 7 }] : [] };
    });
    render(<MeasurementChart title="Demo" endpoint="/a/series" latestEndpoint="/a/latest" request={request} expectedSeconds={15} />); await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Live' })); await flush();
    expect(screen.getByText(/No recent readings. Showing stored history/)).toBeInTheDocument();
    expect(screen.getByText('Chart')).toBeInTheDocument();
    expect(screen.queryByText('Live boundary')).not.toBeInTheDocument();
    resumed = true; await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(screen.queryByText(/No recent readings. Showing stored history/)).not.toBeInTheDocument();
    expect(screen.getByText('Live boundary')).toBeInTheDocument();
    expect(screen.getByTestId('chart-series').getAttribute('data-points')).toContain('"value":7');
  });
  it('uses two explicit day clicks, includes the full end day, and disables an incomplete range', async () => {
    const request = vi.fn(async (_path: string, _signal: AbortSignal) => ({ points: [] }));
    render(<MeasurementChart title="Calendar" endpoint="/a/series" initialEnd={Date.parse('2026-09-30T12:00:00Z')} request={request} />); await flush();
    fireEvent.click(screen.getByRole('button', { name: /29 Sept.*30 Sept/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Tuesday, September 22nd, 2026' }));
    expect(screen.getByRole('button', { name: 'Apply range' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Wednesday, September 23rd, 2026' }));
    expect(screen.getByLabelText('Start date and time')).toHaveValue('2026-09-22T00:00');
    expect(screen.getByLabelText('End date and time')).toHaveValue('2026-09-24T00:00');
    fireEvent.click(screen.getByRole('button', { name: 'Apply range' })); await flush();
    const params = new URL(request.mock.calls[request.mock.calls.length - 1][0], 'http://local').searchParams;
    expect(Date.parse(params.get('until_ts')!)).toBe(Date.parse('2026-09-24T00:00'));
  });
  it('aborts a stale response when the sensor changes', async () => {
    let oldSignal: AbortSignal | undefined;
    const request = vi.fn(async (path: string, signal: AbortSignal) => {
      if (path.includes('/a/')) { oldSignal = signal; return new Promise<{ points: [] }>(() => {}); }
      return { points: [] };
    });
    const view = render(<MeasurementChart title="A" endpoint="/a/series" initialEnd={now} request={request} />); await flush();
    view.rerender(<MeasurementChart title="B" endpoint="/b/series" initialEnd={now} request={request} />); await flush();
    expect(oldSignal?.aborted).toBe(true); expect(screen.getByRole('region',{name:'B chart'})).toBeInTheDocument();expect(request.mock.calls.some(([path])=>path.includes('/b/'))).toBe(true);
  });
});

it('labels time and physical units without the old footer or duplicate live control',async()=>{
 const request=vi.fn(async()=>({points:[{id:'a',timestamp:new Date(now-15000).toISOString(),value:4}]}));
 render(<MeasurementChart title="Power" unit="kW" endpoint="/power/series" initialEnd={now} request={request}/>);await flush();
 expect(screen.getByTestId('x-axis-label')).toHaveTextContent('Time (');
 expect(screen.getByTestId('y-axis-label')).toHaveTextContent('kW');
 expect(screen.queryByText('Drag to zoom')).not.toBeInTheDocument();
 expect(screen.getAllByRole('button',{name:'Live'})).toHaveLength(1);
});

it('shows published prices only in live mode and keeps them out of recorded readings',async()=>{
 vi.useFakeTimers();vi.setSystemTime(now);
 const observed={id:'observed',channelId:'price',timestamp:new Date(now-15000).toISOString(),value:.1};
 const request=vi.fn(async(path:string)=>path.endsWith('/latest')?{points:[],point:observed}:{points:[observed]});
 const horizon=vi.fn(async()=>({points:[{id:'p0',timestamp:new Date(now).toISOString(),value:.11},{id:'p1',timestamp:new Date(now+900000).toISOString(),value:.15}]}));
 render(<MeasurementChart title="Price" endpoint="/prices/series" latestEndpoint="/prices/latest" expectedSeconds={15} request={request} forecastEndpoint="/prices/forecast" forecastRequest={horizon} series={[{id:'price',title:'Price',unit:'EUR/kWh',color:'green',curve:'stepAfter',forecastEndpoint:'/prices/forecast'}]}/>);
 // Series data normally has channel IDs supplied by the workspace adapter.
 await flush();
 expect(horizon).toHaveBeenCalled();
 expect(screen.getByText('Published prices')).toBeInTheDocument();
 expect(screen.getAllByTestId('chart-series')).toHaveLength(2);
 fireEvent.click(screen.getByRole('button',{name:'Live'}));await flush();
 expect(screen.queryByText('Published prices')).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Live'})).toHaveAttribute('aria-pressed','false');
});

it('waits for the archive response before declaring the initial window empty',async()=>{
 let resolveLatest!:(value:{points:[]})=>void;
 const latest=new Promise<{points:[]}>(resolve=>{resolveLatest=resolve;});
 const { container } = render(<MeasurementChart title="Meter" endpoint="/series" latestEndpoint="/latest" request={path=>path==='/latest'?latest:Promise.resolve({points:[]})}/>);
 expect(container.querySelector('.telemetry-loading-wave')).toBeInTheDocument();
 expect(screen.getByText('Loading measurements')).toHaveClass('chart-sr-only');
 expect(screen.queryByText('No readings in this window')).toBeNull();
 await act(async()=>resolveLatest({points:[]}));
 expect(await screen.findByText('No readings in this window')).toBeInTheDocument();
 expect(container.querySelector('.telemetry-loading-wave')).not.toBeInTheDocument();
});

it('keeps the observed chart when the price source publishes no future intervals',async()=>{
 vi.useFakeTimers();vi.setSystemTime(now);
 const point={id:'meter',timestamp:new Date(now-15000).toISOString(),value:.14};
 const request=vi.fn(async(path:string)=>path.endsWith('/latest')?{points:[],point}:{points:[point]});
 const forecast=vi.fn(async()=>({points:[point]}));
 render(<MeasurementChart title="OMIE" unit="EUR/kWh" endpoint="/prices/series" latestEndpoint="/prices/latest" request={request} forecastEndpoint="/prices/forecast" forecastRequest={forecast}/>);
 await flush();
 expect(forecast).toHaveBeenCalled();
 expect(screen.getByText('No published prices in this window')).toBeInTheDocument();
 expect(screen.getAllByTestId('chart-series')).toHaveLength(1);
 expect(screen.queryByText('Published prices', {exact:true})).not.toBeInTheDocument();
});

it('keeps the observed chart when the price source publishes no future intervals',async()=>{
 vi.useFakeTimers();vi.setSystemTime(now);
 const point={id:'meter',timestamp:new Date(now-15000).toISOString(),value:.14};
 const request=vi.fn(async(path:string)=>path.endsWith('/latest')?{points:[],point}:{points:[point]});
 const forecast=vi.fn(async()=>({points:[point]}));
 render(<MeasurementChart title="OMIE" unit="EUR/kWh" endpoint="/prices/series" latestEndpoint="/prices/latest" request={request} forecastEndpoint="/prices/forecast" forecastRequest={forecast}/>);
 await flush();
 expect(forecast).toHaveBeenCalled();
 expect(screen.getByText('No published prices in this window')).toBeInTheDocument();
 expect(screen.getAllByTestId('chart-series')).toHaveLength(1);
 expect(screen.queryByText('Published prices', {exact:true})).not.toBeInTheDocument();
});

it('keeps the house forecast constant until the end of the quarter and shows the equivalent energy', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(now + 4 * 60000);
  const iso = (minutes: number) => new Date(now + minutes * 60000).toISOString();
  const request = async () => ({
    points: [{ id: 'real', channelId: 'load', timestamp: iso(-1), value: 3 }],
    horizon: [
      { id: 'first', channelId: 'load', timestamp: iso(4), value: 2, period_start: iso(0), period_end: iso(15) },
      { id: 'next', channelId: 'load', timestamp: iso(15), value: 4, period_start: iso(15), period_end: iso(30) },
    ],
  });
  render(<MeasurementChart title="House energy" request={request} endpoint="/series" startLive inlineHorizon forecastLabel="Forecast"
    series={[{id:'load',title:'Load',unit:'kW',color:'navy',curve:'monotone',forecastEndpoint:'/forecast'}]}/>);
  await flush();
  expect(screen.getByText(/Forecast received by Percepta/)).toBeInTheDocument();
  const lines = screen.getAllByTestId('chart-series');
  expect(lines[0]).toHaveAttribute('data-curve','monotone');
  expect(lines[1]).toHaveAttribute('data-curve','stepAfter');
  expect(screen.getByTestId('hover-quarter')).toHaveTextContent('2 kW');
  expect(screen.getByTestId('hover-quarter')).toHaveTextContent('0.5 kWh');
});

it('replaces provisional history when the collector settles an earlier quarter', async () => {
  vi.useFakeTimers().setSystemTime(now);
  const recent = new Date(now - 20 * 60000).toISOString();
  const older = new Date(now - 55 * 60000).toISOString();
  const request = vi.fn(async (_path:string) => ({points: [{id:'old',timestamp:older,value:5},{id:'rev',timestamp:recent,value:3}]}))
    .mockResolvedValueOnce({ points:[{id:'old',timestamp:older,value:5},{id:'rev',timestamp:recent,value:7}] });
  render(<MeasurementChart title="House" endpoint="/series" startLive request={request} expectedSeconds={60}
    initialDurationMs={86400000} liveRefreshSeconds={30} refreshOverlapSeconds={2700} />);
  await flush();
  request.mockResolvedValueOnce({points:[{id:'rev',timestamp:recent,value:3}]});
  await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
  expect(new URL(request.mock.calls[1][0], 'https://console.test').searchParams.get('from_ts')).toBe(new Date(now - 45*60000).toISOString());
  const rows = JSON.parse(screen.getByTestId('chart-plot').getAttribute('data-points')!);
  expect(rows.map((r:{value:number})=>r.value).filter((v:number|null)=>v!=null)).toEqual([5,3]);
});

it('keeps the rolling point distinct and drops it when leaving Live', async () => {
  vi.useFakeTimers().setSystemTime(now);
  const previewUntil = now - 60000;
  const fixed = {id:'quarter',timestamp:new Date(now-900000).toISOString(),value:2};
  const request = vi.fn(async (path:string) => path.includes('live=1') ?
    {points:[fixed,{id:'preview',timestamp:new Date(previewUntil).toISOString(),value:3}],previewUntil} :
    {points:[fixed]});
  render(<MeasurementChart title="Community" endpoint="/series" liveEndpoint="/series?live=1" startLive
    request={request} markLastReading expectedSeconds={900} />);
  await flush();
  expect(screen.getByText(/Provisional · last 15 min/)).toBeInTheDocument();
  expect(screen.getAllByTestId('chart-series')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button',{name:'Live'}));
  await flush();
  expect(screen.queryByText(/Provisional/)).not.toBeInTheDocument();
  expect(screen.getAllByTestId('chart-series')).toHaveLength(1);
  expect(request.mock.calls.at(-1)?.[0]).not.toContain('live=1');
});
