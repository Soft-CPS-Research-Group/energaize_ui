import {expect,it} from 'vitest';
import {cyclePoint, forecastPoints} from './HouseEnergy';

it('uses import as the balance only at sites with an explicit zero export policy', () => {
  const sample = {at:'2026-11-29T01:00:00Z',grid_in:1.5,grid_out:null,load:null,solar:null,price:null,partial:[]};
  expect(cyclePoint(sample, 'grid_net', true).value).toBe(1.5);
  expect(cyclePoint(sample, 'grid_net').value).toBeNull();
  expect(cyclePoint({...sample, grid_in:null}, 'grid_net', true).value).toBeNull();
});

it('shows export below zero and derives net grid consumption only from a complete pair', () => {
  const sample = {
    at: '2026-11-28T12:00:00Z', grid_in: 1.3, grid_out: 3.3,
    solar: 4, load: 0.7, price: null, partial: [],
  };
  expect(cyclePoint(sample, 'grid_out').value).toBe(-3.3);
  expect(cyclePoint(sample, 'grid_net').value).toBeCloseTo(-2);
  expect(cyclePoint({ ...sample, grid_out: 0 }, 'grid_out').value).toBe(0);
  expect(cyclePoint({ ...sample, grid_out: null }, 'grid_net').value).toBeNull();
  expect(cyclePoint({ ...sample, grid_in: null }, 'grid_net').value).toBeNull();
  expect(cyclePoint({ ...sample, partial: ['grid_out'] }, 'grid_net')).toMatchObject({ generated: true, quality: 'partial' });
});
it('starts at Now inside a published period and preserves uncovered intervals and zero',()=>{
 const now=Date.parse('2026-11-23T02:05Z');
 const rows=forecastPoints([
  {lane:'solar',start:'2026-11-23T02:00Z',end:'2026-11-23T02:15Z',value:1.2},
  {lane:'solar',start:'2026-11-23T02:30Z',end:'2026-11-23T02:45Z',value:0}],now);
 expect(rows.map(r=>r.value)).toEqual([1.2,1.2,null,0,0]);
 expect(Date.parse(rows[0].timestamp)).toBe(now);
 expect(Date.parse(rows[3].timestamp)).toBe(Date.parse('2026-11-23T02:30Z'));
});

it('preserves the full forecast quarter for energy comparisons, including a clipped first slot', () => {
  const start = '2026-12-17T16:30:00Z', boundary = '2026-12-17T16:45:00Z', end = '2026-12-17T17:00:00Z';
  const now = Date.parse('2026-12-17T16:40:00Z');
  const points = forecastPoints([
    { lane: 'load', start: boundary, end, value: 0 },
    { lane: 'load', start, end: boundary, value: 0.4 },
    { lane: 'load', start: '2026-12-17T16:15:00Z', end: start, value: 2 },
  ], now);
  expect(points.map(p => Date.parse(p.timestamp))).toEqual([now, Date.parse(boundary) - 1, Date.parse(boundary), Date.parse(end) - 1]);
  expect(points.map(p => p.value)).toEqual([0.4, 0.4, 0, 0]);
  expect(points[0]).toMatchObject({ period_start: start, period_end: boundary });
  expect(points[2]).toMatchObject({ period_start: boundary, period_end: end });
});
