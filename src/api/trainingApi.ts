import { TRAINING_ENABLED } from './trainingContext';
import { submissionIdentity } from './submissionIdentity';
import { http, jobOrchestratorFileUrl, jobOrchestratorHttp } from "./client";
import type {
  DatasetItem,
  HostsPayload,
  JobInfo,
  JobItem,
  JobFolder,
  JobOrganization,
  JobStatus,
  QueueItem
} from "../types";
import { normalizeJobStatus } from "../utils/jobStatus";
import {
  getExampleJobInfo,
  getExampleJobLogs,
  getExampleJobProgress,
  getExampleJobResult,
  getExampleJobStatus,
  listExampleJobs
} from "../mocks/exampleJobs";

const DEV_JOBS_ORCHESTRATOR_TIMEOUT_MS = 15000;

export interface DatasetCreatePayload {
  name: string;
  site_id: string;
  citylearn_configs: Record<string, unknown>;
  description?: string;
  period?: number;
  from_ts?: string;
  until_ts?: string;
}

export interface DatasetSiteItem {
  site_id: string;
  buildings: string[];
}

export interface DatasetCreateResponse {
  message: string;
  name: string;
  description?: string;
  format?: string;
  type?: string;
  formats?: string[];
  format_counts?: Record<string, number>;
  warnings?: string[];
  validation?: Record<string, unknown>;
}

export interface RunSimulationPayload {
  idempotency_key?: string;
  config?: Record<string, unknown>;
  config_path?: string;
  target_host?: string;
  target_worker_profile?: "cpu" | "gpu";
  save_as?: string;
  job_name?: string;
  submitted_by?: string;
  image_tag?: string;
  deucalion_options?: {
    account?: string;
    partition?: string;
    time_limit?: string;
    cpus_per_task?: number;
    mem_gb?: number;
    gpus?: number;
    modules?: string[];
    command_mode?: "run" | "exec";
    datasets?: string[];
    required_paths?: string[];
  };
}

export interface JobActionResponse {
  message?: string;
  status?: JobStatus;
  job_id?: string;
}

export interface WorkerAuthenticationResponse {
  worker_id: string;
  action: "union_authenticate";
  request_id: string;
  requested_at: number;
}

export interface JobImageTag {
  name: string;
  last_updated?: string;
  digest?: string | null;
  deucalion_ready?: boolean;
  jetson_ready?: boolean;
  union_ready?: boolean;
}

export interface JobImageVersionsResponse {
  repository: string;
  sif_repository?: string;
  jetson_tag_suffix?: string;
  union_tag_suffix?: string;
  tags: JobImageTag[];
  count: number;
  cached: boolean;
  fetched_at: number;
}

export async function listDatasets(): Promise<DatasetItem[]> {
  return jobOrchestratorHttp<DatasetItem[]>("/datasets");
}

export async function listDatasetSites(): Promise<{ sites: DatasetSiteItem[] }> {
  return jobOrchestratorHttp<{ sites: DatasetSiteItem[] }>("/dataset/sites");
}

export async function createDataset(payload: DatasetCreatePayload): Promise<DatasetCreateResponse> {
  return jobOrchestratorHttp<DatasetCreateResponse>("/dataset", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function uploadDataset(payload: { file: File; name: string }): Promise<{
  message: string;
  name: string;
  format?: string;
  type?: string;
  formats?: string[];
  format_counts?: Record<string, number>;
}> {
  const formData = new FormData();
  formData.append("file", payload.file);
  formData.append("name", payload.name);
  return jobOrchestratorHttp<{
    message: string;
    name: string;
    format?: string;
    type?: string;
    formats?: string[];
    format_counts?: Record<string, number>;
  }>("/dataset/upload", {
    method: "POST",
    body: formData
  });
}

export async function deleteDataset(name: string): Promise<{ message: string }> {
  return jobOrchestratorHttp<{ message: string }>(`/dataset/${encodeURIComponent(name)}`, {
    method: "DELETE"
  });
}

export function datasetDownloadUrl(name: string): string {
  return jobOrchestratorFileUrl(`/dataset/download/${encodeURIComponent(name)}`);
}

interface DatasetDateWindow {
  installation: string;
  oldest_record: string;
  newest_record: string;
}

export async function listDatesAvailable(siteId: string): Promise<DatasetDateWindow[]> {
  return jobOrchestratorHttp<DatasetDateWindow[]>(`/dataset/dates-available/${encodeURIComponent(siteId)}`);
}

export async function listExperimentConfigs(): Promise<string[]> {
  return jobOrchestratorHttp<string[]>("/experiment-configs");
}

export async function getExperimentConfig(
  fileName: string
): Promise<{ yaml_content: string }> {
  const yamlContent = await jobOrchestratorHttp<string>(
    `/experiment-config/${encodeURIComponent(fileName)}`,
    undefined,
    { responseType: "text" }
  );
  return { yaml_content: yamlContent };
}

export async function saveExperimentConfig(payload: {
  file_name: string;
  yaml_content: string;
}): Promise<{ message: string; file: string }> {
  return jobOrchestratorHttp<{ message: string; file: string }>("/experiment-config/create", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function updateExperimentConfig(payload: {
  file_name: string;
  yaml_content: string;
}): Promise<{ message: string; file?: string }> {
  return jobOrchestratorHttp<{ message: string; file?: string }>(
    `/experiment-config/${encodeURIComponent(payload.file_name)}`,
    {
      method: "PUT",
      body: JSON.stringify({ yaml_content: payload.yaml_content })
    }
  );
}

export async function deleteExperimentConfig(fileName: string): Promise<{ message: string }> {
  return jobOrchestratorHttp<{ message: string }>(`/experiment-config/${encodeURIComponent(fileName)}`, {
    method: "DELETE"
  });
}

export async function runSimulation(payload: RunSimulationPayload): Promise<{
  job_id: string;
  status: JobStatus;
  host?: string;
  job_name?: string;
  image_tag?: string;
  image?: string;
}> {
  const intent = payload.idempotency_key ? undefined : submissionIdentity({ ...payload });
  const result = await jobOrchestratorHttp<{
    job_id: string;
    status: string;
    host?: string;
    job_name?: string;
    image_tag?: string;
    image?: string;
  }>("/run-simulation", {
    method: "POST",
    body: JSON.stringify({ ...payload, idempotency_key: payload.idempotency_key || intent?.key })
  });
  intent?.acknowledge();
  return {
    ...result,
    status: normalizeJobStatus(result.status)
  };
}

export function listLocalJobs(): JobItem[] {
  if (TRAINING_ENABLED) return [];
  return listExampleJobs().map((item) => ({
    ...item,
    status: normalizeJobStatus(item.status)
  }));
}

export function listJobsInitialData(): JobItem[] | undefined {
  if (!import.meta.env.DEV) return undefined;
  const localJobs = listLocalJobs();
  return localJobs.length > 0 ? localJobs : undefined;
}

export interface JobsIndex {
  items: JobItem[];
  supports_batches: boolean;
  revision?: string;
}

type JobsIndexResponse = JobsIndex & { base_revision?: string; removed_job_ids?: string[] };

export async function listJobsIndex(signal?: AbortSignal, previous?: JobsIndex): Promise<JobsIndex> {
  if (!TRAINING_ENABLED) return { items: await listJobs(), supports_batches: false };
  const search = new URLSearchParams({ view: "index" });
  if (previous?.revision) search.set("since", previous.revision);
  const response = await jobOrchestratorHttp<JobsIndexResponse | JobItem[]>(`/jobs?${search}`, { signal });
  const index: JobsIndexResponse = Array.isArray(response)
    ? { items: response, supports_batches: false }
    : response;
  const changed = index.items.map((item) => ({ ...item, status: normalizeJobStatus(item.status) }));
  let items = changed;
  if (index.base_revision) {
    if (!previous || previous.revision !== index.base_revision) {
      if (previous?.revision) return listJobsIndex(signal);
      throw new Error("Training returned a job index update without a matching base.");
    }
    if (previous.revision === index.revision && !changed.length && !index.removed_job_ids?.length) {
      return previous;
    }
    const merged = new Map(previous.items.map((item) => [item.job_id, item]));
    index.removed_job_ids?.forEach((jobId) => merged.delete(jobId));
    changed.forEach((item) => merged.set(item.job_id, item));
    items = [...merged.values()];
  }
  if (index.supports_batches) {
    items.sort((a, b) => (b.submitted_at ?? 0) - (a.submitted_at ?? 0) || a.job_id.localeCompare(b.job_id));
  }
  return { items, supports_batches: index.supports_batches, revision: index.revision };
}

export async function listJobDetails(jobIds: string[], signal: AbortSignal): Promise<JobItem[]> {
  const search = new URLSearchParams({ job_ids: jobIds.join(",") });
  return jobOrchestratorHttp<JobItem[]>(`/jobs?${search}`, { signal });
}

export async function listJobs(): Promise<JobItem[]> {
  let requestError: unknown = null;
  let backendJobs: JobItem[] = [];
  const localExampleJobs = listLocalJobs();
  let backendTimeoutId: number | null = null;

  try {
    const controller =
      import.meta.env.DEV && localExampleJobs.length > 0 ? new AbortController() : null;
    backendTimeoutId = controller
      ? window.setTimeout(() => controller.abort(), DEV_JOBS_ORCHESTRATOR_TIMEOUT_MS)
      : null;

    const result = await jobOrchestratorHttp<
      Array<
        Omit<JobItem, "status"> & {
          status: string;
          job_info: JobInfo;
        }
      >
    >("/jobs", controller ? { signal: controller.signal } : undefined);
    backendJobs = result.map((item) => ({
      ...item,
      status: normalizeJobStatus(item.status)
    }));
  } catch (error) {
    requestError = error;
  } finally {
    if (backendTimeoutId) window.clearTimeout(backendTimeoutId);
  }

  const merged = new Map<string, JobItem>();
  backendJobs.forEach((item) => merged.set(item.job_id, item));
  localExampleJobs.forEach((item) => {
    if (!merged.has(item.job_id)) merged.set(item.job_id, item);
  });

  if (merged.size === 0 && requestError) {
    throw requestError;
  }

  return Array.from(merged.values());
}

export async function getJobStatus(jobId: string, signal?: AbortSignal): Promise<{ job_id: string; status: JobStatus }> {
  const local = getExampleJobStatus(jobId);
  if (local) {
    return { job_id: jobId, status: normalizeJobStatus(local) };
  }

  const result = await jobOrchestratorHttp<{ job_id: string; status: string }>(`/status/${encodeURIComponent(jobId)}`, { signal });
  return {
    ...result,
    status: normalizeJobStatus(result.status)
  };
}

export async function getJobInfo(jobId: string, signal?: AbortSignal): Promise<JobInfo> {
  const local = getExampleJobInfo(jobId);
  if (local) return local;
  return jobOrchestratorHttp<JobInfo>(`/job-info/${encodeURIComponent(jobId)}`, { signal });
}

export async function getJobProgress(jobId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const local = getExampleJobProgress(jobId);
  if (local) return local;
  return jobOrchestratorHttp<Record<string, unknown>>(`/progress/${encodeURIComponent(jobId)}`, { signal });
}

export async function getJobResult(jobId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const local = getExampleJobResult(jobId);
  if (local) return local;
  return jobOrchestratorHttp<Record<string, unknown>>(`/result/${encodeURIComponent(jobId)}`, { signal });
}

export async function getJobFileLogs(jobId: string, signal?: AbortSignal): Promise<string> {
  const local = await getExampleJobLogs(jobId);
  if (local) return local;
  return jobOrchestratorHttp<string>(`/file-logs/${encodeURIComponent(jobId)}`, { signal }, {
    responseType: "text"
  });
}

export async function getJobLogs(jobId: string): Promise<string> {
  const local = await getExampleJobLogs(jobId);
  if (local) return local;
  return jobOrchestratorHttp<string>(`/logs/${encodeURIComponent(jobId)}`, undefined, {
    responseType: "text"
  });
}

export interface JobLogsChunkResponse {
  job_id: string;
  text: string;
  next_offset: number;
  truncated: boolean;
  available: boolean;
  message?: string | null;
}

function normalizeLogsChunkResponse(
  jobId: string,
  payload: unknown,
  requestedOffset?: number
): JobLogsChunkResponse {
  const safeOffset =
    typeof requestedOffset === "number" && Number.isFinite(requestedOffset) && requestedOffset >= 0
      ? Math.floor(requestedOffset)
      : 0;

  const fallbackFromText = (text: string): JobLogsChunkResponse => ({
    job_id: jobId,
    text,
    next_offset: safeOffset + text.length,
    truncated: false,
    available: text.trim().length > 0,
    message: text.trim().length > 0 ? null : "No logs available yet."
  });

  if (typeof payload === "string") {
    const raw = payload.trim();
    if (raw.startsWith("{") || raw.startsWith("[")) {
      try {
        return normalizeLogsChunkResponse(jobId, JSON.parse(payload), requestedOffset);
      } catch {
        return fallbackFromText(payload);
      }
    }
    return fallbackFromText(payload);
  }

  if (!payload || typeof payload !== "object") {
    return fallbackFromText("");
  }

  const record = payload as Record<string, unknown>;
  const text = typeof record.text === "string" ? record.text : "";
  const nextOffsetRaw =
    typeof record.next_offset === "number"
      ? record.next_offset
      : typeof record.nextOffset === "number"
        ? record.nextOffset
        : safeOffset + text.length;

  return {
    job_id: typeof record.job_id === "string" ? record.job_id : jobId,
    text,
    next_offset: Number.isFinite(nextOffsetRaw) ? Math.max(0, Math.floor(nextOffsetRaw)) : safeOffset + text.length,
    truncated: Boolean(record.truncated),
    available:
      typeof record.available === "boolean"
        ? record.available
        : text.trim().length > 0,
    message: typeof record.message === "string" ? record.message : null
  };
}

export async function getJobLogsChunk(
  jobId: string,
  params?: { offset?: number; tailLines?: number; maxBytes?: number },
  signal?: AbortSignal
): Promise<JobLogsChunkResponse> {
  const query = new URLSearchParams();
  if (typeof params?.offset === "number" && Number.isFinite(params.offset) && params.offset >= 0) {
    query.set("offset", String(Math.floor(params.offset)));
  }
  if (typeof params?.tailLines === "number" && Number.isFinite(params.tailLines) && params.tailLines > 0) {
    query.set("tail_lines", String(Math.floor(params.tailLines)));
  }
  if (typeof params?.maxBytes === "number" && Number.isFinite(params.maxBytes) && params.maxBytes > 0) {
    query.set("max_bytes", String(Math.floor(params.maxBytes)));
  }
  const suffix = query.toString();
  const payload = await jobOrchestratorHttp<unknown>(
    `/logs-chunk/${encodeURIComponent(jobId)}${suffix ? `?${suffix}` : ""}`,
    { signal }
  );
  return normalizeLogsChunkResponse(jobId, payload, params?.offset);
}

export async function getJobResolvedConfig(jobId: string): Promise<{ yaml_content: string }> {
  const yamlContent = await jobOrchestratorHttp<string>(
    `/job-resolved-config/${encodeURIComponent(jobId)}`,
    undefined,
    { responseType: "text" }
  );
  return { yaml_content: yamlContent };
}

export async function stopJob(jobId: string): Promise<JobActionResponse> {
  return jobOrchestratorHttp<JobActionResponse>(`/stop/${encodeURIComponent(jobId)}`, {
    method: "POST"
  });
}

export async function opsStopJob(payload: { job_id: string; reason?: string }): Promise<JobActionResponse> {
  const { job_id, reason = "ops_stop" } = payload;
  return jobOrchestratorHttp<JobActionResponse>(`/ops/jobs/${encodeURIComponent(job_id)}/stop`, {
    method: "POST",
    body: JSON.stringify({ reason })
  });
}

export async function deleteJob(jobId: string): Promise<JobActionResponse> {
  return jobOrchestratorHttp<JobActionResponse>(`/job/${encodeURIComponent(jobId)}`, {
    method: "DELETE"
  });
}

export async function listJobFolders(owner: string): Promise<JobFolder[]> {
  const query = new URLSearchParams({ owner });
  return jobOrchestratorHttp<JobFolder[]>(`/job-folders?${query.toString()}`);
}

export async function createJobFolder(payload: { owner: string; name: string }): Promise<JobFolder> {
  return jobOrchestratorHttp<JobFolder>("/job-folders", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function renameJobFolder(payload: {
  folder_id: string;
  owner: string;
  name: string;
}): Promise<JobFolder> {
  return jobOrchestratorHttp<JobFolder>(`/job-folders/${encodeURIComponent(payload.folder_id)}`, {
    method: "PUT",
    body: JSON.stringify({ owner: payload.owner, name: payload.name })
  });
}

export async function deleteJobFolder(payload: { folder_id: string; owner: string }): Promise<{ message: string }> {
  const query = new URLSearchParams({ owner: payload.owner });
  return jobOrchestratorHttp<{ message: string }>(
    `/job-folders/${encodeURIComponent(payload.folder_id)}?${query.toString()}`,
    { method: "DELETE" }
  );
}

export async function moveJobToFolder(payload: {
  job_id: string;
  owner: string;
  folder_id: string | null;
}): Promise<{ message: string; job_id: string; organization: JobOrganization }> {
  return jobOrchestratorHttp<{ message: string; job_id: string; organization: JobOrganization }>(
    `/job/${encodeURIComponent(payload.job_id)}/folder`,
    {
      method: "PUT",
      body: JSON.stringify({ owner: payload.owner, folder_id: payload.folder_id })
    }
  );
}

export async function archiveJob(payload: {
  job_id: string;
  owner: string;
}): Promise<{ message: string; job_id: string; organization: JobOrganization }> {
  return jobOrchestratorHttp<{ message: string; job_id: string; organization: JobOrganization }>(
    `/job/${encodeURIComponent(payload.job_id)}/archive`,
    { method: "POST", body: JSON.stringify({ owner: payload.owner }) }
  );
}

export async function restoreArchivedJob(payload: {
  job_id: string;
  owner: string;
}): Promise<{ message: string; job_id: string; organization: JobOrganization }> {
  return jobOrchestratorHttp<{ message: string; job_id: string; organization: JobOrganization }>(
    `/job/${encodeURIComponent(payload.job_id)}/restore`,
    { method: "POST", body: JSON.stringify({ owner: payload.owner }) }
  );
}

export async function listQueue(): Promise<QueueItem[]> {
  return jobOrchestratorHttp<QueueItem[]>("/queue");
}

export async function listHosts(workspaceId?: string, signal?: AbortSignal): Promise<HostsPayload> {
  return jobOrchestratorHttp<HostsPayload>("/hosts", { signal }, { workspaceId });
}

export async function authenticateWorker(workerId: string): Promise<WorkerAuthenticationResponse> {
  return jobOrchestratorHttp<WorkerAuthenticationResponse>(
    `/ops/workers/${encodeURIComponent(workerId)}/authenticate`,
    { method: "POST" }
  );
}

export async function opsRecoverJob(jobId: string): Promise<JobActionResponse> {
  return jobOrchestratorHttp<JobActionResponse>(`/ops/jobs/${encodeURIComponent(jobId)}/recover`, {
    method: "POST"
  });
}

export async function listJobImageVersions(params?: {
  repository?: string;
  limit?: number;
}): Promise<JobImageVersionsResponse> {
  const search = new URLSearchParams();
  if (params?.repository) search.set("repository", params.repository);
  if (params?.limit) search.set("limit", String(params.limit));
  const suffix = search.size ? `?${search.toString()}` : "";
  return jobOrchestratorHttp<JobImageVersionsResponse>(`/job-images/versions${suffix}`);
}

export async function opsRequeueJob(payload: {
  job_id: string;
  force?: boolean;
  preferred_host?: string | null;
  require_host?: boolean | null;
}): Promise<JobActionResponse> {
  const { job_id, ...body } = payload;
  return jobOrchestratorHttp<JobActionResponse>(`/ops/jobs/${encodeURIComponent(job_id)}/requeue`, {
    method: "POST",
    body: JSON.stringify(body)
  });
}

export async function opsFailJob(payload: {
  job_id: string;
  reason?: string;
  force?: boolean;
}): Promise<JobActionResponse> {
  const { job_id, ...body } = payload;
  return jobOrchestratorHttp<JobActionResponse>(`/ops/jobs/${encodeURIComponent(job_id)}/fail`, {
    method: "POST",
    body: JSON.stringify(body)
  });
}

export async function opsCancelJob(payload: {
  job_id: string;
  reason?: string;
  force?: boolean;
}): Promise<JobActionResponse> {
  const { job_id, ...body } = payload;
  return jobOrchestratorHttp<JobActionResponse>(`/ops/jobs/${encodeURIComponent(job_id)}/cancel`, {
    method: "POST",
    body: JSON.stringify(body)
  });
}

export async function opsCleanupQueue(force = false): Promise<{ count: number; removed: string[] }> {
  return jobOrchestratorHttp<{ count: number; removed: string[] }>("/ops/queue/cleanup", {
    method: "POST",
    body: JSON.stringify({ force })
  });
}

export async function opsCleanupJobs(keep?: string[]): Promise<{
  removed: string[];
  kept: string[];
  count: number;
}> {
  return jobOrchestratorHttp<{ removed: string[]; kept: string[]; count: number }>("/ops/jobs/cleanup", {
    method: "POST",
    body: JSON.stringify({ keep })
  });
}

export async function listEnergyCommunities(): Promise<{ energy_communities: string[] }> {
  return http<{ energy_communities: string[] }>("/energy-communities");
}
