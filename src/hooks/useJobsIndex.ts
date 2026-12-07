import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listJobsIndex, listJobsInitialData, type JobsIndex } from "../api/trainingApi";
import { JOB_LIST_POLL_MS } from "../constants";

const queryKey = ["jobs", "index"];

export function useJobsIndex({ enabled = true, poll = true } = {}) {
  const client = useQueryClient();
  return useQuery({
    queryKey,
    queryFn: ({ signal }) => listJobsIndex(signal, client.getQueryData<JobsIndex>(queryKey)),
    initialData: () => {
      const items = listJobsInitialData();
      return items && { items, supports_batches: false };
    },
    initialDataUpdatedAt: 0,
    staleTime: JOB_LIST_POLL_MS,
    refetchInterval: poll ? JOB_LIST_POLL_MS : false,
    enabled,
    networkMode: "always"
  });
}
