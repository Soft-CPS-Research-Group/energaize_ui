import { formatDateTime, formatDurationSeconds } from "./time";

function schedulerTimestamp(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function unionTimingLabel(
  status: string,
  details: Record<string, unknown> | null,
  nowMs: number,
  dispatchedAt?: number | null
): string | null {
  if (!details?.union_run_id || ["queued", "dispatched"].includes(status)) return null;

  const wait = schedulerTimestamp(details.union_gpu_wait_started_at);
  const start = schedulerTimestamp(details.union_gpu_running_at);
  if (start !== null) {
    const started = `GPU started ${formatDateTime(start)}`;
    return wait !== null && wait <= start
      ? `GPU wait ${formatDurationSeconds(start - wait)} · ${started}`
      : started;
  }

  const phase = String(details.union_phase).split(".").pop();
  if (phase === "WAITING_FOR_RESOURCES" && ["setup", "running", "recovering"].includes(status)) {
    if (wait !== null) {
      return `Waiting for GPU · ${formatDurationSeconds(nowMs / 1000 - wait)} (since ${formatDateTime(wait)})`;
    }
    const dispatch = schedulerTimestamp(dispatchedAt);
    return dispatch === null
      ? "Waiting for GPU"
      : `Waiting for GPU · dispatched ${formatDurationSeconds(nowMs / 1000 - dispatch)} ago`;
  }

  const workerStart = schedulerTimestamp(details.started_at);
  return status === "running" && workerStart !== null
    ? `Execution started ${formatDateTime(workerStart)}`
    : null;
}
