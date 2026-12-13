import {useCallback} from 'react';
import {readJson, useObservation} from './DeploymentFlow';

type Balance = {
  simulated: boolean;
  period_end: string;
  window_seconds: number;
  base_source: string;
  base_load_kw: number | null;
  solar_kw: number;
  chargers_kw: number;
  power_in_total: number | null;
  power_out_total: number | null;
  battery_charged_kwh: number;
  battery_discharged_kwh: number;
};

type Archive = {
  site_id: string;
  messages: {timestamp: string; simulated_balance?: Balance}[];
};

const kw = (value: number) => value.toFixed(2) + ' kW';
const time = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Lisbon', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export function recentBalance(data: Archive, site: string, now: number): Balance | undefined {
  if (data.site_id !== site) return;
  for (const row of data.messages) {
    const value = row.simulated_balance;
    if (value?.simulated !== true || value.window_seconds !== 60) continue;
    const end = Date.parse(value.period_end);
    if (end !== Date.parse(row.timestamp) || end > now || now - end > 180000) continue;
    if (![value.solar_kw, value.chargers_kw, value.battery_charged_kwh, value.battery_discharged_kwh]
      .every(n => Number.isFinite(n) && n >= 0)) continue;
    const grid = [value.base_load_kw, value.power_in_total, value.power_out_total];
    if (value.base_source === 'unavailable' && grid.every(n => n === null)) return value;
    if (value.base_source === 'profile' && grid.every(n => n !== null && Number.isFinite(n) && n >= 0)) return value;
  }
}

export function BalanceReading({value}: {value: Balance}) {
  const net = value.power_in_total === null || value.power_out_total === null
    ? null : value.power_in_total - value.power_out_total;
  const storage = (value.battery_charged_kwh - value.battery_discharged_kwh) * 60;
  return <section className="virtual-balance" aria-label="Simulated grid balance">
    <div>
      <strong>{net === null ? 'Partial simulation' : 'Virtual grid meter'}</strong>
      <time dateTime={value.period_end}>Minute ending {time.format(new Date(value.period_end))} · Lisbon</time>
    </div>
    <dl>
      {net !== null && <div><dt>Simulated {net < 0 ? 'export' : 'import'}</dt><dd>{kw(Math.abs(net))}</dd></div>}
      {value.base_load_kw !== null && <div><dt>Estimated building load</dt><dd>{kw(value.base_load_kw)}</dd></div>}
      <div><dt>Measured EVs</dt><dd>{kw(value.chargers_kw)}</dd></div>
      <div><dt>Measured solar</dt><dd>{kw(value.solar_kw)}</dd></div>
      {net === null && <div><dt>Virtual battery {storage < 0 ? 'discharge' : 'charge'}</dt><dd>{kw(Math.abs(storage))}</dd></div>}
    </dl>
    {net === null && <small>Grid exchange is unknown until building demand is available.</small>}
  </section>;
}

export function VirtualBalance({site}: {site: string}) {
  const load = useCallback(async (signal: AbortSignal) => {
    const url = '/telemetry-api/api/measurements/sites/' + encodeURIComponent(site) +
      '/cycle-archive?summary=true&limit=4&include_simulation=true';
    return recentBalance(await readJson<Archive>(url, signal), site, Date.now());
  }, [site]);
  const result = useObservation(site, load, 30000);
  if (!result) return null;
  if (!result.value) return <p className="virtual-balance">
    {result.error ? 'Virtual meter unavailable.' : 'Virtual meter awaiting a complete recent minute.'}
  </p>;
  return <BalanceReading value={result.value}/>;
}
