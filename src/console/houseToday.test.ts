import { describe, expect, it, vi } from "vitest";
import { readHouseToday, summarizeToday, todayWindow, type HouseTodayScope, type TodayInput } from "./houseToday";
import type { MeasurementPoint } from "./measurementData";
import type { readJson } from "./readJson";

const hour = 3_600_000;
const start = Date.parse("2026-07-14T23:00:00Z");
const range = { start, end: start + 3 * hour };
const iso = (time: number) => new Date(time).toISOString();
const input = (id: string, sign: 1 | -1 = 1): TodayInput => ({ id, unit: "kWh", mode: "interval", sign });
const interval = (id: string, index: number, value: number, fields?: Partial<MeasurementPoint>): MeasurementPoint => ({
  id: id + index, timestamp: iso(start + (index + 1) * hour), value,
  period_start: iso(start + index * hour), period_end: iso(start + (index + 1) * hour), ...fields,
});
const metrics: HouseTodayScope = { metrics: {
  consumption: [input("grid"), input("export", -1), input("solar"), input("discharge"), input("charge", -1)],
  production: [input("solar")],
  gridImport: [input("grid")],
} };

describe("house totals today", () => {
  it("uses the house’s midnight across a summer offset and a DST transition", () => {
    expect(todayWindow("Europe/Lisbon", Date.parse("2026-07-15T12:15:39Z"))).toEqual({
      start, end: Date.parse("2026-07-15T12:15:00Z"), zone: "Europe/Lisbon",
    });
    expect(todayWindow("Europe/Lisbon", Date.parse("2026-03-29T12:15:39Z")).start)
      .toBe(Date.parse("2026-03-29T00:00:00Z"));
  });

  it("sums imports rather than net exchange and reconciles consumption with generation and storage", () => {
    const readings = new Map([
      ["grid", [interval("grid", 0, 3), interval("grid", 1, 2)]],
      ["export", [interval("export", 0, 1), interval("export", 1, 0)]],
      ["solar", [interval("solar", 0, 2), interval("solar", 1, 0)]],
      ["discharge", [interval("discharge", 0, 1), interval("discharge", 1, 0)]],
      ["charge", [interval("charge", 0, 0), interval("charge", 1, .5)]],
    ]);
    const result = summarizeToday(metrics, range, readings);
    expect(result.totals.gridImport).toEqual({ kwh: 5, estimated: false, partial: false });
    expect(result.totals.production?.kwh).toBe(2);
    expect(result.totals.consumption?.kwh).toBe(6.5);
    expect(result.latest).toBe(start + 2 * hour);
  });

  it("uses only common measured intervals and keeps a measured zero distinct from a missing channel", () => {
    const scope = { metrics: { consumption: [input("grid"), input("solar")], production: [input("solar")], gridImport: [input("grid")] } };
    const readings = new Map([
      ["grid", [interval("grid", 0, 1), interval("grid", 1, 8, { generated: true }), interval("grid", 2, 2)]],
      ["solar", [interval("solar", 1, 0), interval("solar", 2, 0)]],
    ]);
    const result = summarizeToday(scope, range, readings);
    expect(result.totals.gridImport).toEqual({ kwh: 3, estimated: false, partial: true });
    expect(result.totals.production?.kwh).toBe(0);
    expect(result.totals.consumption).toEqual({ kwh: 2, estimated: false, partial: true });
    readings.delete("solar");
    expect(summarizeToday(scope, range, readings).totals.consumption).toBeNull();
  });

  it("estimates energy from consecutive power samples and skips long gaps and counter resets", () => {
    const point = (index: number, value: number) => ({ id: String(index), timestamp: iso(start + index * hour), value });
    const power: TodayInput = { id: "power", unit: "W", mode: "instantaneous", seconds: 3600, sign: 1 };
    const counter: TodayInput = { ...input("counter"), mode: "cumulative" };
    const scope = { metrics: { consumption: [power], gridImport: [counter], production: null } };
    const readings = new Map([
      ["power", [point(0, 0), point(1, 2000), point(3, 4000)]],
      ["counter", [point(0, 90), point(1, 92), point(2, 1), point(3, 2)]],
    ]);
    const result = summarizeToday(scope, range, readings);
    expect(result.totals.consumption).toEqual({ kwh: 1, estimated: true, partial: false });
    expect(result.totals.gridImport).toEqual({ kwh: 3, estimated: false, partial: true });
  });

  it("follows raw pages once per channel and preserves totals from other sources on failure", async () => {
    const scope = { metrics: { consumption: [input("grid"), input("solar")], gridImport: [input("grid")], production: [input("solar")] } };
    const read = vi.fn(async (path: string) => {
      if (path.includes("/solar/series")) throw Error("Unavailable");
      if (path.includes("cursor=next")) return { points: [interval("grid", 1, 1)] };
      return { points: [interval("grid", 0, 2)], next_cursor: "next" };
    });
    const result = await readHouseToday(scope, range, read as typeof readJson, new AbortController().signal);
    expect(read).toHaveBeenCalledTimes(3);
    expect(result.failed).toBe(true);
    expect(result.totals.gridImport?.kwh).toBe(3);
    expect(result.totals.production).toBeNull();
  });
});
