import { useEffect, useState } from "react";
import { queryOptions, useQueries } from "@tanstack/react-query";
import { listJobDetails } from "../api/trainingApi";
import { JOB_LIST_POLL_MS } from "../constants";
import type { JobItem } from "../types";
import { hasLiveJobProgress } from "../utils/jobStatus";

const PAGE_SIZE = 40;

export function useJobsListWindow(
  jobs: JobItem[],
  viewKey: string,
  showAll: boolean,
  supportsBatches: boolean
) {
  const [selection, setSelection] = useState({ key: "", count: PAGE_SIZE });
  const count = selection.key === viewKey ? selection.count : PAGE_SIZE;
  const visible = jobs.slice(0, showAll && !supportsBatches ? jobs.length : count);
  const batches = supportsBatches
    ? Array.from({ length: Math.ceil(visible.length / PAGE_SIZE) }, (_, index) =>
        visible.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE)
      )
    : [];
  const queries = useQueries({
    queries: batches.map((batch) => queryOptions({
      queryKey: ["job-list-details", batch.map(({ job_id, status, attempt_number }) =>
        [job_id, status, attempt_number ?? null]
      )],
      queryFn: ({ signal }) => listJobDetails(batch.map((job) => job.job_id), signal),
      staleTime: JOB_LIST_POLL_MS,
      refetchInterval: batch.some((job) => hasLiveJobProgress(job.status)) ? JOB_LIST_POLL_MS : false
    }))
  });
  const lastBatchReady = queries[queries.length - 1]?.isSuccess ?? true;
  const hasMore = visible.length < jobs.length;
  useEffect(() => {
    if (showAll && hasMore && lastBatchReady) {
      setSelection({ key: viewKey, count: count + PAGE_SIZE });
    }
  }, [showAll, hasMore, lastBatchReady, viewKey, count]);

  const details = new Map(queries.flatMap((query) => query.data ?? []).map((job) => [job.job_id, job]));
  const rows = visible.map((job) => {
    const detail = details.get(job.job_id);
    if (!detail) return job;
    return { ...detail, status: job.status, organization: job.organization };
  });
  const failures = queries.filter((query) => query.isError);
  return {
    rows,
    hasMore,
    loading: queries.some((query) => query.isPending),
    hasError: failures.length > 0,
    loadMore: () => setSelection({ key: viewKey, count: count + PAGE_SIZE }),
    retry: () => Promise.all(failures.map((query) => query.refetch()))
  };
}
