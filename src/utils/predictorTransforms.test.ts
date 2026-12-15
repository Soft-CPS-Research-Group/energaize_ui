import { describe, expect, it } from "vitest";
import { buildPredictorTimeline } from "./predictorTransforms";

describe("buildPredictorTimeline", () => {
  it("keeps simulated values apart from measured ones", () => {
    const { data } = buildPredictorTimeline({
      consumption: [{ timestamp: "2026-12-15T10:00:00", value: 0.2 }],
      production: [],
      simulatedConsumption: [{ timestamp: "2026-12-15T10:15:00", value: 0.3 }],
      simulatedProduction: [],
    });
    expect(data.map((pt) => [pt.actualConsumption, pt.simulatedConsumption])).toEqual([
      [0.2, null],
      [null, 0.3],
    ]);
  });
});
