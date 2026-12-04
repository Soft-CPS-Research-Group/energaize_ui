import { ApiError, jobOrchestratorHttp } from "../api/client";
import { TRAINING_ENABLED } from "../api/trainingContext";
import type { SimulationDataFileEntry } from "../types";
import { parseSimulationDataFile, simulationPartGroup } from "../utils/simulationData";

interface MockCsvEntry {
  jobId: string;
  relativePath: string;
  loader: () => Promise<string>;
}

interface BackendIndexResponse {
  root_path?: string;
  session?: string;
  files: string[];
  available_days?: string[];
}

export interface SimulationDataSource {
  provider: "mock" | "backend";
  jobId: string;
  session: string | null;
  rootPath: string;
  files: SimulationDataFileEntry[];
  availableDays?: string[];
  partsByFile?: Map<string, string[]>;
}

interface GetSimulationDataIndexInput {
  jobId: string;
  simulationDataDir?: string | null;
  simulationDataAvailable?: boolean | null;
  simulationDataSessionDefault?: string | null;
}

const PROVIDER_MODE = String(import.meta.env.VITE_SIMULATION_DATA_PROVIDER || "backend").toLowerCase();

const csvLoaders = import.meta.glob("../../example/jobs/*/results/simulation_data/**/*.csv", {
  import: "default",
  query: "?raw"
}) as Record<string, () => Promise<string>>;

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\/+/, "");
}

function parseMockEntry(path: string, loader: () => Promise<string>): MockCsvEntry | null {
  const normalized = normalizePath(path);
  const match = normalized.match(/example\/jobs\/([^/]+)\/results\/simulation_data\/(.+)$/);
  if (!match) return null;
  return {
    jobId: match[1],
    relativePath: match[2],
    loader
  };
}

const mockEntries: MockCsvEntry[] = Object.entries(csvLoaders)
  .map(([path, loader]) => parseMockEntry(path, loader))
  .filter((entry): entry is MockCsvEntry => Boolean(entry));

const mockByJob = new Map<string, MockCsvEntry[]>();
mockEntries.forEach((entry) => {
  const group = mockByJob.get(entry.jobId) || [];
  group.push(entry);
  mockByJob.set(entry.jobId, group);
});

function resolveJobId(jobId: string, simulationDataDir: string | null): string {
  if (jobId) return jobId;
  if (!simulationDataDir) return "";
  const normalized = simulationDataDir.replace(/\\/g, "/");
  const match = normalized.match(/\/jobs\/([^/]+)(?:\/attempts\/[^/]+)?\/results\/simulation_data/i);
  return match ? match[1] : "";
}

async function readBackend<T>(path: string, fields: Record<string, string>, responseType: "json" | "text" | "blob") {
  if (TRAINING_ENABLED) {
    try {
      const query = new URLSearchParams(fields);
      return await jobOrchestratorHttp<T>(`${path}?${query}`, undefined, { responseType });
    } catch (error) {
      // Older Training deployments expose this read as a POST only.
      if (!(error instanceof ApiError) || error.status !== 405) throw error;
    }
  }
  return jobOrchestratorHttp<T>(path, { method: "POST", body: JSON.stringify(fields) }, { responseType });
}

export async function readJobFile<T extends string | Blob>(
  jobId: string,
  session: string | null,
  relativePath: string,
  responseType: "text" | "blob",
  representation?: "csv"
): Promise<T> {
  const fields: Record<string, string> = {
    job_id: jobId,
    session: session || "latest",
    relative_path: normalizePath(relativePath)
  };
  if (representation) fields.representation = representation;
  return readBackend<T>("/simulation-data/file", fields, responseType);
}

function getMockFiles(jobId: string): SimulationDataFileEntry[] {
  return (mockByJob.get(jobId) || [])
    .map((entry) => parseSimulationDataFile(entry.relativePath))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

export async function getSimulationDataIndex({
  jobId,
  simulationDataDir,
  simulationDataAvailable,
  simulationDataSessionDefault
}: GetSimulationDataIndexInput): Promise<SimulationDataSource> {
  const resolvedJobId = resolveJobId(jobId, simulationDataDir ?? null);

  if (PROVIDER_MODE === "backend" && resolvedJobId) {
    const emptySource: SimulationDataSource = {
      provider: "backend",
      jobId: resolvedJobId,
      session: simulationDataSessionDefault || "latest",
      rootPath: simulationDataDir || "",
      files: [],
      availableDays: []
    };
    // Absence of simulation CSVs does not imply absence of a deployment bundle.
    if (simulationDataAvailable === false) return emptySource;
    try {
      const response = await readBackend<BackendIndexResponse>("/simulation-data/index", {
        job_id: resolvedJobId,
        session: simulationDataSessionDefault || "latest"
      }, "json");
      const groups = new Map<string, string[]>();
      for (const path of [...response.files].sort()) {
        const key = simulationPartGroup(path);
        const parts = groups.get(key) || [];
        parts.push(path);
        groups.set(key, parts);
      }
      const partsByFile = new Map([...groups.values()].map((parts) => [parts[0], parts]));
      const files = [...partsByFile.keys()].map(parseSimulationDataFile);

      return {
        provider: "backend",
        jobId: resolvedJobId || jobId,
        session: response.session || simulationDataSessionDefault || "latest",
        rootPath: response.root_path || simulationDataDir || "",
        files,
        partsByFile,
        availableDays: response.available_days || []
      };
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return emptySource;
      throw error;
    }
  }

  return {
    provider: "mock",
    jobId: resolvedJobId || jobId,
    session: null,
    rootPath: simulationDataDir || "",
    files: getMockFiles(resolvedJobId || jobId),
    availableDays: []
  };
}

export async function readSimulationDataFile(
  source: SimulationDataSource,
  relativePath: string
): Promise<string> {
  const normalized = normalizePath(relativePath);
  if (source.provider === "backend") {
    const parts = source.partsByFile?.get(normalized) || [normalized];
    const records: string[] = [];
    for (const part of parts) {
      const projection = /\.parquet$/i.test(part) ? "csv" : undefined;
      const csv = await readJobFile<string>(source.jobId, source.session, part, "text", projection);
      records.push(records.length === 0 ? csv : csv.slice(csv.indexOf("\n") + 1));
    }
    return records.join("");
  }

  const candidates = mockByJob.get(source.jobId) || [];
  const match = candidates.find((entry) => normalizePath(entry.relativePath) === normalized);
  if (!match) {
    throw new Error(`Simulation file not found: ${relativePath}`);
  }
  return match.loader();
}

export function findSimulationDataDir(resultPayload: unknown): string | null {
  if (!resultPayload || typeof resultPayload !== "object") return null;
  const record = resultPayload as Record<string, unknown>;
  const candidates = [
    record.simulation_data_dir,
    record.simulation_data_path,
    record.results_dir,
    (record.evaluation as Record<string, unknown> | undefined)?.simulation_data_dir
  ];

  for (const value of candidates) {
    if (typeof value === "string" && value.trim() !== "") {
      return value;
    }
  }

  return null;
}

export function findSimulationDataSessionDefault(resultPayload: unknown): string | null {
  if (!resultPayload || typeof resultPayload !== "object") return null;
  const record = resultPayload as Record<string, unknown>;
  const value = record.simulation_data_session_default;
  if (typeof value === "string" && value.trim() !== "") {
    return value;
  }
  return null;
}

export function findSimulationDataAvailable(resultPayload: unknown): boolean | null {
  if (!resultPayload || typeof resultPayload !== "object") return null;
  const record = resultPayload as Record<string, unknown>;
  const value = record.simulation_data_available;
  return typeof value === "boolean" ? value : null;
}

export function findKpiSource(resultPayload: unknown): string | null {
  if (!resultPayload || typeof resultPayload !== "object") return null;
  const record = resultPayload as Record<string, unknown>;
  const value = record.kpi_source;
  if (typeof value === "string" && value.trim() !== "") {
    return value;
  }
  return null;
}
