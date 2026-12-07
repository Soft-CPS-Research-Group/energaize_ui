import type { JobStatus } from "../types";

export function normalizeJobStatus(value: string | undefined | null): JobStatus {
  if (!value) return "unknown";
  return value.trim() || "unknown";
}

export function jobStatusTone(status: JobStatus): "info" | "success" | "warning" | "error" {
  const key = status.toLowerCase();

  if (key === "running") {
    return "info";
  }

  if (
    key.includes("fail") ||
    key.includes("error") ||
    key.includes("cancel") ||
    key.includes("offline")
  ) {
    return "error";
  }

  if (
    key.includes("finish") ||
    key.includes("complete") ||
    key.includes("success") ||
    key.includes("stopped") ||
    key.includes("done")
  ) {
    return "success";
  }

  if (
    key.includes("queue") ||
    key.includes("export") ||
    key.includes("setup") ||
    key.includes("launch") ||
    key.includes("dispatch") ||
    key.includes("recover") ||
    key.includes("progress") ||
    key.includes("pending") ||
    key.includes("stop_requested")
  ) {
    return "warning";
  }

  return "info";
}

export function prettyJobStatus(status: JobStatus): string {
  return status.replaceAll("_", " ");
}

export function resolveDisplayJobStatus(status: JobStatus, progressPercent?: number | null): JobStatus {
  const key = status.toLowerCase();
  if (key === "recovering") {
    return "exporting";
  }
  if (key === "running" && typeof progressPercent === "number" && progressPercent >= 99.5) {
    return "exporting";
  }
  return status;
}

export function isCompletedForResults(status: JobStatus): boolean {
  const key = status.toLowerCase();

  const blockedTokens = [
    "fail",
    "error",
    "cancel",
    "stopp",
    "queue",
    "running",
    "progress",
    "pending",
    "setup",
    "launch",
    "dispatch",
    "recover"
  ];

  if (blockedTokens.some((token) => key.includes(token))) {
    return false;
  }

  const completedTokens = ["complete", "completed", "success", "finished", "done"];
  return completedTokens.some((token) => key.includes(token));
}

export function canDeleteJobStatus(status: JobStatus): boolean {
  return ["finished", "failed", "stopped", "canceled"].includes(status.trim().toLowerCase());
}

export function hasLiveJobProgress(status: JobStatus): boolean {
  return ["dispatched", "setup", "running", "recovering", "stop_requested"].includes(
    status.trim().toLowerCase()
  );
}
