import { afterEach, expect, it, vi } from "vitest";
import { latestPublication } from "./ArchivedForecast";

const now = Date.parse("2026-12-16T02:15:12Z");
const actual = {
  issued_at: "2026-12-16T02:01:00Z", quality: "available", unit: "kW", generated: false,
  intervals: [{ period_start: "2026-12-16T02:15:00Z", period_end: "2026-12-16T02:30:00Z", value: 0 }],
};

async function read(vintages: unknown[], site = "hq", status = "linked") {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    site_id: site, source_status: status, vintages,
  })));
  return latestPublication("hq", "PR01", "power", new AbortController().signal, now);
}
afterEach(() => { vi.unstubAllGlobals(); });

it("keeps the most recent measured publication across the quarter boundary", async () => {
  const later = { ...actual, issued_at: "2026-12-16T02:15:02Z" };
  expect(await read([later, actual, { ...actual, generated: true }])).toBe(later.issued_at);
});

it("rejects generated, stale, future, incomplete, mis-scoped and out-of-window forecasts", async () => {
  expect(await read([actual], "sm")).toBeUndefined();
  expect(await read([actual], "hq", "ambiguous")).toBeUndefined();
  expect(await read([
    { ...actual, generated: true },
    { ...actual, issued_at: "2026-12-16T01:58:00Z" },
    { ...actual, issued_at: "2026-12-16T02:16:00Z" },
    { ...actual, unit: "W" },
    { ...actual, quality: "partial" },
    { ...actual, intervals: [{ ...actual.intervals[0], value: null }] },
    { ...actual, intervals: [{ ...actual.intervals[0], period_end: new Date(now).toISOString() }] },
  ])).toBeUndefined();
});
