import { useQuery } from "@tanstack/react-query";
import { listHosts } from "../api/trainingApi";
import { HOSTS_POLL_MS } from "../constants";
import { useAuth } from "../contexts/AuthContext";
import { useTrainingWorkspace } from "../contexts/TrainingWorkspaceContext";

export function useTrainingHosts(enabled = true) {
  const { session } = useAuth();
  const { id, queryClient } = useTrainingWorkspace();

  // The shell and its scoped pages share this request for the same account and workspace.
  return useQuery({
    queryKey: ["hosts", session?.email, session?.role, id],
    queryFn: ({ signal }) => listHosts(id, signal),
    staleTime: HOSTS_POLL_MS,
    refetchInterval: HOSTS_POLL_MS,
    networkMode: "always",
    enabled
  }, queryClient);
}
