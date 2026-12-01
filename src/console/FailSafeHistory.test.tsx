import {render, screen} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {FailSafeHistory} from "./FailSafeHistory";

afterEach(() => vi.unstubAllGlobals());
it.each([["observe", "Would correct", false], ["enforce", "Corrected", true]] as const)(
  "shows earlier flags after a clear cycle in %s", async (mode, title, authorised) => {
    const flag = {id: "1", at: "2026-11-30T12:00:00Z", cycle: "first",
      outcome: authorised ? "corrected" : "would_correct", dispatch_authorized: authorised,
      reasons: [{code: "equipment_bounds", rule_id: "L1", reference: null}],
      actions: [{equipment: "EV1", channel: "charger", proposed: 8, revised: 3, unit: "kW"}]};
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      expect(url).toContain("sites/rh01/fail-safe-history?mode=" + mode);
      return Response.json({flags: [flag], latest: {...flag, outcome: "passed", id: "2", cycle: "second", reasons: [], actions: []}});
    }));
    render(<FailSafeHistory site="rh01" mode={mode}/>);
    expect(await screen.findByText(title)).toBeVisible();
    expect(screen.getByText("equipment bounds · L1")).toBeVisible();
    expect(screen.getByText("EV1 · charger: 8 → 3 kW")).toBeVisible();
    expect(Boolean(screen.queryByText("Cycle first · Dispatch authorised"))).toBe(authorised);
    expect(Boolean(screen.queryByText("Gateway receipt history is unavailable from this Runtime."))).toBe(mode === "enforce");
  }
);
it("distinguishes a journal read failure from no evaluations", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, {status: 503})));
  render(<FailSafeHistory site="rh01" mode="observe"/>);
  expect(await screen.findByText("Supervisor history is unavailable.")).toBeVisible();
  expect(screen.queryByText("No evaluations recorded in this mode.")).toBeNull();
});

it("shows gateway acceptance and uncertain delivery for their own cycle", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    latest: null, flags: [], dispatch: {state: "recorded", cycle_end: "2026-12-01T10:00:00Z",
      actions: [{actuator: "EV1", outcome: "gateway_accepted"}, {actuator: "EV2", outcome: "timeout_unknown"}]},
  })));
  render(<FailSafeHistory site="rh01" mode="enforce"/>);
  expect(await screen.findByText("EV1 · Gateway accepted the command")).toBeVisible();
  expect(screen.getByText("EV2 · Gateway timed out, outcome unknown")).toBeVisible();
  expect(screen.getByText("Latest gateway receipts").querySelector("time")).toHaveAttribute("dateTime", "2026-12-01T10:00:00Z");
});

it.each([
  ["not_configured", "No gateway receipt source configured for this house."],
  ["unavailable", "Gateway receipts are unavailable."],
  ["empty", "No gateway receipts in this period."],
])("distinguishes the %s receipt state", async (state, label) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    latest: null, flags: [], dispatch: {state, actions: [], cycle_end: null},
  })));
  render(<FailSafeHistory site="rh01" mode="enforce"/>);
  expect(await screen.findByText(label)).toBeVisible();
});
