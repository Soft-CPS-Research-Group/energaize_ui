import type { ComponentProps } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ComposedChart } from 'recharts';
import { expect, it, vi } from 'vitest';
import { MeasurementWorkspace } from './MeasurementWorkspace';
import type { MeasurementRequest } from './measurementData';

vi.mock('../components/charts/TimeseriesPlot', () => ({
  TimeseriesPlot: ({ height, verticalGrid: _verticalGrid, ...props }: ComponentProps<typeof ComposedChart> & { verticalGrid?: boolean }) =>
    <ComposedChart {...props} width={850} height={height} />,
}));

it('plots state of charge and signed interval energy on one chart over 24 hours', async () => {
  const period_start = '2026-10-11T11:30:00Z';
  const period_end = '2026-10-11T11:45:00Z';
  const timestamp = '2026-10-11T11:37:30Z';
  const endpoint = '/assets/battery/battery-window';
  const request = vi.fn(async (_path: string) => ({ points: [
    { id: 'charge', channelId: 'charge', timestamp, value: 1.2, period_start, period_end },
    { id: 'discharge', channelId: 'discharge', timestamp, value: -0.6, period_start, period_end },
    { id: 'soc-1', channelId: 'soc', timestamp: period_start, value: 40 },
    { id: 'soc-2', channelId: 'soc', timestamp: period_end, value: 46 },
  ], bucket_seconds: 900 }));

  const { container } = render(<MeasurementWorkspace title="Battery" batteryWindow={endpoint} request={request}
    initialEnd={Date.parse('2026-10-11T12:00:00Z')} channels={[
      { id: 'soc', title: 'State of charge', unit: '%', batteryRole: 'soc', endpoint: '/soc/series', defaultVisible: true },
      { id: 'charge', title: 'Charge energy', unit: 'kWh', batteryRole: 'charge', endpoint: '/charge/series', defaultVisible: true },
      { id: 'discharge', title: 'Discharge energy', unit: 'kWh', batteryRole: 'discharge', endpoint: '/discharge/series', defaultVisible: true },
    ]} />);

  expect(screen.getByRole('button', { name: '24h' })).toHaveClass('is-active');
  await waitFor(() => expect(container.querySelectorAll('.telemetry-battery-energy-bar')).toHaveLength(2));
  expect(container.querySelectorAll('.telemetry-unit-plot')).toHaveLength(1);
  expect(container.querySelector('.recharts-line-curve')).toBeInTheDocument();
  const axisLabels = [...container.querySelectorAll('.recharts-label')];
  const left = axisLabels.find(label => label.textContent === 'SoC');
  const right = axisLabels.find(label => label.textContent === 'kWh');
  expect(Number(right?.getAttribute('x'))).toBeGreaterThan(Number(left?.getAttribute('x')));
  const bars = [...container.querySelectorAll('.telemetry-battery-energy-bar')];
  const charge = bars.find(bar => bar.getAttribute('fill') === '#41876b');
  const discharge = bars.find(bar => bar.getAttribute('fill') === '#b5694f');
  expect(charge?.getAttribute('x')).toBe(discharge?.getAttribute('x'));
  expect(Number(charge?.getAttribute('y')) + Number(charge?.getAttribute('height'))).toBeCloseTo(Number(discharge?.getAttribute('y')));
  expect(request).toHaveBeenCalledTimes(1);
  const url = new URL(request.mock.calls[0][0], 'http://local');
  expect(url.pathname).toBe(endpoint);
  expect(Date.parse(url.searchParams.get('until_ts')!) - Date.parse(url.searchParams.get('from_ts')!)).toBe(86400000);
});

const stamps = ['2026-10-11T11:30:00Z', '2026-10-11T11:45:00Z'];
const end = Date.parse('2026-10-11T12:00:00Z');

it('puts separately measured solar power and interval energy on one time axis', async () => {
  const request = async (path: string) => ({ points: stamps.map((timestamp, i) => ({
    id: String(i), timestamp, value: path.startsWith('/power') ? 1250 + i * 250 : .35 + i * .05,
  })) });
  const { container } = render(<MeasurementWorkspace title="Inverter" initialEnd={end} request={request} shaded channels={[
    { id: 'power', title: 'Solar power', unit: 'kW', endpoint: '/power/series', pairedAxis: 'primary', displayScale: .001, defaultVisible: true },
    { id: 'energy', title: 'Solar energy per interval', unit: 'kWh', endpoint: '/energy/series', pairedAxis: 'secondary', defaultVisible: true },
  ]} />);
  await waitFor(() => expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(2));
  expect(container.querySelectorAll('.telemetry-unit-plot')).toHaveLength(1);
  const labels = [...container.querySelectorAll('.recharts-label')];
  const axisX = (text: string) => Number(labels.find(item => item.textContent === text)?.getAttribute('x'));
  expect(axisX('kWh')).toBeGreaterThan(axisX('kW'));
  expect(container.querySelectorAll('.recharts-area-area')).toHaveLength(1);
});

it('aligns the charger SoC and connection timeline to its power window', async () => {
  const samples = stamps.map((timestamp, i) => ({
    id: String(i), timestamp, vehicle_id: 'EV01', association_known: true, generated: false,
    power_kw: 6 + i, soc: .6 + i * .01, soc_generated: false, soc_unit: 'ratio',
  }));
  const request = vi.fn(async (path: string) => path.startsWith('/charger/activity')
    ? { samples, previous: null, expected_seconds: 900 }
    : { points: samples.map(sample => ({ id: sample.id, timestamp: sample.timestamp, value: sample.power_kw })) });
  const { container } = render(<MeasurementWorkspace title="Charger" request={request as MeasurementRequest}
    initialEnd={end} activityEndpoint="/charger/activity" channels={[
      { id: 'power', title: 'Charging power', unit: 'kW', endpoint: '/charger-power/series', pairedAxis: 'primary', defaultVisible: true },
    ]} />);
  await waitFor(() => expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(2));
  expect(screen.getByText('EV01')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Vehicle SoC %' })).toHaveAttribute('aria-pressed', 'true');
  expect(container.querySelector('.charger-session-scale')).toHaveAttribute('data-right-axis', 'true');
  const [power, activity] = ['/charger-power', '/charger/activity'].map(prefix =>
    new URL(request.mock.calls.find(([path]) => path.startsWith(prefix))![0], 'http://local').searchParams);
  expect(activity.get('from_ts')).toBe(power.get('from_ts'));
  expect(activity.get('until_ts')).toBe(power.get('until_ts'));
  fireEvent.click(screen.getByRole('button', { name: 'Vehicle SoC %' }));
  await waitFor(() => expect(container.querySelectorAll('.recharts-line-curve')).toHaveLength(1));
  expect(request).toHaveBeenCalledTimes(2);
});
