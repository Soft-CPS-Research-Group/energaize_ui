import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DailyChargingReplay, type ChargingReplay } from './DailyChargingReplay';
import { collectorNotices } from './CommunityEnergy';

const report: ChargingReplay = {
  day: '2026-12-15', verified_minutes: 1415, expected_minutes: 1440,
  state: 'partial', baseline: 'measured_ev', replay_only: true, adjacent_minutes: 1407,
  next_measured_kwh: 181.2027, offers: {
    reserve_one: { next_matched_kwh: 179.11915, arrival_exposure_minutes: 0, next_occupancy_over_budget_minutes: 0 },
    occupied_only: { next_matched_kwh: 179.1365, arrival_exposure_minutes: 198, next_occupancy_over_budget_minutes: 0 },
  },
};

it('shows comparable minutes and keeps a simulated arrival separate from observed occupancy', () => {
  render(<DailyChargingReplay report={report}/>);
  fireEvent.click(screen.getByText(/1415 of 1440/));
  expect(screen.getByText('181.20 kWh')).toBeVisible();
  expect(screen.getByText('179.12 kWh matched')).toBeVisible();
  expect(screen.getByText('179.14 kWh matched')).toBeVisible();
  expect(screen.getByText(/198 min/)).toBeVisible();
  expect(screen.getAllByText(/observed occupancy in 0 min/)).toHaveLength(2);
});

it('does not present a gap as zero or reuse an earlier report', () => {
  const view = render(<DailyChargingReplay report={{ ...report, adjacent_minutes: 0 }}/>);
  fireEvent.click(screen.getByText(/Daily EV replay/));
  expect(screen.getByText(/No consecutive verified/)).toBeVisible();
  expect(screen.queryByText(/kWh/)).toBeNull();
  view.rerender(<DailyChargingReplay/>);
  expect(screen.queryByText(/Daily EV replay/)).toBeNull();
});

it('reports only fresh confirmed collector gaps, scoped by site', () => {
  const checked_until = '2026-12-16T08:18:00Z';
  const list = collectorNotices({
    a: {state: 'missing', checked_until, shared_since: checked_until},
    b: {state: 'missing', checked_until},
    c: {state: 'unverified', checked_until},
    pending: {state: 'pending', checked_until},
    overdue: {state: 'missing', checked_until: '2026-12-16T08:13:59Z'},
  }, {a:'RH42', b:'RH43', c:'RH01'}, Date.parse('2026-12-16T08:19:00Z'));
  expect(list).toEqual(['Collector check at 08:18 Lisbon time','Simultaneous input loss at RH42','No recent input at RH43','Archive unverified at RH01']);
});


it('labels the BAU input window separately from the available EV minutes', () => {
  const measured = { net_kwh:439.574, peak_import_kw:72.754 };
  const lower = { net_kwh:438.749, peak_import_kw:72.754 };
  const site_balance = { quarters:81, reference:measured, reserve_one:lower, occupied_only:lower };
  render(<DailyChargingReplay report={{ ...report, site_balance }}/>);
  fireEvent.click(screen.getByText(/Daily EV replay/));
  expect(screen.getByText(/81 complete quarters/)).toBeVisible();
  expect(screen.getByText(/439.57 kWh net/)).toBeVisible();
  expect(screen.getAllByText(/438.75 kWh net/)).toHaveLength(2);
  expect(screen.getByText(/does not count as savings/)).toBeVisible();
});
