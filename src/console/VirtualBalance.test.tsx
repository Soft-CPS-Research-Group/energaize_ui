import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import {BalanceReading, recentBalance} from './VirtualBalance';

const end = '2026-12-13T16:01:00Z';
const now = Date.parse(end);
const sample = {period_end:end, window_seconds:60, simulated:true, base_source:'profile',
  power_in_total:0, power_out_total:3.5, solar_kw:6, chargers_kw:0, base_load_kw:2.5,
  battery_charged_kwh:0, battery_discharged_kwh:0};
const feed = {site_id:'a', messages:[{timestamp:end, simulated_balance:sample}]};

it('keeps the previous complete minute while waiting for the newest readings', () => {
  const waiting = {timestamp:'2026-12-13T16:02:00Z'};
  expect(recentBalance({...feed,messages:[waiting,...feed.messages]},'a',now+90000)).toEqual(sample);
  const html = renderToStaticMarkup(<BalanceReading value={sample}/>);
  expect(html).toContain('Simulated export');
  expect(html).toContain('3.50 kW');
  expect(html).toContain('0.00 kW');
});

it('does not show a stale, unmarked or cross-site simulation', () => {
  expect(recentBalance(feed,'b',now)).toBeUndefined();
  expect(recentBalance(feed,'a',now+181000)).toBeUndefined();
  expect(recentBalance(feed,'a',now-1)).toBeUndefined();
  for (const change of [{simulated:false},{window_seconds:15},{base_load_kw:null},{chargers_kw:NaN}]) {
    expect(recentBalance({site_id:'a',messages:[{timestamp:end,simulated_balance:{...sample,...change}}]},'a',now)).toBeUndefined();
  }
});

it('shows battery direction without claiming a factory meter reading', () => {
  const partial = {...sample, base_source:'unavailable', power_in_total:null, power_out_total:null,
    base_load_kw:null, battery_discharged_kwh:0.5};
  const html = renderToStaticMarkup(<BalanceReading value={partial}/>);
  expect(html).toContain('Virtual battery discharge');
  expect(html).toContain('30.00 kW');
  expect(html).toContain('Grid exchange is unknown');
  expect(html).not.toContain('Simulated import');
});
