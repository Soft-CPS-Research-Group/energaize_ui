import { describe, expect, it } from "vitest";
import type { ChosenOffer } from "../api/flexibilitySelection";
import type { CalendarOccurrence } from "./FlexibilityCalendar";
import { flexibilityPlanStatus } from "./flexibilityPlanStatus";

const saved: CalendarOccurrence = {
  occurrence_id: "charging@night", event_id: "charging", asset_id: "charger",
  occurrence_at: "2026-12-11T20:00:00Z", starts_at: "2026-12-11T20:00:00Z", ends_at: "2026-12-12T04:00:00Z",
  recurrence: null, created_by: "resident", status: "active", resolution: "eligible",
  timing_status: "scheduled", revision: 3, exception_revision: 0, title: "Overnight charging",
};
const resolved: ChosenOffer = {
  need_id: saved.occurrence_id, created_by: saved.created_by, asset_id: saved.asset_id, event_id: saved.event_id,
  occurrence_at: saved.occurrence_at, event_revision: saved.revision, exception_revision: 0,
  session_type: "ev_charging", status: "resolved", semantics: "availability", starts_at: saved.starts_at, ends_at: saved.ends_at,
  soc_at_arrival: null, soc_at_departure: .8, cycle: null, earliest_start: null, latest_start: null,
  origins: {}, reasons: [], simulated: false, execution_ready: false,
};
const before = Date.parse("2026-12-11T12:00:00Z");
const during = Date.parse("2026-12-11T23:00:00Z");
const after = Date.parse("2026-12-12T06:00:00Z");

describe("consumer plan status", () => {
  it("only calls a charger request scheduled when the selected window matches the occurrence and revision", () => {
    expect(flexibilityPlanStatus(saved, "ev_charger", [], before).label).toBe("Registered");
    expect(flexibilityPlanStatus(saved, "ev_charger", [{ ...resolved, event_revision: 1 }], before).label).toBe("Registered");
    expect(flexibilityPlanStatus(saved, "ev_charger", [{ ...resolved, exception_revision: 1 }], before).label).toBe("Registered");
    expect(flexibilityPlanStatus(saved, "ev_charger", [{ ...resolved, occurrence_at: "2026-12-12T20:00:00Z" }], before).label).toBe("Registered");
    expect(flexibilityPlanStatus(saved, "ev_charger", [resolved], before)).toMatchObject({
      label: "Scheduled", window: { start: saved.starts_at, end: saved.ends_at },
    });
  });

  it("does not turn a scheduled window into equipment execution when its times pass", () => {
    const open = flexibilityPlanStatus(saved, "ev_charger", [resolved], during);
    const ended = flexibilityPlanStatus(saved, "ev_charger", [resolved], after);
    expect(open.label).toBe("Scheduled");
    expect(open.detail).toContain("execution is unconfirmed");
    expect(ended.label).toBe("Window ended");
    expect(ended.detail).toContain("Completion is unconfirmed");
    expect(flexibilityPlanStatus(saved, "ev_charger", [], after).label).toBe("Registered");
  });

  it("keeps conflicts and cancellations visible and recognizes eligible non-selection device windows", () => {
    expect(flexibilityPlanStatus({ ...saved, status: "cancelled" }, "ev_charger", [resolved], before).label).toBe("Cancelled");
    expect(flexibilityPlanStatus(saved, "ev_charger", [{ ...resolved, status: "conflict" }], before).label).toBe("Needs attention");
    expect(flexibilityPlanStatus(saved, "heat_pump", [], before).label).toBe("Scheduled");
  });
});
