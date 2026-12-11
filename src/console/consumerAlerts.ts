import type { MeasurementPoint } from "./measurementData";
import { incomplete } from "./measurementData";

export interface ChargingAlertPlan {
  occurrenceId: string;
  assetId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  target: number;
  arrival?: number | null;
  capacityKwh?: number;
  maxPowerKw?: number;
  socChannel?: string;
}

export interface StateOfChargeReading {
  point?: MeasurementPoint | null;
  unit?: string;
  stale?: boolean | null;
  sampling_interval_seconds?: number | null;
}

function fraction(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

export function chargingTargetRisk(plan: ChargingAlertPlan, observed: StateOfChargeReading | undefined, now = Date.now()) {
  const startsAt = Date.parse(plan.startsAt);
  const endsAt = Date.parse(plan.endsAt);
  const capacity = plan.capacityKwh;
  const maxPower = plan.maxPowerKw;
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || startsAt >= endsAt || now >= endsAt ||
    !capacity || !maxPower || !Number.isFinite(capacity) || !Number.isFinite(maxPower) ||
    capacity <= 0 || maxPower <= 0 || !fraction(plan.target)) return null;

  const point = observed?.point;
  const measuredAt = Date.parse(point?.timestamp || "");
  const ageLimit = Math.min(15, Math.max(5, (observed?.sampling_interval_seconds || 0) * 3 / 60)) * 60_000;
  const observedCharge = typeof point?.value === "number"
    ? observed?.unit === "%" ? point.value / 100 : observed?.unit === "ratio" ? point.value : null
    : null;
  const fresh = point && !point.generated && !incomplete(point) && !observed?.stale &&
    !/invalid|missing|estimated|stale/i.test(point.quality || "") && point.source?.status !== "reused" &&
    fraction(observedCharge) && measuredAt >= startsAt && measuredAt <= now && now - measuredAt <= ageLimit;

  const charge = fresh ? observedCharge : plan.arrival;
  if (!fraction(charge) || charge >= plan.target) return null;
  // Rated power over the whole available interval is an optimistic energy bound.
  // Time since the measurement may already have contributed charge.
  const availableKwh = maxPower * (endsAt - (fresh ? measuredAt : startsAt)) / 3_600_000;
  const neededKwh = capacity * (plan.target - charge);
  if (neededKwh <= availableKwh + .1) return null;
  return { charge, basis: fresh ? "observed" as const : "planned" as const };
}
