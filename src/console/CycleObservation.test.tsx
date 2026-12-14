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
