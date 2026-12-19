import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { CycleObservation, type ObservationRoute } from "./CycleObservation";

const timestamp = "2026-12-14T16:06:00Z";
const route: ObservationRoute = {
  timestamp, mode: "observe", allocation_only: true, physical_validation: false,
  dispatched: false, dispatch_authorized: false, selected: "primary",
  primary: {state: "proposed", allocation_kw: 52.3}, shadow: {state: "disabled"},
  fail_safe: {state: "evaluated", verified: true, outcome: "passed"},
  timing: {source: "rpc", elapsed_ms: 37400}, review_window: {state: "within_window", budget_ms: 55000},
  native_minute: {measured_kw: 0, occupied: 0, solar_kw: 0, outlets: 19, observed_at: "2026-12-14T16:05:21Z"},
};
const base = {physical_ready: false, sent: false};

it("distinguishes confirmed standby offers from active power on the one-arrival primary", () => {
  const occupied_budget = {connected_kw: 0, standby_kw: 36.8, phase_kw: {}, starts_over_limit: 0};
  const primary = {state: "proposed", instance:"connected_reserve_one_v1", allocation_kw: 36.8, occupied_budget};
  render(<CycleObservation timestamp={timestamp} route={{...route, primary}}/>);
  expect(screen.getByText("0 kW connected")).toBeVisible();
  expect(screen.getByText("36.8 kW standby")).toBeVisible();
});

it("uses the paired cabinet proposal and the simulated battery from the same cycle only", () => {
  const primary = {state: "proposed", instance:"shared_bb_v2", allocation_kw:16,
    proposal: ["BB000SMI_1","BB000SMI_2"].map(equipment_id=>({equipment_id,value:8,unit:"kW"}))};
  const factory_observation = {state:"observed",plugs:{BB000SMI_2:{state:"idle",power_kw:0}}};
  const virtual_battery = {state:"simulated",timestamp,soc_pct:51.6,applied_kw:15.3};
  const data = {...route, primary, factory_observation, virtual_battery};
  const view = render(<CycleObservation timestamp={timestamp} route={data}/>);
  expect(screen.getByText(/25 kW total · 8 kW minimum/)).toBeVisible();
  expect(screen.queryByText(/Measurement only/)).toBeNull();
  expect(screen.getByText(/Virtual battery B01 · 51.6% · 15.3 kW simulated/)).toBeVisible();
  view.rerender(<CycleObservation timestamp={timestamp} route={{...data,virtual_battery:{...virtual_battery,timestamp:"2026-12-14T16:05:00Z"}}}/>);
  expect(screen.queryByText(/Virtual battery/)).toBeNull();
});

it("shows the total check after battery limits without granting a phase pass", () => {
  const data = {...route, allocation_only:false, projection:{soc:0.36},
    fail_safe:{state:"withheld",assessment:"passed",dispatch_authorized:false,reasons:["missing_phase_data"],
      aggregate_projection:{limit_kw:6.9,proposed_upper_kw:5}}};
  const cycle=(upper_kw:number)=>({...data,battery_window:{state:"simulated",primary:{simulated_kw:0,
    aggregate_check:{limit_kw:6.9,upper_kw,within_limit:upper_kw<=6.9}}}});
  const view = render(<CycleObservation timestamp={timestamp} route={cycle(6)}/>);
  expect(screen.getByText("Within total limit only")).toBeVisible();
  expect(screen.getByText("Withheld · phase readings unavailable")).toBeVisible();
  view.rerender(<CycleObservation timestamp={timestamp} route={cycle(7)}/>);
  expect(screen.getByText("Total limit exceeded")).toBeVisible();
  view.rerender(<CycleObservation timestamp={timestamp} route={data}/>);
  expect(screen.queryByText(/After battery limits/)).toBeNull();
});

it("keeps the factory meter and the second outlet out of the allocation", () => {
  const reading = {
    state: "observed", plugs: {BB000SMI_2: {state: "draw_without_id", power_kw: 5, reported_limit_kw: 25}},
    checks: {simultaneous_draw: true, primary_above_reported_kw: 25, solar_residual_kw: 1.6, consistent_with_solar: false},
    meter: {l1: 3.1, l2: 1.6, l3: 1.6, l123: 4.7, phase_sum_kw: 6.3, delta_kw: 1.6, mismatch: true},
  };
  const view = render(<CycleObservation timestamp={timestamp} route={{...route, factory_observation: reading}}/>);
  expect(screen.getByText(/Phase sum 6.3 kW.*Reported total 4.7 kW.*Difference 1.6 kW/)).toBeVisible();
  expect(screen.getByText(/Phase sum differs/)).toBeVisible();
  expect(screen.getByText(/Solar output does not explain/)).toBeVisible();
  expect(screen.getByText(/5 kW.*Measurement only/)).toBeVisible();
  expect(screen.getByText("Draw without ID")).toBeInTheDocument();
  expect(screen.getByText(/Primary \+25 kW/)).toBeVisible();
  expect(screen.getByText("25 kW")).toBeInTheDocument();
  expect(screen.queryByText(/Limits by outlet/)).toBeNull();
  view.rerender(<CycleObservation timestamp={timestamp} route={{...route, factory_observation: {...reading, meter: null}}}/>);
  expect(screen.getByText("PT reading unavailable.")).toBeVisible();
  expect(screen.queryByText(/Phase sum/)).toBeNull();
});

it("shows the reviewed offer separately from the uncapped factory model output", () => {
  const primary = {state: "proposed", allocation_kw: 25, model_output_kw: 50, offer_cap_kw: 25};
  render(<CycleObservation timestamp={timestamp} route={{...route, primary}}/>);
  expect(screen.getByText("25 kW")).toBeVisible();
  expect(screen.getByText(/Cap 25 kW.*Model 50 kW/)).toBeVisible();
});

it("separates standby limits from occupied demand and warns on arrivals", () => {
  const budget = {connected_kw: 18.3, standby_kw: 30.4, phase_kw: {L1: 18.3, L2: 0, L3: 0}, starts_over_limit: 4};
  const observation = {...route,
    shadow: {state: "proposed", instance: "connected_minimum_v1", occupied_budget: budget},
    charger_comparison: {state: "snapshot", primary_budget: {...budget, connected_kw: 9.2}},
  };
  const view = render(<CycleObservation timestamp={timestamp} route={observation}/>);
  expect(screen.getByText("18.3 kW connected")).toBeVisible();
  expect(screen.getByText("9.2 kW connected")).toBeVisible();
  expect(screen.getByText("Arrival risk")).toBeVisible();
  view.rerender(<CycleObservation timestamp={timestamp} route={{...observation, input_quality: {hold: true, codes:["simultaneous_session_loss"]}}}/>);
  expect(screen.queryByText("18.3 kW connected")).toBeNull();
});

it("keeps a passed allocation separate from its unsafe transition", () => {
  const handoff = {...base, state: "hold_transition", transition: {
    state: "needs_reduction_confirmation", upper_total_kw: 56.5, upper_phase_kw: {L1: 20.067, L2: 17}
  }};
  render(<CycleObservation timestamp={timestamp} route={{...route, handoff_rehearsal: handoff}}/>);
  expect(screen.getByText("Within allocation limits")).toBeVisible();
  expect(screen.getByText("Confirm reductions before increases")).toBeVisible();
  expect(screen.getByText(/56.5 kW.*20.067 kW/)).toBeVisible();
  expect(screen.getByText("37.4 s elapsed · 55 s window")).toBeVisible();
  expect(screen.getByText(/Source reading at/)).toBeVisible();
});

it.each([
  ["simultaneous_session_loss", "All sessions disappeared (7)"],
  ["possible_repeated_sample", "Possible repeated reading"],
])("shows the reason for a withheld simulation on the selected cycle (%s)", (code, message) => {
  const selected = {...route, handoff_rehearsal: {...base, state: "hold_inputs"},
    input_quality: {hold: true, lost: 7, codes: [code]}};
  const {rerender} = render(<CycleObservation timestamp={timestamp} route={selected} inspect={() => {}}/>);
  expect(screen.getByText(message)).toBeVisible();
  rerender(<CycleObservation timestamp={timestamp} route={{...selected, handoff_rehearsal: {...base, state: "simulated", sent: true}}}/>);
  expect(screen.queryByText(message)).toBeNull();
});
