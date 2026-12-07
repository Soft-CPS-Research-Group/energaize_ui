import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { listJobsIndex } from "../../api/trainingApi";
import { AuthProvider } from "../../contexts/AuthContext";
import { TrainingWorkspaceProvider } from "../../contexts/TrainingWorkspaceContext";
import { UIProvider } from "../../contexts/UIContext";
import { useTrainingHosts } from "../../hooks/useTrainingHosts";
import { JobsPage } from "./JobsPage";

vi.hoisted(() => vi.resetModules());
vi.mock("../../api/trainingContext", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../api/trainingContext")>(),
  TRAINING_ENABLED: true
}));

const bridge = "/ai-training-api/api/training/workspaces/laboratory/bridge";

it("reuses unchanged jobs and merges changed or removed jobs by index revision", async () => {
  const first = { job_id: "first", job_info: { job_id: "first" }, status: "running" };
  const same = { job_id: "same", job_info: { job_id: "same" }, status: "finished" };
  const old = { job_id: "old", job_info: { job_id: "old" }, status: "finished" };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ items: [first, same, old], revision: "a", supports_batches: true }))
    .mockResolvedValueOnce(Response.json({ items: [], revision: "a", base_revision: "a", supports_batches: true }))
    .mockResolvedValueOnce(Response.json({
      items: [{ ...first, status: "finished" }],
      revision: "b",
      base_revision: "a",
      removed_job_ids: ["old"],
      supports_batches: true
    }));
  vi.stubGlobal("fetch", fetch);
  try {
    const initial = await listJobsIndex();
    expect(await listJobsIndex(undefined, initial)).toBe(initial);
    const updated = await listJobsIndex(undefined, initial);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      bridge + "/jobs?view=index", bridge + "/jobs?view=index&since=a", bridge + "/jobs?view=index&since=a"
    ]);
    expect(updated.items).toEqual([{ ...first, status: "finished" }, same]);
    expect(updated.items[1]).toBe(initial.items[2]);
  } finally {
    vi.unstubAllGlobals();
  }
});

function renderJobs(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const scopedClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <QueryClientProvider client={client}>
        <AuthProvider initialSession={Promise.resolve(null)}>
          <TrainingWorkspaceProvider>
            <ShellHostObserver />
            <QueryClientProvider client={scopedClient}>
              <UIProvider><JobsPage /></UIProvider>
            </QueryClientProvider>
          </TrainingWorkspaceProvider>
        </AuthProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  return () => {
    view.unmount();
    client.clear();
    scopedClient.clear();
    vi.unstubAllGlobals();
  };
}

function ShellHostObserver() {
  const { data } = useTrainingHosts();
  return <output aria-label="Shell hosts">{data?.available_hosts.join(", ")}</output>;
}

it("loads jobs and hosts separately, polls visible active jobs, and only opens logs on request", async () => {
  let releaseJobs!: () => void;
  const holdJobs = new Promise<void>((resolve) => { releaseJobs = resolve; });
  let releaseHosts!: () => void;
  const holdHosts = new Promise<void>((resolve) => { releaseHosts = resolve; });
  const jobs = [
    { job_id: "done", status: "finished", job_info: { job_name: "Example finished" } },
    { job_id: "running", status: "running", job_info: { job_name: "Example running" } },
    { job_id: "queued", status: "queued", job_info: { job_name: "Example queued" } },
    { job_id: "filtered", status: "running", job_info: { job_name: "Other experiment" } }
  ];
  let logsSignal: AbortSignal | undefined;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === bridge + "/jobs?view=index") {
      await holdJobs;
      return Response.json({ items: jobs, supports_batches: true });
    }
    if (url === bridge + "/jobs?job_ids=done%2Cqueued%2Crunning") {
      return Response.json(jobs.filter((job) => job.job_id !== "filtered"));
    }
    if (url === bridge + "/hosts") {
      await holdHosts;
      return Response.json({
        available_hosts: ["server"],
        hosts: { server: { online: true, last_seen: Date.now() / 1000, info: {} } }
      });
    }
    if (url === bridge + "/queue") return Response.json([]);
    if (url === bridge + "/progress/running") return Response.json({ progress_pct: 25 });
    if (url.startsWith(bridge + "/logs-chunk/running?")) {
      logsSignal = init?.signal ?? undefined;
      return new Promise<Response>((_, reject) => {
        logsSignal?.addEventListener("abort", () => reject(logsSignal?.reason), { once: true });
      });
    }
    throw new Error(`Unexpected request for ${url}`);
  });
  vi.stubGlobal("fetch", fetch);
  const cleanup = renderJobs("/app/ai/jobs?q=Example");
  try {
    await waitFor(() => expect(fetch.mock.calls.map(([url]) => url.replace(bridge, "")).sort()).toEqual(
      ["/hosts", "/jobs?view=index"]
    ));
    expect(screen.getByText("Loading queue…")).toBeInTheDocument();
    releaseJobs();
    const finished = await screen.findByRole("row", { name: /Example finished/ });
    expect(within(finished).getByText("100%")).toBeInTheDocument();
    const running = screen.getByRole("row", { name: /Example running/ });
    expect(await within(running).findByText("25%")).toBeInTheDocument();
    expect(screen.getByText("Loading hosts…")).toBeInTheDocument();
    expect(fetch.mock.calls.map(([url]) => url.replace(bridge, "")).sort()).toEqual(
      ["/hosts", "/jobs?job_ids=done%2Cqueued%2Crunning", "/jobs?view=index", "/progress/running", "/queue"]
    );
    releaseHosts();
    expect(await screen.findByTitle("Open details for server")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Shell hosts" })).toHaveTextContent("server");
    fireEvent.click(screen.getByRole("button", { name: "Open logs for running" }));
    await waitFor(() => expect(logsSignal?.aborted).toBe(false));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(logsSignal?.aborted).toBe(true);
    expect(fetch.mock.calls.some(([url]) => url.includes("/file-logs/"))).toBe(false);
  } finally {
    releaseJobs();
    releaseHosts();
    cleanup();
  }
});

it("requests details for the active collection and loads All jobs in successive batches", async () => {
  const jobs = Array.from({ length: 85 }, (_, i) => ({
    job_id: `job-${i}`,
    status: "finished",
    submitted_at: 85 - i,
    job_info: { job_name: `Example ${i}`, submitted_by: "Alice" },
    organization: { folder_id: i < 45 ? "campaign" : null, archived: false }
  }));
  const batches: string[][] = [];
  let releaseFirstBatch!: () => void;
  const holdFirstBatch = new Promise<void>((resolve) => { releaseFirstBatch = resolve; });
  vi.stubGlobal("fetch", async (url: string) => {
    const { pathname, searchParams } = new URL(url, "http://localhost");
    if (pathname === bridge + "/jobs" && searchParams.get("view") === "index") {
      return Response.json({ items: jobs, supports_batches: true });
    }
    if (pathname === bridge + "/jobs") {
      const ids = searchParams.get("job_ids")!.split(",");
      batches.push(ids);
      if (ids.includes("job-0")) await holdFirstBatch;
      return Response.json(jobs.filter((job) => ids.includes(job.job_id)));
    }
    if (pathname === bridge + "/hosts") return Response.json({ available_hosts: [], hosts: {} });
    if (pathname === bridge + "/queue") return Response.json([]);
    throw new Error(`Unexpected request for ${url}`);
  });
  const cleanup = renderJobs("/app/ai/jobs");
  try {
    await waitFor(() => expect(batches).toEqual([jobs.slice(45).map((job) => job.job_id)]));
    expect(screen.queryByText("Example 0")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "All jobs" }));
    expect(await screen.findByText("40 of 85 jobs")).toBeInTheDocument();
    await waitFor(() => expect(batches).toHaveLength(2));
    expect(batches[1]).toEqual(jobs.slice(0, 40).map((job) => job.job_id));
    expect(screen.queryByText("Example 42")).not.toBeInTheDocument();
    releaseFirstBatch();
    await waitFor(() => expect(batches.map((batch) => batch.length)).toEqual([40, 40, 40, 5]), { timeout: 3000 });
    expect(await screen.findByText("85 jobs")).toBeInTheDocument();
    expect(screen.getByText("Example 84")).toBeInTheDocument();
  } finally {
    releaseFirstBatch();
    cleanup();
  }
});
