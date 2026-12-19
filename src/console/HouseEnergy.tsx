import {useCallback, useMemo, useState} from 'react';
import {VirtualBalance} from './VirtualBalance';
import {MeasurementChart} from './MeasurementChart';
import type {MeasurementChannel} from './measurementChannels';
import {compactPoints, type MeasurementPoint, type MeasurementSeries, type ReadingSource, type TimeWindow} from './measurementData';
import {type Feed, readJson} from './DeploymentFlow';

export interface HouseArchive {site:string; database:string; collection:string; meter?:string; exportMeter?:string; period?:number; zeroExport?:boolean; charging?:boolean}
type ArchiveLane = 'grid_in' | 'grid_out' | 'load' | 'solar' | 'price';
type Lane = ArchiveLane | 'grid_net';
type Series = MeasurementChannel & {id:Lane; color:string};
type Sample = Record<ArchiveLane,number|null> & {at:string;price_at?:string|null;partial:ArchiveLane[];source_readings?:Partial<Record<ArchiveLane, ReadingSource>>};
interface Interval {lane:'load'|'solar'|'price';start:string;end:string;value:number}
interface WindowPage {samples:Sample[];horizon:Interval[];next_cursor?:string|null}
const day = 86_400_000;

const series:Series[] = [
  {id:'grid_in',title:'Grid import',color:'#166d87',unit:'kW'},
  {id:'grid_out',title:'Grid export',color:'#a34578',unit:'kW'},
  {id:'grid_net',title:'Net grid consumption',color:'#397582',unit:'kW',note:'Grid import minus grid export. Negative values indicate net export.'},
  {id:'load',title:'Non-shiftable load',color:'#5361a8',unit:'kW',curve:'monotone',forecastEndpoint:'/forecast'},
  {id:'solar',title:'Solar production',color:'#ac741e',unit:'kW',curve:'monotone',forecastEndpoint:'/forecast'},
  {id:'price',title:'Electricity price',color:'#437c70',unit:'€/kWh',curve:'stepAfter',forecastEndpoint:'/forecast'}
];
export function forecastPoints(intervals:Interval[],now:number):MeasurementPoint[] {
  const points:MeasurementPoint[]=[];
  for(const lane of ['price','load','solar'] as const){
    let previousEnd=0;
    const add=(time:number, row?:Interval)=>points.push({
      channelId:lane,id:lane+'-'+time,timestamp:new Date(time).toISOString(),value:row?.value ?? null,
      ...(row && lane !== 'price' ? { period_start: row.start, period_end: row.end } : {}),
    });
    const rows=intervals.filter(r=>r.lane===lane && Date.parse(r.end)>now).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
    rows.forEach(row=>{
      const start=Math.max(now,Date.parse(row.start)),end=Date.parse(row.end);
      if (!Number.isFinite(start) || end <= start) return;
      if(previousEnd && previousEnd<start)add(previousEnd);
      // Both edges let the cursor pick the correct slot up to its exclusive end.
      // The first visible slot still represents the original full interval.
      add(start,row);
      if(end>start+1)add(end-1,row);
      previousEnd=end;
    });
  }
  return points;
}

export function cyclePoint(row: Sample, lane: Lane, zeroExport = false): MeasurementPoint {
  const inputs: ArchiveLane[] = lane === 'grid_net' ? (zeroExport ? ['grid_in'] : ['grid_in', 'grid_out']) : [lane];
  const sources = inputs.map(id => row.source_readings?.[id]);
  const source = sources.find(reading => reading?.status === 'reused')
    ?? (sources.every(reading => reading?.status === 'fresh') ? sources[0] : undefined);
  const exported = row.grid_out == null ? (zeroExport && row.grid_in != null ? 0 : null) : Math.abs(row.grid_out);
  const value = lane === 'grid_net' ? (row.grid_in == null || exported == null ? null : row.grid_in - exported)
    : lane === 'grid_out' ? (exported == null ? null : 0 - exported) : row[lane];
  const generated = inputs.some(id => row.partial.includes(id));
  return {
    channelId: lane, id: lane + '@' + row.at, timestamp: lane === 'price' ? row.price_at ?? row.at : row.at,
    value, source, generated, quality: generated ? 'partial' : undefined,
  };
}

async function readHouseWindow(prefix: string, query: URLSearchParams, range: TimeWindow, signal: AbortSignal) {
  const params = new URLSearchParams(query);
  params.set('from_ts', new Date(range.start).toISOString());
  params.set('until_ts', new Date(range.end).toISOString());
  const seen = new Set<string>();
  const samples: Sample[] = [];
  let horizon: Interval[] = [];
  for (;;) {
    const page = await readJson<WindowPage>(prefix + '/energy-window?' + params, signal);
    if (!seen.size) horizon = page.horizon;
    samples.push(...page.samples);
    if (!page.next_cursor) return { samples, horizon };
    if (seen.has(page.next_cursor)) throw new Error('Archive cursor repeated.');
    seen.add(page.next_cursor);
    params.set('cursor', page.next_cursor);
  }
}

function useHouseEnergyWindow(site: string, lanes: readonly Lane[], meter?: string, exportMeter?: string, zeroExport = false) {
  const prefix='/telemetry-api/api/measurements/sites/'+encodeURIComponent(site);
  return useCallback(async(path:string,signal:AbortSignal)=>{
    if(path==='/latest'){
      const feed=await readJson<Feed>(prefix+'/cycle-archive?limit=1&summary=true',signal);
      const cycle=feed.messages[0];
      return {points:[],point:cycle?{id:cycle.id,timestamp:cycle.timestamp,value:null}:undefined};
    }
    const query=new URL(path,'http://console.local').searchParams;
    query.delete('limit');query.delete('max_points');
    if(meter)query.set('grid_import',meter);
    if(exportMeter)query.set('grid_export',exportMeter);
    const range={start:Date.parse(query.get('from_ts')!),end:Date.parse(query.get('until_ts')!)};
    const { samples, horizon: published } = await readHouseWindow(prefix, query, range, signal);
    signal.throwIfAborted();
    const points = samples.flatMap(row => lanes.map(lane => cyclePoint(row, lane, zeroExport)));
    const horizon = forecastPoints(published, range.end);
    const budget=1200*lanes.length;
    return {points:compactPoints(points,range,budget),horizon,bucket_seconds:points.length>budget?(range.end-range.start)/200000:0};
  },[prefix,lanes,meter,exportMeter,zeroExport]);
}

const marketLanes = ['price'] as const;
const marketCycleSeconds = 60;
const marketSeries: Series[] = [
  {id:'price', title:'OMIE market price', color:'#437c70', unit:'€/kWh', expectedSeconds:marketCycleSeconds, curve:'stepAfter', forecastEndpoint:'/forecast'},
];
type MarketArchive = Pick<HouseArchive, 'database' | 'collection'>;
type PublishedPrice = { timestamp: string; period_end: string; value: number | null };

export function CommunityMarketPrice({ siteId, siteName, archive, read = readJson, clearCache }: { siteId: string; siteName: string; archive?: MarketArchive; read?: typeof readJson; clearCache?: () => void }) {
  const fallback = useHouseEnergyWindow(siteId, marketLanes);
  const base = archive && '/telemetry-api/api/measurements/percepta/'
    + encodeURIComponent(archive.database) + '/' + encodeURIComponent(archive.collection) + '/prices';
  const request = useCallback(async (path: string, signal: AbortSignal) => {
    if (!base || path === '/latest') return fallback(path, signal);
    const { pathname, searchParams: query } = new URL(path, 'http://console.local');
    const start = Date.parse(query.get('from_ts')!);
    const end = Date.parse(query.get('until_ts')!);
    try {
      const width = marketCycleSeconds * 1000;
      query.set('from_ts', new Date(Math.floor(start / width) * width).toISOString());
      query.set('until_ts', new Date(Math.ceil(end / width) * width).toISOString());
      if (pathname === '/chart' && end - start <= day) query.set('max_points', '600');
      const history = await read<MeasurementSeries>(base + pathname + '?' + query, signal);
      signal.throwIfAborted();
      // RH01 publishes an archived cycle each minute. Its historical price applies from the cycle start.
      const points = history.points.flatMap(point => {
        const timestamp = Date.parse(point.timestamp) - marketCycleSeconds * 1000;
        return timestamp >= start && timestamp < end
          ? [{ ...point, channelId: 'price', timestamp: new Date(timestamp).toISOString() }] : [];
      });
      return { ...history, points };
    } catch {
      signal.throwIfAborted();
      return fallback(path, signal);
    }
  }, [base, fallback, read]);
  const forecast = useCallback(async (_path: string, signal: AbortSignal): Promise<MeasurementSeries> => {
    const publication = await read<{ points: PublishedPrice[] }>(base + '/forecast', signal);
    const intervals: Interval[] = publication.points.flatMap(point => point.value == null ? []
      : [{ lane: 'price', start: point.timestamp, end: point.period_end, value: point.value }]);
    return { points: forecastPoints(intervals, Date.now()) };
  }, [base, read]);
  return <section className="surface chart-section">
    <p className="telemetry-calendar-hint">OMIE market reference · via {siteName}</p>
    <MeasurementChart title="OMIE market price" series={marketSeries} compactHeader startLive shaded initialDurationMs={day}
      inlineHorizon queryKey={siteId} request={request} endpoint="/series" latestEndpoint="/latest" onRefresh={clearCache}
      forecastEndpoint={base ? '/forecast' : undefined} forecastRequest={base ? forecast : undefined}
      expectedSeconds={marketCycleSeconds} forecastLabel="Published prices" />
  </section>;
}

export function HouseEnergy({archive}:{archive:HouseArchive}){
  const [prices,setPrices]=useState(false);
  const zeroExport = !!(archive.meter && !archive.exportMeter && archive.zeroExport);
  const hasNet = !!(archive.meter && (archive.exportMeter || zeroExport));
  const [selected,setSelected]=useState<Lane[]>(() => [
    ...(hasNet ? ['grid_net'] as const : archive.meter ? ['grid_in'] as const : archive.exportMeter ? ['grid_out'] as const : []),
    'load', 'solar',
  ]);
  const period=archive.period||60;
  const available=useMemo(()=>series.filter(s=>(s.id!=='grid_in'||archive.meter)&&(s.id!=='grid_out'||archive.exportMeter)&&(s.id!=='grid_net'||hasNet)).map(s=>({...s,expectedSeconds:period})),[archive.meter,archive.exportMeter,hasNet,period]);
  const viewSeries=useMemo(()=>available.filter(s=>prices===(s.id==='price')),[available,prices]);
  const active=useMemo(()=>viewSeries.filter(s=>prices||selected.includes(s.id)),[viewSeries,prices,selected]);
  const lanes = useMemo(() => available.map(({id}) => id), [available]);
  const request = useHouseEnergyWindow(archive.site, lanes, archive.meter, archive.exportMeter, zeroExport);
  return <section className="surface chart-section house-energy">
    <nav className="tabs" aria-label="Energy data view">{['Energy','Electricity price'].map((name,i)=><button key={name} aria-pressed={prices===!!i} className={prices===!!i?'active':''} onClick={()=>setPrices(!!i)}>{name}</button>)}</nav>
    {!prices && <div className="telemetry-series-legend" role="group" aria-label="Visible measurements">{available.filter(s=>s.id!=='price').map(s=><button key={s.id} title={s.note} aria-pressed={selected.includes(s.id)} onClick={()=>setSelected(ids=>ids.includes(s.id)?ids.filter(id=>id!==s.id):[...ids,s.id])}><i style={{background:s.color}}/>{s.title}</button>)}</div>}
    {!prices && archive.charging && <VirtualBalance site={archive.site}/>}
    {!prices && zeroExport && <p className="house-chart-context">Grid export assumed zero.</p>}
    <MeasurementChart title={prices?'Electricity price':'House energy'} series={active} horizonSeries={viewSeries} compactHeader shaded showMissingSeries={!prices} initialDurationMs={day} inlineHorizon startLive liveRefreshSeconds={30} refreshOverlapSeconds={45 * 60}
      queryKey={[archive.site,archive.meter,archive.exportMeter,zeroExport].join('/')} request={request} endpoint="/series" latestEndpoint="/latest" expectedSeconds={period} forecastLabel={prices?'Published prices':'Forecast'}/>
  </section>;
}
