import { useMemo, useState } from 'react';
import { MeasurementChart, type MeasurementChartProps } from './MeasurementChart';
import { batteryChannelRequest, channelRequest, initialChannels, SERIES_COLORS, type MeasurementChannel } from './measurementChannels';
import { ChargerActivity, useChargerActivity } from './ChargerActivity';
import { vehicleStatePoints } from './chargerObservations';
import type { TimeWindow } from './measurementData';
export interface MeasurementWorkspaceProps extends MeasurementChartProps {
  channels: MeasurementChannel[];
  batteryWindow?: string;
  showChannelConfiguration?: boolean;
  onLinkChannel?: (id: string) => void;
  onUnlinkChannel?: (id: string) => void;
  onConfigureChannel?: (id: string) => void;
}
export function MeasurementWorkspace(props: MeasurementWorkspaceProps) {
  const [selected, setSelected] = useState(() => initialChannels(props.channels));
  const [configuring, setConfiguring] = useState(false);
  const [window, setWindow] = useState<TimeWindow | null>(null);
  const [showVehicleSoc, setShowVehicleSoc] = useState(true);
  const activity = useChargerActivity(props.activityEndpoint, props.request, window);
  const vehicleSoc = useMemo(() => vehicleStatePoints(activity.data.samples), [activity.data.samples]);
  const hasVehicleSoc = vehicleSoc.some(reading => reading.value != null);
  const linked = props.channels.filter(c => c.endpoint);
  const active = props.channels.filter(c => c.endpoint && selected.includes(c.id));
  const contractSchedule = active.length > 0 && active.every(c => c.contractSchedule);
  const key = active.map(c => c.id).sort().join(',');
  const request = useMemo(() => props.batteryWindow
    ? batteryChannelRequest(active, props.request, props.batteryWindow)
    : channelRequest(active, props.request), [key, props.request, props.channels, props.batteryWindow]);
  const groups = new Map<string, MeasurementChannel[]>();
  props.channels.forEach(c => { const id = c.assetId || 'unassigned'; groups.set(id, [...(groups.get(id) || []), c]); });
  const label = (c: MeasurementChannel) => groups.size > 1 && c.assetName ? `${c.assetName} · ${c.title}` : c.title;
  const batteryColors = { soc: '#347887', charge: '#41876b', discharge: '#b5694f' };
  const color = (channel: MeasurementChannel) => channel.batteryRole
    ? batteryColors[channel.batteryRole] : SERIES_COLORS[linked.findIndex(value => value.id === channel.id) % SERIES_COLORS.length];
  const series: NonNullable<MeasurementChartProps['series']>[number][] = active.map(c => ({ ...c, title: label(c), color: color(c) }));
  const rightAxis = showVehicleSoc && hasVehicleSoc && series.some(c => c.pairedAxis === 'primary');
  if (showVehicleSoc && hasVehicleSoc) series.push({
    id: 'observed-vehicle-soc', title: 'Vehicle SoC', color: '#347887', unit: '%', sourceKind: 'charger-activity',
    expectedSeconds: activity.data.expected_seconds, pairedAxis: 'secondary', showArea: false,
  });
  const batteryLayout = !!props.batteryWindow && active.some(c => c.batteryRole);
  const pairedLayout = series.some(c => c.pairedAxis === 'primary') && series.some(c => c.pairedAxis === 'secondary');
  return <div className="telemetry-multiseries">
    <div className="telemetry-series-legend" role="group" aria-label="Visible measurements">
      {linked.map(c => <button key={c.id} aria-pressed={selected.includes(c.id)} onClick={() => setSelected(ids => ids.includes(c.id) ? ids.filter(id => id !== c.id) : [...ids, c.id])}>
        <i style={{ background: color(c) }} />{label(c)}<small>{c.unit || 'Unit unconfirmed'}</small>
      </button>)}
      {hasVehicleSoc && <button aria-pressed={showVehicleSoc} onClick={() => setShowVehicleSoc(value => !value)}>
        <i style={{ background: '#347887' }} />Vehicle SoC<small>%</small>
      </button>}
      {props.showChannelConfiguration !== false && props.channels.some(c => c.sourceKind !== 'derived') && <button className="telemetry-configure" onClick={() => setConfiguring(v => !v)} aria-expanded={configuring}>Measurement channels</button>}
    </div>
    <MeasurementChart {...props} batteryLayout={batteryLayout} overlayPoints={vehicleSoc} contractSchedule={contractSchedule} forecastEndpoint={active.find(c=>c.forecastEndpoint)?.forecastEndpoint} forecastRequest={props.request} onWindowChange={props.activityEndpoint ? setWindow : props.onWindowChange} incremental={!batteryLayout && !active.some(c => c.incremental === false)} endpoint={linked.length ? '/selected/series' : undefined} latestEndpoint={linked.some(c => !c.contractSchedule) ? '/selected/latest' : undefined}
      queryKey={key} series={series} request={request} title={batteryLayout ? 'Battery state and energy' : pairedLayout ? props.title : series.length === 1 ? series[0].title : 'Selected measurements'}
      unit={active.length === 1 ? active[0].unit : undefined} note={active.map(c => c.note).filter(Boolean).join(' · ')}
      expectedSeconds={active.length ? Math.max(...active.map(c => c.expectedSeconds || 15)) : 15}
      onLink={props.onConfigureChannel || props.onLinkChannel ? () => setConfiguring(v => !v) : undefined} onUnlink={undefined} />
    {props.activityEndpoint && window && <ChargerActivity activity={activity} range={window} rightAxis={rightAxis} />}
    {configuring && <div className="telemetry-sensor-config">
      <p>Each channel measures one quantity from an equipment item. Collection settings and stored readings are configured separately.</p>
      {Array.from(groups, ([assetId, channels]) => <section key={assetId} aria-label={channels[0].assetName || 'Equipment not identified'}>
        <h3>{channels[0].assetName || 'Equipment not identified'}</h3>
        {channels.map(c => <div className="telemetry-channel-row" key={c.id}>
          <div className="telemetry-channel-description"><strong>{c.title}</strong>
            <small>{c.unit || 'Unit unconfirmed'} · {c.expectedSeconds ? `Every ${c.expectedSeconds} s` : 'Interval unconfirmed'} · {c.valueSemantics && c.valueSemantics !== 'unknown' ? c.valueSemantics : 'Value meaning unconfirmed'}</small>
            <small>{c.tag ? `Tag: ${c.tag}` : c.externalDeviceId ? `Device: ${c.externalDeviceId}` : 'Reference not assigned'}{c.sourceField ? ` → ${c.sourceField}` : ''} · {c.source ? `Source: ${c.source}` : 'Source not assigned'}</small>
          </div>
          <div className="telemetry-channel-state"><span>{(c.tag || (c.externalDeviceId && c.sourceField)) && c.source ? (c.enabled ? 'Enabled in catalogue' : 'Disabled in catalogue') : c.tag || c.source ? 'Collection setup incomplete' : 'Collection not configured'}</span><small>{c.simulated ? 'Local simulation connected' : c.endpoint ? 'Stored readings linked' : 'No stored readings linked'}</small></div>
          <div className="telemetry-channel-actions">
            {props.onConfigureChannel && <button onClick={() => props.onConfigureChannel?.(c.id)} aria-label={`Edit channel ${label(c)}`}>Edit channel</button>}
            {props.onLinkChannel && !c.simulated && <button onClick={() => props.onLinkChannel?.(c.id)} aria-label={`Link readings ${label(c)}`}>{c.endpoint ? 'Edit reading link' : 'Link readings'}</button>}
            {c.endpoint && props.onUnlinkChannel && <button onClick={() => props.onUnlinkChannel?.(c.id)} aria-label={`Unlink readings ${label(c)}`}>Unlink</button>}
          </div>
        </div>)}
      </section>)}
    </div>}

  </div>;
}
