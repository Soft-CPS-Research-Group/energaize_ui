import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, History, Link2, Radio, RefreshCw, X } from 'lucide-react';
import { DayPicker, type DateRange } from 'react-day-picker';
import { Line, ReferenceArea, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { resolveAxisTickStepMs } from '../utils/timeseriesGranularity';
import { TimeseriesPlot } from '../components/charts/TimeseriesPlot';
import type { MeasurementChannel } from './measurementChannels';
import { compactPoints, incomplete, loadWindow, mergeWindow, plotRows, splitProvenance, type MeasurementRequest, type MeasurementSeries, type TimeWindow } from './measurementData';

export interface MeasurementChartProps {
  compactHeader?: boolean; initialDurationMs?: number; startLive?: boolean; inlineHorizon?: boolean;
  contractSchedule?: boolean; horizonSeries?: MeasurementChannel[]; showMissingSeries?: boolean;
  showLatest?: boolean; forecastLabel?: string; forecastEndpoint?: string; forecastRequest?: MeasurementRequest; activityEndpoint?: string; onWindowChange?: (range: TimeWindow | null) => void;
  incremental?: boolean; queryKey?: string; series?: (MeasurementChannel & {color: string})[];
  request: MeasurementRequest; endpoint?: string; latestEndpoint?: string; initialEnd?: number;
  title: string; unit?: string; note?: string; expectedSeconds?: number | null;
  onLink?: () => void; onUnlink?: () => void;
}
const presets = [{ label: '1h', ms: 3600000 }, { label: '6h', ms: 21600000 }, { label: '24h', ms: 86400000 }, { label: '7d', ms: 604800000 }, { label: '30d', ms: 2592000000 }];
const date = (t: number, time = true) => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) });
const localInput = (t: number) => { const d = new Date(t); return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const axisId = (channel: Pick<MeasurementChannel, 'id' | 'unit'>) =>
  channel.unit && !/unconfirmed|unknown/i.test(channel.unit) ? channel.unit : channel.id;
type AxisDomain = [number, number];
type LoadedWindow = {range: TimeWindow; data: MeasurementSeries; queryKey?: string; refresh: number; seriesIds?: string[]};
const isolatedReading = (rows: {value: number | null}[], index: number) =>
  rows[index]?.value != null && rows[index - 1]?.value == null && rows[index + 1]?.value == null;
function measurementDomain(min: number, max: number): AxisDomain {
  const span = max - min || Math.abs(max) * .1 || 1;
  const magnitude = 10 ** Math.floor(Math.log10(span / 4));
  const step = ([1, 2, 2.5, 5, 10].find(v => v * magnitude >= span / 4) ?? 10) * magnitude;
  const lower = Math.floor(min / step) * step;
  const upper = Math.ceil(max / step) * step;
  return lower === upper ? [lower - step, upper + step] : [lower, upper];
}
export function MeasurementChart(props: MeasurementChartProps) {
  const [externalForecast, setForecast] = useState<{source?: string; points: MeasurementSeries['points']}>({points:[]});
  const [forecastRead,setForecastRead]=useState<{key:string;failed:boolean}>();
  const [duration, setDuration] = useState(props.initialDurationMs || 3600000), [live, setLive] = useState(false);
  const [range, setRange] = useState<TimeWindow | null>(null), [result, setResult] = useState<MeasurementSeries>({ points: [] });
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [progress, setProgress] = useState(0), [refresh, setRefresh] = useState(0);
  const [picker, setPicker] = useState(false), [draft, setDraft] = useState<DateRange>(), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [selectingEnd, setSelectingEnd] = useState(false);
  const [liveStarted, setLiveStarted] = useState<number | null>(null);
  const [retainedHistory, setRetainedHistory] = useState<LoadedWindow | null>(null);
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null);
  const [scale, setScale] = useState<{ window: string; domains: Map<string, AxisDomain> }>({window:'',domains:new Map()});
  const cache = useRef<LoadedWindow>();
  const latestRequest = useRef<AbortController>();
  const cancelLatest = () => latestRequest.current?.abort();
  useEffect(() => () => latestRequest.current?.abort(), []);
  const requestRef = useRef(props.request); requestRef.current = props.request;
  const durationRef = useRef(duration); durationRef.current = duration;
  // Initialise at the latest stored window, explicitly labelled Historical. Live always uses wall time.
  useEffect(() => {
    const controller = new AbortController(); let mounted = true;
    cache.current = undefined; setResult({ points: [] }); setRange(null); setError(''); setRetainedHistory(null); setLiveStarted(null); setLive(false);
    async function initialise() {
      try {
        const last = !props.startLive && props.latestEndpoint ? await requestRef.current(props.latestEndpoint, controller.signal) : null;
        const fresh = !props.contractSchedule && (!!props.startLive || !props.initialEnd && !!last?.point && Date.now() - Date.parse(last.point.timestamp) <= (props.expectedSeconds || 15) * 3000);
        const end = props.initialEnd || (fresh ? Date.now() : last?.point ? Date.parse(last.point.timestamp) + 1 : Date.now());
        if (mounted) { setLiveStarted(fresh ? Date.now() : null); setLive(fresh); setRange({ start: end - durationRef.current, end }); }
      } catch (e) { if (mounted) setError((e as Error).message); }
    }
    if (props.endpoint) void initialise();
    return () => { mounted = false; controller.abort(); };
  }, [props.endpoint, props.latestEndpoint, props.initialEnd, props.startLive]);
  useEffect(() => { if (props.contractSchedule) setLive(false); }, [props.contractSchedule]);
  useEffect(() => {
    if (!live) return;
    const tick = () => { if (!document.hidden) { const end = Date.now(); setRange({ start: end - duration, end }); } };
    const timer = setInterval(tick, 15000); document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [live, duration]);
  useEffect(() => {
    if (!range || !props.endpoint) return;
    if (!props.inlineHorizon && props.series && !props.series.length) { setLoading(false); setError(''); return; }
    const previous = cache.current;
    const seriesIds = props.series?.map(series => series.id);
    if (seriesIds && previous?.range === range && previous.refresh === refresh && !previous.data.errors?.length &&
        seriesIds.every(id => previous.seriesIds?.includes(id))) {
      cache.current = {...previous, queryKey:props.queryKey};
      setResult({...previous.data});
      setError(''); setLoading(false);
      return;
    }
    const controller = new AbortController(); let mounted = true;
    setLoading(true); setProgress(0); setError('');
    const incremental = props.incremental !== false && live && previous && previous.queryKey === props.queryKey && previous.range.start <= range.start && previous.range.end >= range.start && previous.range.end < range.end;
    const queryRange = incremental ? { start: Math.max(range.start, previous.range.end - Math.max(30000,(props.expectedSeconds || 15)*2000)), end: range.end } : range;
    void loadWindow(requestRef.current, props.endpoint, queryRange, controller.signal, count => { if (mounted) setProgress(count); }).then(data => {
      if (!mounted) return;
      if (incremental) {
        const merged = mergeWindow(previous.data.points, data.points, range);
        data = { ...data, points: compactPoints(merged, range, props.inlineHorizon ? 6000 : 1200), sample_count: undefined,
          resolution: previous.data.resolution, bucket_seconds: Math.max(previous.data.bucket_seconds || 0, merged.length > 1200 ? (range.end - range.start) / 240000 : 0),
          generated_count: undefined, partial_count: undefined };
      }
      cache.current = { range, data, queryKey: props.queryKey, refresh, seriesIds }; setResult(data);
    }).catch(e => { if (mounted && !controller.signal.aborted) setError((e as Error).message); }).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; controller.abort(); };
  }, [range, props.endpoint, props.queryKey, live, refresh]);
  // Old demonstration data must remain explicitly historical while we watch the
  // current window. Never stretch September timestamps into today's Live axis.
  const showingRetained = !!(live && retainedHistory && range && retainedHistory.range.end < range.start && !result.points.some(p => Date.parse(p.timestamp) >= range.start && typeof p.value === 'number'));
  const displayResult = showingRetained ? retainedHistory!.data : result;
  const displayRange = showingRetained ? retainedHistory!.range : range;
  useEffect(() => { props.onWindowChange?.(displayRange); }, [displayRange, props.onWindowChange]);
  useEffect(() => {
    if (!live || !props.forecastEndpoint || !props.forecastRequest || !range) { setForecast({points:[]}); setForecastRead(undefined); return; }
    const controller=new AbortController();
    const key=(props.queryKey || props.forecastEndpoint)+'@'+range.end;
    void props.forecastRequest(props.forecastEndpoint,controller.signal).then(data=>{
      if(!controller.signal.aborted){setForecast({source:props.forecastEndpoint,points:data.points});setForecastRead({key,failed:false});}
    }).catch(()=>{if(!controller.signal.aborted){setForecast({points:[]});setForecastRead({key,failed:true});}});
    return()=>controller.abort();
  },[live,props.forecastEndpoint,range?.end,props.forecastRequest,props.queryKey]);
  const horizonSeries = props.horizonSeries || props.series;
  const forecast = useMemo(() => props.inlineHorizon
    ? (displayResult.horizon ?? []).filter(p => horizonSeries?.some(s => s.id === p.channelId && s.forecastEndpoint))
    : externalForecast.source === props.forecastEndpoint ? externalForecast.points : [],
    [props.inlineHorizon, displayResult.horizon, horizonSeries, props.forecastEndpoint, externalForecast]);
  const forecastEnd = useMemo(() => {
    if (!live || showingRetained || !displayRange) return null;
    const limit = displayRange.end + Math.min(duration, 86400000);
    const last = forecast.reduce((end, point) => {
      const time = Date.parse(point.timestamp);
      return typeof point.value === 'number' && Number.isFinite(point.value) && time <= limit ? Math.max(end, time) : end;
    }, displayRange.end);
    return last > displayRange.end ? last : null;
  }, [live, showingRetained, displayRange, duration, forecast]);
  const axisRange=displayRange ? {...displayRange,end:forecastEnd||displayRange.end} : null;
  const plotSeries = useMemo(() => {
    const channels = props.series || [{ id: 'value', title: props.title, unit: props.unit, expectedSeconds: props.expectedSeconds, color: 'var(--brand)',forecastEndpoint:props.forecastEndpoint,curve:undefined,note:undefined }];
    return channels.map(c => ({
      ...c,
      forecastRows: (c.forecastEndpoint && forecastEnd ? forecast : [])
        .filter(p => displayRange && (!p.channelId || p.channelId === c.id) && Date.parse(p.timestamp) >= displayRange.end - 900000 && Date.parse(p.timestamp) <= forecastEnd!)
        .map(p => {
          const value = typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null;
          return {epochMs:Math.max(displayRange?.end || 0,Date.parse(p.timestamp)), value, generated:p.generated, source:p.source, [c.id]:value};
        }),
      rows: plotRows({ ...displayResult, points: props.series ? displayResult.points.filter(p => p.channelId === c.id) : displayResult.points }, c.expectedSeconds).map(r => ({ ...r, [c.id]: r.value })),
    }));
  }, [displayResult, props.series, props.title, props.unit, props.expectedSeconds, props.forecastEndpoint, forecast, forecastEnd, displayRange]);
  const rows = useMemo(() => plotSeries.flatMap(c => c.rows).sort((a, b) => a.epochMs - b.epochMs), [plotSeries]);
  const unitGroups = useMemo(() => {
    const groups = new Map<string, typeof plotSeries>();
    plotSeries.forEach(c => { const key = axisId(c); groups.set(key, [...(groups.get(key) || []), c]); });
    return [...groups.values()];
  }, [plotSeries]);
  const scaleWindow = !displayRange ? '' : live && !showingRetained
    ? `live:${liveStarted}:${duration}` : `history:${displayRange.start}:${displayRange.end}`;
  const matchingWindow = showingRetained || cache.current?.range === displayRange;
  const missingSeries = props.showMissingSeries && matchingWindow && !loading && !error
    ? plotSeries.filter(c => !c.rows.some(row => row.value != null)).map(c => c.title)
    : [];
  // Series visibility does not reset a unit's scale. It can expand when readings
  // exceed its bounds, and is recalculated for an explicitly different window.
  const domains = useMemo(() => {
    const retained = scale.window === scaleWindow;
    const previous = retained || !matchingWindow ? scale.domains : new Map<string, AxisDomain>();
    if (!matchingWindow || !scaleWindow) return previous;
    let next = previous;
    unitGroups.forEach(group => {
      const key = axisId(group[0]), prior = previous.get(key);
      let min = Infinity, max = -Infinity;
      for (const series of group) for (const row of [...series.rows, ...series.forecastRows]) {
        if (row.value != null) { min = Math.min(min, row.value); max = Math.max(max, row.value); }
      }
      if (!Number.isFinite(min) || (prior && min >= prior[0] && max <= prior[1])) return;
      const fresh = measurementDomain(min, max);
      const domain: AxisDomain = prior ? [Math.min(fresh[0], prior[0]), Math.max(fresh[1], prior[1])] : fresh;
      if (prior && prior[0] === domain[0] && prior[1] === domain[1]) return;
      if (next === previous) next = new Map(previous);
      next.set(key, domain);
    });
    return next;
  }, [scale, scaleWindow, matchingWindow, unitGroups]);
  useEffect(() => {
    if (matchingWindow && scaleWindow && (scale.window !== scaleWindow || scale.domains !== domains)) setScale({window:scaleWindow,domains});
  }, [matchingWindow, scaleWindow, scale, domains]);
  const ticks = useMemo(() => { if (!axisRange) return []; const step = resolveAxisTickStepMs(axisRange.start, axisRange.end, 60000); const values: number[] = []; for (let t = Math.ceil(axisRange.start / step) * step; t < axisRange.end; t += step) values.push(t); return values; }, [axisRange?.start, axisRange?.end]);
  const numeric = rows.filter(r => r.value !== null), last = numeric[numeric.length - 1];
  const hasFuture = plotSeries.some(series => series.forecastRows.some(row => row.value !== null));
  const stale = live && (!last || Date.now() - last.epochMs > Math.max(props.expectedSeconds || 15, displayResult.bucket_seconds || 0) * 3000);
  const historyPending = !cache.current || cache.current.queryKey!==props.queryKey || cache.current.range!==range;
  const forecastPending = !!(live && props.forecastEndpoint && forecastRead?.key!==((props.queryKey || props.forecastEndpoint)+'@'+range?.end));
  const awaiting = loading || historyPending || forecastPending;
  const horizonLabel = props.forecastLabel || 'Published prices';
  const horizonExpected = live && !showingRetained && (props.forecastEndpoint || (props.inlineHorizon && props.series?.some(c => c.forecastEndpoint)));
  const horizonStatus = hasFuture ? horizonLabel + ' available' : forecastPending || (props.inlineHorizon && historyPending) ? 'Checking future data…'
    : forecastRead?.failed ? 'Future data unavailable' : horizonLabel === 'Forecast' ? 'No forecast in this window' : 'No published prices in this window';
  const sourceMode = props.contractSchedule ? 'Contract schedule' : live ? undefined : 'Historical';
  const sourceDetail = props.contractSchedule ? (awaiting ? 'Calculating tariff…' : 'Calculated from the saved tariff')
    : !range ? 'Checking the latest stored reading…' : historyPending || loading ? 'Reading stored measurements…'
      : last ? `Last reading ${date(last.epochMs)}` : 'No stored samples returned';
  const toggleLive = () => {
    cancelLatest();
    if (live) { if (showingRetained) { setRange(retainedHistory!.range); setResult(retainedHistory!.data); cache.current = retainedHistory!; } setLive(false); return; }
    setRetainedHistory(cache.current?.data.points.length ? cache.current : null);
    const end=Date.now(); setRange({start:end-duration,end}); setLiveStarted(end); setLive(true);
  };
  const choose = (ms: number) => { cancelLatest(); setDuration(ms); if (showingRetained) setLive(false); const end = live && !showingRetained ? Date.now() : displayRange?.end || Date.now(); setRange({ start: end - ms, end }); };
  const shift = (direction: number) => { cancelLatest(); if (displayRange) { setLive(false); const delta = displayRange.end - displayRange.start; setRange({ start: displayRange.start + delta * direction, end: displayRange.end + delta * direction }); } };
  const openPicker = () => { if (displayRange) { setFrom(localInput(displayRange.start)); setTo(localInput(displayRange.end)); setDraft({ from: new Date(displayRange.start), to: new Date(displayRange.end - 1) }); } setSelectingEnd(false); setPicker(!picker); };
  const selectDay = (day: Date) => {
    const selected = new Date(day); selected.setHours(0, 0, 0, 0);
    if (!selectingEnd || !draft?.from) { setDraft({ from: selected }); setFrom(localInput(+selected)); setTo(''); setSelectingEnd(true); return; }
    const first = new Date(Math.min(+draft.from, +selected)), last = new Date(Math.max(+draft.from, +selected));
    const until = new Date(last); until.setDate(until.getDate() + 1);
    setDraft({ from: first, to: last }); setFrom(localInput(+first)); setTo(localInput(+until)); setSelectingEnd(false);
  };
  const editDates = (start: string, end: string) => {
    setFrom(start); setTo(end); setSelectingEnd(false);
    setDraft({ from: Number.isFinite(Date.parse(start)) ? new Date(start) : undefined, to: Number.isFinite(Date.parse(end)) ? new Date(Date.parse(end) - 1) : undefined });
  };
  const latestWindow = async () => {
    cancelLatest(); const controller = new AbortController(); latestRequest.current = controller;
    try {
      setError('');
      const last = props.latestEndpoint ? await requestRef.current(props.latestEndpoint, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])) : null;
      if (controller.signal.aborted) return;
      const end = props.initialEnd || (last?.point ? Date.parse(last.point.timestamp) + 1 : Date.now());
      setLive(false); setRange({ start: end - durationRef.current, end });
    } catch (e) { if (!controller.signal.aborted) setError((e as Error).message); }
  };
  const validDraft = Date.parse(to) > Date.parse(from) && Date.parse(to) - Date.parse(from) <= 31 * 86400000;
  const applyDates = () => { if (!validDraft) return; cancelLatest(); setLive(false); setRange({ start: Date.parse(from), end: Date.parse(to) }); setDuration(Date.parse(to) - Date.parse(from)); setPicker(false); };
  const zoom = () => { cancelLatest(); if (drag && Math.abs(drag.end - drag.start) >= 1000) { setLive(false); const next = { start: Math.min(drag.start, drag.end), end: Math.max(drag.start, drag.end) }; setRange(next); setDuration(next.end - next.start); } setDrag(null); };
  return <div className="telemetry-workspace" role="region" aria-label={`${props.title} chart`}>
    <div className="telemetry-toolbar"><div className="telemetry-presets" role="group" aria-label="Time window">{presets.map(p => <button key={p.label} className={duration === p.ms ? 'is-active' : ''} onClick={() => choose(p.ms)}>{p.label}</button>)}</div>
      <div className="telemetry-tools"><button aria-label="Previous window" onClick={() => shift(-1)} disabled={!range}><ChevronLeft size={16} /></button><button aria-label="Next window" onClick={() => shift(1)} disabled={!displayRange || displayRange.end >= Date.now()}><ChevronRight size={16} /></button>
      <button className="telemetry-date" onClick={openPicker} aria-expanded={picker}><CalendarDays size={15} />{displayRange ? `${date(displayRange.start)} — ${date(displayRange.end)}` : 'Select dates'}</button>
      <button aria-label="Latest stored window" title="Latest stored window" onClick={() => void latestWindow()} disabled={!props.latestEndpoint}><History size={15} /></button><button title={props.contractSchedule ? 'Fixed tariff from the saved contract' : live ? stale ? "Waiting for new readings · checking every 15 seconds" : "Receiving source updates · checking every 15 seconds" : "Follow incoming readings"} className={live ? 'is-active' : ''} aria-pressed={live} onClick={toggleLive} disabled={!props.endpoint || props.contractSchedule}><Radio size={15} />Live</button><button aria-label={props.contractSchedule ? 'Recalculate tariff' : 'Refresh measurements'} disabled={loading || !props.endpoint} onClick={() => { if (!range) void latestWindow(); else setRefresh(v => v + 1); }}><RefreshCw size={15} className={loading ? 'is-refreshing' : ''} /></button></div>
      {picker && <div className="telemetry-calendar"><div className="telemetry-calendar-head"><strong>Choose a time window</strong><button aria-label="Close calendar" onClick={() => setPicker(false)}><X size={16} /></button></div>
        <p className="telemetry-calendar-hint">{selectingEnd ? 'Select the last day. Both days are included.' : 'Select a start day, then an end day.'}</p>
        <DayPicker mode="range" weekStartsOn={1} selected={draft} defaultMonth={draft?.from} onSelect={() => {}} onDayClick={selectDay} />
        <div className="telemetry-date-fields"><label>From<input aria-label="Start date and time" type="datetime-local" value={from} onInput={e => editDates(e.currentTarget.value, to)} onChange={e => editDates(e.target.value, to)} /></label><label>Until<input aria-label="End date and time" type="datetime-local" value={to} onInput={e => editDates(from, e.currentTarget.value)} onChange={e => editDates(from, e.target.value)} /></label></div><div className="telemetry-calendar-foot"><small>Local time · end time is exclusive · max. 31 days</small><button disabled={!validDraft} onClick={applyDates}>Apply range</button></div></div>}
    </div>
    {props.endpoint && (sourceMode || horizonExpected) && (!props.series || props.series.length > 0) && <div className="telemetry-source-status" role="status">
      {sourceMode && <><strong>{sourceMode}</strong><span>{error ? 'Read failed' : sourceDetail}</span></>}
      {horizonExpected && <span className="telemetry-horizon-status" data-present={hasFuture}>{horizonStatus}</span>}
    </div>}
    {numeric.length > 0 && missingSeries.length > 0 && <p className="telemetry-calendar-hint" role="status">No stored readings in this window for {missingSeries.join(', ')}.</p>}
    {props.showLatest && numeric.length>0 && <div className="energy-latest-values">{plotSeries.map(series=>{
      const values=series.rows.filter(r=>r.value!==null);
      const reading=values[values.length-1];
      if(!reading)return null;
      const unchanged=series.id==='import' && !!reading.value && values.length>=15 && reading.epochMs-values[0].epochMs>=14*60000 && series.rows.every(r=>r.value===reading.value);
      return <div key={series.id}><small><i style={{background:series.color}}/>{series.title}</small><strong>{reading.value!.toLocaleString('en-GB',{maximumSignificantDigits:5})} {series.unit}</strong><time>{date(reading.epochMs)}</time>{unchanged && <span>Same value throughout this window</span>}</div>;
    })}</div>}
    {props.showLatest && props.note && <p className="telemetry-calendar-hint">{props.note}</p>}
    {!props.compactHeader && !historyPending && !numeric.length && hasFuture && <p role="status">Only the published horizon is available in this window.</p>}
    {showingRetained && <div className="telemetry-live-context" role="status">No recent readings. Showing stored history from {date(displayRange!.start)} to {date(displayRange!.end)}.</div>}
    {displayResult.errors?.length ? <p className="telemetry-series-errors" role="status">{displayResult.errors.join(' · ')}</p> : null}
    {!props.compactHeader && ((displayResult.partial_count ?? 0) > 0 || displayResult.points.some(incomplete)) &&
      <p className="telemetry-live-context" role="status">Some readings in this window are incomplete or unverified.</p>}
    {props.series && !props.series.length ? <div className="telemetry-empty"><h3>Select a measurement</h3><p>Choose a series to display.</p></div> : !props.endpoint ? <div className="telemetry-empty"><Link2 size={26} /><h3>No measurement source linked</h3><p>Connect this sensor to a stored field to see its readings.</p></div> : error ? <div className="telemetry-empty" role="alert"><h3>Could not load measurements</h3><p>{error}</p><button onClick={() => { if (!range) void latestWindow(); else setRefresh(v => v + 1); }}>Retry</button></div> : !numeric.length && !hasFuture ? (awaiting ? <div className="telemetry-loading" role="status">
      <div className="telemetry-loading-grid" aria-hidden="true" />
      <div className="telemetry-loading-ticks" aria-hidden="true">{[0, 1, 2, 3, 4].map(tick => <i key={tick} className="workspace-skeleton" />)}</div>
      <p>Loading measurements{progress ? ` · ${progress.toLocaleString()} samples` : ''}</p>
    </div> : <div className="telemetry-empty"><Radio size={26} /><h3>{displayResult.errors?.length ? 'No readings from available sources' : 'No readings in this window'}</h3><p>{live ? 'Live is on. New readings will appear here automatically.' : 'Choose another period or turn on Live.'}</p></div>) : <div className="telemetry-canvas" aria-label="Measurement chart">
      {unitGroups.map((group) => <div className="telemetry-unit-plot" key={axisId(group[0])}>

      <TimeseriesPlot data={group.flatMap(c => c.rows).sort((a, b) => a.epochMs - b.epochMs)} height={330} margin={{ top: 18, right: 24, left: 14, bottom: 28 }} onMouseDown={s => { const t = Number(s.activeLabel); if (Number.isFinite(t)) setDrag({ start: t, end: t }); }} onMouseMove={s => { const t = Number(s.activeLabel); if (drag && Number.isFinite(t)) setDrag({ ...drag, end: t }); }} onMouseUp={zoom} onMouseLeave={() => setDrag(null)}>
        <XAxis height={48} label={{ value: `Time (${Intl.DateTimeFormat().resolvedOptions().timeZone})`, position: "insideBottom", offset: -16, fill: "var(--muted)", fontSize: 11 }} type="number" dataKey="epochMs" scale="time" ticks={ticks} domain={axisRange ? [axisRange.start, axisRange.end + (live && !showingRetained ? Math.min(300000, duration * .05) : 0)] : ['dataMin', 'dataMax']} allowDataOverflow axisLine={false} tickLine={false} minTickGap={65} tick={{ fontSize: 11, fill: 'var(--muted)' }} tickMargin={14} tickFormatter={v => duration > 86400000 ? date(v, duration <= 3 * 86400000) : new Date(v).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} />
        <YAxis label={{ value: group[0].unit || "Unit unconfirmed", angle: -90, position: "insideLeft", fill: "var(--muted)", fontSize: 11 }} width={76} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--muted)' }} domain={domains.get(axisId(group[0])) || ['auto', 'auto']} allowDataOverflow tickFormatter={v => Number(v).toLocaleString('en-GB', { maximumSignificantDigits: 4, notation: Math.abs(v) >= 100000 ? 'compact' : 'standard' })} />
        <Tooltip content={({ active, label }) => {
          if (!active || !Number.isFinite(Number(label))) return null;
          const isFuture = !!forecastEnd && !!displayRange && Number(label) >= displayRange.end;
          const hits = group.map(c => {
            const pool=isFuture ? c.forecastRows : c.rows;
            const nearest = pool.reduce<(typeof c.rows)[number] | null>((best, row) => c.curve==='stepAfter' ? (row.epochMs<=Number(label)&&(!best||row.epochMs>best.epochMs)?row:best) : (!best || Math.abs(row.epochMs - Number(label)) < Math.abs(best.epochMs - Number(label)) ? row : best), null);
            const tolerance = Math.max(pool===c.forecastRows ? 900000 : 0, (c.expectedSeconds || 0) * 1500, (displayResult.bucket_seconds || 0) * 2000);
            return { c, row: nearest && Math.abs(nearest.epochMs - Number(label)) <= tolerance ? nearest : null };
          });
          return <div className="telemetry-tooltip"><small>{date(Number(label))}{isFuture && ' · ' + horizonLabel}</small>{hits.map(({ c, row }) => <div key={c.id}><small style={{ color: c.color }}>{c.title}</small><strong>{row?.value == null ? 'No reading' : row.value.toLocaleString('en-GB', { maximumSignificantDigits: 6 })} <span>{c.unit || 'Unit unconfirmed'}</span></strong>{!isFuture && row?.generated && <small>Filled by Percepta</small>}{!isFuture && !row?.generated && row?.source?.status === 'reused' && <small>Delayed source reading{row.source.at ? ' · ' + date(Date.parse(row.source.at)) : ''}</small>}{row?.qualityLabel && <small>{row.qualityLabel}</small>}</div>)}</div>;
        }} />
        {group.flatMap(c => {
          const hasFilled = c.rows.some(row => row.value != null && row.generated);
          const parts = hasFilled ? splitProvenance(c.rows, c.id) : {recorded:c.rows,filled:[]};
          return (['recorded','filled'] as const).map(part => {
            const data = parts[part], filled = part === 'filled';
            if (!data.length) return null;
            return <Line key={c.id+':'+part} data={data} name={c.title} type={c.curve || "linear"} dataKey={c.id} stroke={c.color} strokeWidth={2.2}
              strokeDasharray={filled ? '3 3' : undefined}
              dot={data.some((_, i) => isolatedReading(data, i)) ? ({index,cx,cy}) =>
                isolatedReading(data, index) ? <circle className="telemetry-isolated-reading" key={index} cx={cx} cy={cy} r={2.6}
                  fill={filled ? 'var(--surface)' : c.color} stroke={c.color} strokeDasharray={filled ? '2 1' : undefined} /> : null : false}
              activeDot={false} connectNulls={false} isAnimationActive={false} />;
          });
        })}
        {forecastEnd && group.map(c => c.forecastRows.length ? <Line key={c.id+':forecast'} data={c.forecastRows} name={horizonLabel} type={c.curve || "stepAfter"} dataKey={c.id} stroke={c.color} strokeDasharray="6 5" strokeOpacity={.65} strokeWidth={2} dot={c.forecastRows.filter(row => row.value !== null).length === 1} connectNulls={false} isAnimationActive={false}/> : null)}
        {forecastEnd && displayRange && <ReferenceLine x={displayRange.end} stroke="var(--muted)" strokeDasharray="3 3" label={{value:'Now',position:'insideTopRight',fill:'var(--muted)',fontSize:11}}/>}
        {!forecastEnd && live && !showingRetained && liveStarted !== null && displayRange && liveStarted >= displayRange.start && liveStarted <= displayRange.end && <ReferenceLine x={liveStarted} stroke="var(--muted)" strokeDasharray="4 4" label={{ value: 'Live started', position: 'insideTopRight', fill: 'var(--muted)', fontSize: 10 }} />}
        {drag && <ReferenceArea x1={Math.min(drag.start, drag.end)} x2={Math.max(drag.start, drag.end)} fill="var(--brand)" fillOpacity={0.1} strokeOpacity={0} />}
      </TimeseriesPlot></div>)}{hasFuture && <div className="price-horizon-key" title="Future intervals from the latest source update."><span>{horizonLabel==="Forecast"?"Recorded":"Recorded prices"}</span><span>{horizonLabel}</span></div>}</div>}
    <span className="chart-sr-only" role="status">{loading && (numeric.length > 0 || hasFuture) ? `Loading measurements${progress ? ` · ${progress.toLocaleString()} samples` : ''}` : ''}</span>

  </div>;
}
