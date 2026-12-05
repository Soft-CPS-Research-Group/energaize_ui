import { describe, expect, it } from "vitest";
import { formatDateTime } from "./time";
import { unionTimingLabel } from "./unionTiming";

const waiting = {
  union_run_id: "run",
  union_phase: "ActionPhase.WAITING_FOR_RESOURCES",
  union_gpu_wait_started_at: 1700000000
};
const now = 1700003600000;

describe("Union GPU timing", () => {
  it("measures resource wait from the scheduler transition", () => {
    expect(unionTimingLabel("setup", waiting, now)).toContain("1h 0m 0s");
    expect(unionTimingLabel("running", { ...waiting, started_at: 1700000010 }, now)).toContain("Waiting for GPU");
  });

  it("shows elapsed wait and actual GPU start for a finished attempt", () => {
    const gpuStart = 1796405352.258617;
    expect(unionTimingLabel("finished", {
      union_run_id: "completed-run",
      union_gpu_wait_started_at: 1796398982.604959,
      union_gpu_running_at: gpuStart
    }, now)).toBe(`GPU wait 1h 46m 10s · GPU started ${formatDateTime(gpuStart)}`);
  });

  it("keeps dispatch elapsed separate and suppresses waiting from inactive attempts", () => {
    expect(unionTimingLabel("setup", { ...waiting, union_gpu_wait_started_at: null }, now, 1700000000))
      .toBe("Waiting for GPU · dispatched 1h 0m 0s ago");
    expect(unionTimingLabel("setup", { ...waiting, union_gpu_wait_started_at: null }, now)).toBe("Waiting for GPU");
    expect(unionTimingLabel("queued", waiting, now)).toBeNull();
    expect(unionTimingLabel("dispatched", waiting, now)).toBeNull();
    expect(unionTimingLabel("stopped", waiting, now)).toBeNull();
    expect(unionTimingLabel("setup", null, now)).toBeNull();
  });
});
