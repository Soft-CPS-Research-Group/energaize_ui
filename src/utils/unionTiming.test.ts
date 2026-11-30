import { describe, expect, it } from "vitest";
import { unionTimingLabel } from "./unionTiming";
import { formatDateTime } from "./time";

describe("Union GPU timing", () => {
  const wait = { union_run_id: "run", union_phase: "ActionPhase.WAITING_FOR_RESOURCES", union_gpu_wait_started_at: 1700000000 };
  const now = 1700003600000;
  it("measures resource wait from the scheduler transition", () => {
    expect(unionTimingLabel("setup", wait, now)).toContain("1h 0m 0s");
    expect(unionTimingLabel("setup", { ...wait, union_gpu_wait_started_at: null }, now)).toBe("Waiting for GPU");
  });
  it("shows actual execution start and suppresses stale waits", () => {
    expect(unionTimingLabel("finished", { ...wait, union_gpu_running_at: 1700000020 }, now)).toBe(`GPU started ${formatDateTime(1700000020)}`);
    expect(unionTimingLabel("setup", { ...wait, union_gpu_wait_started_at: null }, now, 1700000000)).toBe("Waiting for GPU · dispatched 1h 0m 0s ago");
    expect(unionTimingLabel("queued", wait, now)).toBeNull();
    expect(unionTimingLabel("stopped", wait, now)).toBeNull();
    expect(unionTimingLabel("setup", null, now)).toBeNull();
  });
});
