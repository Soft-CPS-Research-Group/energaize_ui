import { formatDateTime, formatDurationSeconds } from "./time";

export function unionTimingLabel(status: string, details: Record<string, unknown> | null, nowMs: number): string | null {
  if (!details?.union_run_id || ["queued", "dispatched"].includes(status)) return null;
  const phase = String(details.union_phase).split(".").pop();
  const start = details.union_gpu_running_at;
  if (typeof start === "number" && Number.isFinite(start) && start > 0) {
    return `GPU started ${formatDateTime(start)}`;
  }
  if (phase !== "WAITING_FOR_RESOURCES" || !["setup", "running"].includes(status)) return null;
  const wait = details.union_gpu_wait_started_at;
  if (typeof wait !== "number" || !Number.isFinite(wait) || wait <= 0) return "Waiting for GPU";
  return `Waiting for GPU · ${formatDurationSeconds(nowMs / 1000 - wait)} (since ${formatDateTime(wait)})`;
}
