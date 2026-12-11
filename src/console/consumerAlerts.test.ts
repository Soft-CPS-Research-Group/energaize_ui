import { describe, expect, it } from "vitest";
import { chargingTargetRisk, type ChargingAlertPlan, type StateOfChargeReading } from "./consumerAlerts";

const startsAt = "2026-12-10T16:00:00Z";
const plan: ChargingAlertPlan = {
  occurrenceId: "charging-occurrence",
  assetId: "charger",
  title: "Afternoon charging",
  startsAt,
  endsAt: "2026-12-10T17:00:00Z",
  target: 0.8,
  arrival: 0.2,
  capacityKwh: 58,
  maxPowerKw: 7.4,
};
const beforeStart = Date.parse("2026-12-10T15:00:00Z");
const nearDeparture = Date.parse("2026-12-10T16:50:00Z");
const reading: StateOfChargeReading = {
  unit: "%",
  point: { id: "soc", timestamp: "2026-12-10T16:49:00Z", value: 60 },
};

describe("charging target alerts", () => {
  it("flags a plan that falls short even at rated power", () => {
    expect(chargingTargetRisk(plan, undefined, beforeStart)).toEqual({ charge: 0.2, basis: "planned" });
    expect(chargingTargetRisk({ ...plan, arrival: 0 }, undefined, beforeStart)?.charge).toBe(0);
    expect(chargingTargetRisk({ ...plan, endsAt: "2026-12-10T23:00:00Z" }, undefined, beforeStart)).toBeNull();
  });

  it("requires sufficient evidence before warning and drops expired plans", () => {
    expect(chargingTargetRisk({ ...plan, arrival: null }, undefined, beforeStart)).toBeNull();
    expect(chargingTargetRisk({ ...plan, maxPowerKw: undefined }, undefined, beforeStart)).toBeNull();
    expect(chargingTargetRisk(plan, undefined, Date.parse(plan.endsAt))).toBeNull();
  });

  it("uses fresh vehicle charge during the window, including when a target is already reached", () => {
    expect(chargingTargetRisk({ ...plan, arrival: null }, reading, nearDeparture)).toEqual({ charge: 0.6, basis: "observed" });
    expect(chargingTargetRisk(plan, { ...reading, point: { ...reading.point!, value: 80 } }, nearDeparture)).toBeNull();
  });

  it("falls back to the planned estimate for old, premature or generated readings", () => {
    expect(chargingTargetRisk(plan, { ...reading, point: { ...reading.point!, timestamp: startsAt } }, nearDeparture)?.basis).toBe("planned");
    expect(chargingTargetRisk(plan, reading, beforeStart)?.basis).toBe("planned");
    expect(chargingTargetRisk(plan, { ...reading, point: { ...reading.point!, generated: true } }, nearDeparture)?.basis).toBe("planned");
  });
});
