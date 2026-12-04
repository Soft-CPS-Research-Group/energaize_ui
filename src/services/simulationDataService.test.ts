import { afterEach, expect, it, vi } from "vitest";
vi.hoisted(() => vi.resetModules());
import { getSimulationDataIndex, readJobFile, readSimulationDataFile } from "./simulationDataService";

vi.mock("../api/trainingContext", () => ({
  TRAINING_ENABLED: true,
  TRAINING_API: "/ai-training-api",
  trainingScopeUrl: (path: string) => "/api/training/workspaces/laboratory" + path,
  trainingHeaders: () => ({ Authorization: "Bearer test-session" })
}));

afterEach(() => vi.unstubAllGlobals());

it("reads the scoped Union index and all parts of an episode using GET", async () => {
  const first = "exported_data_community_ep0_part00000.parquet";
  const second = "exported_data_community_ep0_part00001.parquet";
  const index = "/simulation-data/index";
  const file = "/simulation-data/file";
  const fetch = vi.fn(async (input: string) => {
    const url = new URL(input, "http://test.local");
    if (url.pathname.endsWith(index)) {
      return Response.json({ session: "evaluation", files: [second, first, "exported_kpis.parquet"] });
    }
    const path = url.searchParams.get("relative_path");
    if (path === first) return new Response('"timestamp","power"\n0,1.5\n');
    if (path === second) return new Response('"timestamp","power"\n900,2.5\n');
    return new Response(new Uint8Array([0x50, 0x41, 0x52, 0x31]));
  });
  vi.stubGlobal("fetch", fetch);

  const source = await getSimulationDataIndex({ jobId: "union-job" });
  expect(source.files.map((entry) => entry.kind)).toEqual(["community", "kpi"]);
  await expect(readSimulationDataFile(source, first)).resolves.toBe('"timestamp","power"\n0,1.5\n900,2.5\n');
  const original = await readJobFile<Blob>(source.jobId, source.session, "exported_kpis.parquet", "blob");
  expect(original.size).toBe(4);
  const base = "/ai-training-api/api/training/workspaces/laboratory/bridge";
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    `${base}${index}?job_id=union-job&session=latest`,
    `${base}${file}?job_id=union-job&session=evaluation&relative_path=${first}&representation=csv`,
    `${base}${file}?job_id=union-job&session=evaluation&relative_path=${second}&representation=csv`,
    `${base}${file}?job_id=union-job&session=evaluation&relative_path=exported_kpis.parquet`
  ]);
});
