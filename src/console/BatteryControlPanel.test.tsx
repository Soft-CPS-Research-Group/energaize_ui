import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { BatteryControlPanel } from './BatteryControlPanel';

const channels = { modeTag: 'mode01', powerTag: 'power01', maxCharge: 4.8, maxDischarge: 2 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('rehearses manual mode and both setpoints locally with the keyboard', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const xhrSend = vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => {});
  const user = userEvent.setup();
  render(<BatteryControlPanel channels={channels} />);

  const mode = screen.getByRole('switch', { name: 'Simulated manual mode' });
  const charge = screen.getByRole('radio', { name: 'Charge' });
  const discharge = screen.getByRole('radio', { name: 'Discharge' });
  const power = screen.getByRole('spinbutton', { name: 'Power (kW)' });
  const submit = screen.getByRole('button', { name: 'Test setpoint' });
  const result = screen.getByRole('status');

  expect(screen.getByRole('region', { name: 'Battery control' })).toHaveAttribute('lang', 'en');
  expect(screen.getByText('Simulation only')).toBeVisible();
  expect(mode).not.toBeChecked();
  expect(power).toBeDisabled();
  expect(charge).toBeDisabled();
  expect(submit).toBeDisabled();
  expect(result).toHaveTextContent('No test run yet.');

  await user.tab();
  expect(mode).toHaveFocus();
  await user.keyboard('[Space]');
  expect(mode).toBeChecked();
  expect(result).toHaveTextContent('Manual mode on · Tag mode01');
  await user.tab();
  expect(charge).toHaveFocus();
  await user.tab();
  expect(power).toHaveFocus();
  await user.keyboard('4.8{Enter}');
  expect(result).toHaveTextContent('Charge · 4.8 kW · Tag power01');

  await user.tab({ shift: true });
  await user.keyboard('{ArrowRight}');
  expect(discharge).toBeChecked();
  expect(submit).toBeDisabled();
  expect(power).toHaveAccessibleDescription('Enter a power greater than zero and up to 2 kW.');
  await user.clear(power);
  await user.type(power, '2{Enter}');
  expect(result).toHaveTextContent('Discharge · 2 kW · Tag power01');

  await user.click(mode);
  expect(mode).not.toBeChecked();
  expect(result).toHaveTextContent('Manual mode off · Tag mode01');
  expect(power).toBeDisabled();
  expect(power).toHaveValue(null);
  expect(submit).toBeDisabled();
  expect(fetch).not.toHaveBeenCalled();
  expect(xhrSend).not.toHaveBeenCalled();
});

it('keeps the previous result when a setpoint is empty, nonpositive or above the equipment maximum', async () => {
  const user = userEvent.setup();
  render(<BatteryControlPanel channels={channels} />);
  await user.click(screen.getByRole('switch'));
  const power = screen.getByRole('spinbutton');
  const submit = screen.getByRole('button', { name: 'Test setpoint' });
  const result = screen.getByRole('status');
  await user.type(power, '0.25{Enter}');

  await user.clear(power);
  expect(submit).toBeDisabled();
  expect(power).toHaveAccessibleDescription('Maximum charge power: 4.8 kW');
  for (const value of ['0', '-1', '4.801']) {
    await user.clear(power);
    await user.type(power, value);
    expect(submit).toBeDisabled();
    expect(power).toBeInvalid();
    expect(power).toHaveAccessibleDescription('Enter a power greater than zero and up to 4.8 kW.');
    await user.keyboard('{Enter}');
    expect(result).toHaveTextContent('Charge · 0.25 kW · Tag power01');
  }
});

it.each([null, 0, -1, Infinity, NaN])('blocks a charge with maximum %s while discharge remains available', async maximum => {
  const user = userEvent.setup();
  render(<BatteryControlPanel channels={{ ...channels, maxCharge: maximum }} />);
  await user.click(screen.getByRole('switch'));
  const power = screen.getByRole('spinbutton');
  const submit = screen.getByRole('button', { name: 'Test setpoint' });
  await user.type(power, '1');
  expect(power).toHaveAccessibleDescription('No equipment limit available for charge.');
  expect(submit).toBeDisabled();
  await user.click(screen.getByRole('radio', { name: 'Discharge' }));
  expect(power).toHaveAccessibleDescription('Maximum discharge power: 2 kW');
  await user.click(submit);
  expect(screen.getByRole('status')).toHaveTextContent('Discharge · 1 kW · Tag power01');
});

it('reopens the rehearsal with manual mode off and an empty setpoint', async () => {
  const user = userEvent.setup();
  const view = render(<BatteryControlPanel channels={channels} />);
  await user.click(screen.getByRole('switch'));
  await user.click(screen.getByRole('radio', { name: 'Discharge' }));
  await user.type(screen.getByRole('spinbutton'), '1.5{Enter}');
  expect(screen.getByRole('status')).toHaveTextContent('Discharge · 1.5 kW · Tag power01');
  view.unmount();

  render(<BatteryControlPanel channels={channels} />);
  expect(screen.getByRole('switch')).not.toBeChecked();
  expect(screen.getByRole('radio', { name: 'Charge' })).toBeChecked();
  expect(screen.getByRole('spinbutton')).toHaveValue(null);
  expect(screen.getByRole('button', { name: 'Test setpoint' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('No test run yet.');
});
