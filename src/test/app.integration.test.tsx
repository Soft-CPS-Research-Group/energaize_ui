import { seedMockSession } from "./handlers";
import { useCommunityBackendFixture } from './communityBackendFixture';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import App from "../App";
import { JOB_ORCHESTRATOR_API_URL } from "../api/client";
import { AuthProvider } from "../contexts/AuthContext";
import { UIProvider } from "../contexts/UIContext";
import { setMockJobStatus } from "./handlers";
import { server } from "./server";

function HistoryBack() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return <><button onClick={() => navigate(-1)}>Browser back</button>
    <output aria-label="Current route">{pathname}{search}</output></>;
}

function renderApp(initialRoute: string, withHistoryBack = false) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false
      }
    }
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <UIProvider>
          <MemoryRouter initialEntries={[initialRoute]}>
            <App />
            {withHistoryBack && <HistoryBack />}
          </MemoryRouter>
        </UIProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function readBlobAsText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error || new Error("Could not read blob."));
    reader.readAsText(blob);
  });
}

function createDragDataTransfer(): DataTransfer {
  const values = new Map<string, string>();
  return {
    effectAllowed: "none",
    dropEffect: "none",
    getData: (type: string) => values.get(type) || "",
    setData: (type: string, value: string) => {
      values.set(type, value);
    }
  } as DataTransfer;
}

describe("App integration", { timeout: 15000 }, () => {
  beforeAll(() => configure({ asyncUtilTimeout: 5000 }));

  function seedAiSession(): void {
    seedMockSession({
        email: "tiago.fonseca@energaize.io",
        name: "Tiago Fonseca",
        role: "training_manager",
        remember: true
      });
    localStorage.setItem("energaize_active_community", JSON.stringify("solar-community"));
  }

  function seedCommunitySession(role: "rec_manager" | "prosumer"): void {
    seedMockSession({
        email: role === "prosumer" ? "prosumer@energaize.io" : "rec@energaize.io",
        name: role === "prosumer" ? "Prosumer" : "REC Manager",
        role,
        remember: true
      });
    localStorage.setItem("energaize_active_community", JSON.stringify("solar-community"));
  }

  it("shares the account photo and closes menus with Escape, outside click and navigation", async () => {
    seedAiSession();
    const user = userEvent.setup();
    renderApp("/app/account");
    const trigger = await screen.findByRole("button", { name: "Open user menu" });
    await user.click(trigger);
    expect(screen.getByRole("dialog", { name: "User menu" })).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: "Tiago Fonseca" })).toHaveLength(2);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "User menu" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.click(await screen.findByRole("heading", { name: "My account" }));
    expect(screen.queryByRole("dialog", { name: "User menu" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Notifications" }));
    await user.click(screen.getByRole("link", { name: "View all notifications" }));
    expect(await screen.findByRole("heading", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("cycles dataset sorting through ascending, descending and original order", async () => {
    seedAiSession();
    const user = userEvent.setup();
    let requestStarted!: () => void;
    const started = new Promise<void>(resolve => { requestStarted = resolve; });
    let respond!: () => void;
    const pending = new Promise<void>(resolve => { respond = resolve; });
    server.use(http.get(`${JOB_ORCHESTRATOR_API_URL}/datasets`, async () => {
      requestStarted();
      await pending;
      return HttpResponse.json([
        { name: "site10", format: "csv" },
        { name: "site2", type: "parquet" },
        { name: "Alpha", formats: ["csv", "parquet"] },
        { name: "zeta" }
      ]);
    }));
    renderApp("/app/ai/datasets");
    await started;
    await waitFor(() => expect(screen.getByRole("heading", { name: "Datasets" })).toBeVisible());
    expect(await screen.findByText("Loading datasets…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "No datasets" })).not.toBeInTheDocument();
    respond();
    await screen.findByText("site10");
    const names = () => within(screen.getByRole("table")).getAllByRole("row").slice(1)
      .map(row => within(row).getAllByRole("cell")[0].textContent);
    const originalOrder = ["site10", "site2", "Alpha", "zeta"];
    expect(names()).toEqual(originalOrder);
    await user.click(screen.getByRole("button", { name: "Sort by name ascending" }));
    expect(names()).toEqual(["Alpha", "site2", "site10", "zeta"]);
    await user.click(screen.getByRole("button", { name: "Sort by name descending" }));
    expect(names()).toEqual(["zeta", "site10", "site2", "Alpha"]);
    expect(screen.getByRole("columnheader", { name: /Name/ })).toHaveAttribute("aria-sort", "descending");
    await user.click(screen.getByRole("button", { name: "Clear name sorting" }));
    expect(names()).toEqual(originalOrder);
    expect(screen.getByRole("columnheader", { name: /Name/ })).toHaveAttribute("aria-sort", "none");
    await user.click(screen.getByRole("button", { name: "Sort by type ascending" }));
    expect(names()).toEqual(["site10", "Alpha", "site2", "zeta"]);
    await user.click(screen.getByRole("button", { name: "Sort by type descending" }));
    expect(names()).toEqual(["zeta", "site2", "Alpha", "site10"]);
    expect(screen.getByRole("columnheader", { name: /Type/ })).toHaveAttribute("aria-sort", "descending");
    await user.click(screen.getByRole("button", { name: "Clear type sorting" }));
    expect(names()).toEqual(originalOrder);
    expect(screen.getByRole("columnheader", { name: /Type/ })).toHaveAttribute("aria-sort", "none");
    await user.click(screen.getByRole("button", { name: "Sort by type ascending" }));
    await user.click(screen.getByRole("button", { name: "Sort by name ascending" }));
    expect(names()).toEqual(["Alpha", "site2", "site10", "zeta"]);
  });

  it("shows a loading state and paginates experiment configs without dropping any rows", async () => {
    seedAiSession();
    const user = userEvent.setup();
    const files = Array.from({ length: 52 }, (_, index) => `experiment-${String(index + 1).padStart(2, "0")}.yaml`);
    let respond!: () => void;
    const pending = new Promise<void>(resolve => { respond = resolve; });
    server.use(http.get(`${JOB_ORCHESTRATOR_API_URL}/experiment-configs`, async () => {
      await pending;
      return HttpResponse.json(files);
    }));
    renderApp("/app/ai/configs");
    expect(await screen.findByText("Loading experiment configs…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "No configs" })).not.toBeInTheDocument();
    respond();
    expect(await screen.findByText("1–25 of 52 configs")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(26);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("26–50 of 52 configs")).toBeInTheDocument();
    expect(screen.queryByText("experiment-01.yaml")).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Config page" }), "3");
    expect(screen.getByText("51–52 of 52 configs")).toBeInTheDocument();
    expect(screen.getByText("experiment-52.yaml")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });

  it("logs in and lands in AI jobs page", async () => {
    const user = userEvent.setup();
    server.use(http.get("*/community-api/api/identity/test-accounts", () => HttpResponse.json({ accounts: [] })));
    renderApp("/login");

    const testAccounts = await screen.findByRole("button", { name: "View test accounts" });
    testAccounts.focus();
    await user.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", { name: "Available test accounts" });
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(testAccounts).toHaveFocus();

    await user.click(screen.getByRole("button", { name: /log in/i }));

    expect(await screen.findByRole("heading", { name: "Jobs" }, { timeout: 7000 })).toBeInTheDocument();
  }, 10000);

  it("keeps the consumer workspace mounted while the readings load", async () => {
    useCommunityBackendFixture();
    let profileRequests=0;
    let releaseProfiles!: () => void;
    const profilesBlocked=new Promise<void>(resolve=>{releaseProfiles=resolve;});
    server.use(http.get('*/telemetry-api/api/telemetry-profiles/',async()=>{
      profileRequests++;
      await profilesBlocked;
      return HttpResponse.json([]);
    }));
    renderApp('/login');
    fireEvent.change(await screen.findByRole('textbox',{name:'Email'}),{target:{value:'prosumer@energaize.io'}});
    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'pros123'}});
    fireEvent.click(screen.getByRole('button',{name:'Log in'}));
    await waitFor(()=>expect(profileRequests).toBe(1));
    const workspace=document.querySelector('[data-community-workspace]');
    expect(workspace?.shadowRoot?.querySelector('[data-console-loader]')).toBeTruthy();
    await act(async()=>releaseProfiles());
    await waitFor(()=>expect(workspace?.shadowRoot?.querySelector('[data-console-loader]')).toBeNull());
    expect(document.querySelector('[data-community-workspace]')).toBe(workspace);
    expect(workspace?.shadowRoot?.textContent).toContain('My connected home');
    expect(profileRequests).toBe(1);
  },10000);

  it("runs a simulation from jobs page", async () => {
    seedAiSession();

    const user = userEvent.setup();
    renderApp("/app/ai/jobs");

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /run job/i }));
    await user.clear(screen.getByLabelText(/config file/i));
    await user.type(screen.getByLabelText(/config file/i), "demo.yaml");
    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^next$/i }));
    await user.click(screen.getByRole("button", { name: /^run simulation$/i }));

    await waitFor(() => {
      expect(screen.getByText("job-4")).toBeInTheDocument();
    });
  });

  it("enables detail only for completed jobs and opens quick logs modal", async () => {
    seedAiSession();
    const user = userEvent.setup();

    const api = JOB_ORCHESTRATOR_API_URL.replace(/\/$/, "");
    server.use(
      http.get(`${api}/logs-chunk/:jobId`, ({ request, params }) => {
        const url = new URL(request.url);
        const hasOffset = url.searchParams.has("offset");
        const text = hasOffset ? "" : "fallback logs content";
        const offsetRaw = url.searchParams.get("offset");
        const baseOffset = offsetRaw ? Number(offsetRaw) || 0 : 0;
        return HttpResponse.json({
          job_id: params.jobId,
          text,
          next_offset: baseOffset + text.length,
          truncated: false,
          available: true,
          message: null
        });
      })
    );

    renderApp("/app/ai/jobs");

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();

    const completedEye = screen.getByRole("button", {
      name: /see more about job-completed-001/i
    });
    const runningEye = screen.getByRole("button", {
      name: /see more about job-running-001/i
    });

    expect(completedEye).toBeEnabled();
    expect(runningEye).toBeDisabled();

    await user.click(
      screen.getByRole("button", {
        name: /open logs for job-completed-001/i
      })
    );

    expect(await screen.findByRole("heading", { name: /logs: job-completed-001/i })).toBeInTheDocument();
    expect(await screen.findByText(/fallback logs content/i)).toBeInTheDocument();
  });

  it("downloads the complete job log file instead of the visible preview buffer", async () => {
    seedAiSession();
    const user = userEvent.setup();
    const api = JOB_ORCHESTRATOR_API_URL.replace(/\/$/, "");
    const createdUrls: Blob[] = [];

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        createdUrls.push(blob);
        return "blob:job-logs";
      })
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn()
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    server.use(
      http.get(`${api}/logs-chunk/:jobId`, ({ params }) =>
        HttpResponse.json({
          job_id: params.jobId,
          text: "visible preview only",
          next_offset: "visible preview only".length,
          truncated: true,
          available: true,
          message: null
        })
      ),
      http.get(`${api}/file-logs/:jobId`, () => HttpResponse.text("complete file logs\nline 2\n"))
    );

    try {
      renderApp("/app/ai/jobs");

      await user.click(
        await screen.findByRole("button", {
          name: /open logs for job-completed-001/i
        })
      );

      expect(await screen.findByText(/visible preview only/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /^download$/i }));

      await waitFor(() => expect(clickSpy).toHaveBeenCalled());
      expect(createdUrls).toHaveLength(1);
      await expect(readBlobAsText(createdUrls[0])).resolves.toBe("complete file logs\nline 2\n");
    } finally {
      clickSpy.mockRestore();
      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        value: originalCreateObjectURL
      });
      Object.defineProperty(URL, "revokeObjectURL", {
        configurable: true,
        value: originalRevokeObjectURL
      });
    }
  });

  it("organizes personal jobs in folders and archive without moving results", async () => {
    seedAiSession();
    setMockJobStatus("job-completed-001", "finished");
    setMockJobStatus("job-completed-002", "finished");
    const user = userEvent.setup();
    renderApp("/app/ai/jobs");

    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create folder" }));
    await screen.findByRole("heading", { name: "Create folder" });
    await user.type(screen.getByLabelText("Name"), "Research");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: /Research/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /General/ }));
    const firstGeneralRow = (await screen.findByText("job-completed-001")).closest("tr");
    const secondGeneralRow = screen.getByText("job-completed-002").closest("tr");
    expect(firstGeneralRow).not.toBeNull();
    expect(secondGeneralRow).not.toBeNull();
    expect(firstGeneralRow).toHaveAttribute("draggable", "true");

    fireEvent.click(firstGeneralRow!);
    fireEvent.click(secondGeneralRow!, { ctrlKey: true });
    expect(screen.getByText("2 selected")).toBeInTheDocument();

    const moveTransfer = createDragDataTransfer();
    fireEvent.dragStart(firstGeneralRow!, { dataTransfer: moveTransfer });
    const researchTab = screen.getByRole("button", { name: /Research/ });
    fireEvent.dragOver(researchTab, { dataTransfer: moveTransfer });
    fireEvent.drop(researchTab, { dataTransfer: moveTransfer });
    fireEvent.dragEnd(firstGeneralRow!, { dataTransfer: moveTransfer });
    await waitFor(() => expect(screen.queryByText("2 selected")).not.toBeInTheDocument());
    await waitFor(() => {
      expect(screen.queryByText("job-completed-001")).not.toBeInTheDocument();
      expect(screen.queryByText("job-completed-002")).not.toBeInTheDocument();
    });

    await user.click(await screen.findByRole("button", { name: /Research/ }));
    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();
    expect(screen.getByText("job-completed-002")).toBeInTheDocument();

    const firstFolderRow = screen.getByText("job-completed-001").closest("tr");
    const secondFolderRow = screen.getByText("job-completed-002").closest("tr");
    fireEvent.click(firstFolderRow!);
    fireEvent.click(secondFolderRow!, { ctrlKey: true });
    const archiveTransfer = createDragDataTransfer();
    fireEvent.dragStart(firstFolderRow!, { dataTransfer: archiveTransfer });
    const archiveTab = screen.getByRole("button", { name: /Archive/ });
    fireEvent.dragOver(archiveTab, { dataTransfer: archiveTransfer });
    fireEvent.drop(archiveTab, { dataTransfer: archiveTransfer });
    fireEvent.dragEnd(firstFolderRow!, { dataTransfer: archiveTransfer });
    await waitFor(() => expect(screen.queryByText("2 selected")).not.toBeInTheDocument());

    await user.click(await screen.findByRole("button", { name: /Archive/ }));
    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();
    expect(screen.getByText("job-completed-002")).toBeInTheDocument();

    const firstArchiveRow = screen.getByText("job-completed-001").closest("tr");
    const secondArchiveRow = screen.getByText("job-completed-002").closest("tr");
    fireEvent.click(firstArchiveRow!);
    fireEvent.click(secondArchiveRow!, { ctrlKey: true });
    const restoreTransfer = createDragDataTransfer();
    fireEvent.dragStart(firstArchiveRow!, { dataTransfer: restoreTransfer });
    const restoreTarget = screen.getByRole("button", { name: /Research/ });
    fireEvent.dragOver(restoreTarget, { dataTransfer: restoreTransfer });
    fireEvent.drop(restoreTarget, { dataTransfer: restoreTransfer });
    fireEvent.dragEnd(firstArchiveRow!, { dataTransfer: restoreTransfer });
    await waitFor(() => expect(screen.queryByText("2 selected")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /Research/ }));
    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();
    expect(screen.getByText("job-completed-002")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Move .* to folder/ })).not.toBeInTheDocument();
  });

  it("switches General, Archive, and folders with the selected submitter", async () => {
    seedAiSession();
    const user = userEvent.setup();
    const api = JOB_ORCHESTRATOR_API_URL.replace(/\/$/, "");
    const organization = (folderId: string | null, archived = false) => ({
      folder_id: folderId,
      archived,
      archived_at: archived ? 1770000000 : null,
      archived_by: archived ? "owner" : null
    });
    const job = (jobId: string, submittedBy: string, folderId: string | null, archived = false) => ({
      job_id: jobId,
      status: "finished",
      job_info: {
        experiment_name: `Experiment ${jobId}`,
        target_host: "worker-a",
        submitted_by: submittedBy
      },
      organization: organization(folderId, archived)
    });
    const folders = [
      { folder_id: "tiago-folder", name: "Tiago Research", owner: "Tiago Fonseca", created_at: 1, updated_at: 1 },
      { folder_id: "gustavo-folder", name: "Gustavo Research", owner: "Gustavo", created_at: 1, updated_at: 1 }
    ];

    server.use(
      http.get(`${api}/jobs`, () =>
        HttpResponse.json([
          job("tiago-general", "Tiago Fonseca", null),
          job("tiago-foldered", "Tiago Fonseca", "tiago-folder"),
          job("tiago-archived", "Tiago Fonseca", null, true),
          job("gustavo-general", "Gustavo", null),
          job("gustavo-foldered", "Gustavo", "gustavo-folder"),
          job("gustavo-archived", "Gustavo", null, true)
        ])
      ),
      http.get(`${api}/job-folders`, ({ request }) => {
        const owner = new URL(request.url).searchParams.get("owner") || "";
        return HttpResponse.json(folders.filter((folder) => folder.owner === owner));
      })
    );

    renderApp("/app/ai/jobs");

    expect(await screen.findByRole("button", { name: /Tiago Research/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Gustavo Research/ })).not.toBeInTheDocument();
    const collectionCount = (name: RegExp) =>
      Number(screen.getByRole("button", { name }).querySelector("small")?.textContent || "0");
    const tiagoGeneralCount = collectionCount(/General/);
    expect(tiagoGeneralCount).toBeGreaterThanOrEqual(1);
    expect(collectionCount(/Archive/)).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "Create folder" })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Submitted by"), "all");
    await waitFor(() => expect(screen.queryByRole("button", { name: /Tiago Research/ })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /Gustavo Research/ })).not.toBeInTheDocument();
    expect(collectionCount(/General/)).toBeGreaterThan(tiagoGeneralCount);
    expect(collectionCount(/Archive/)).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("button", { name: "Create folder" })).not.toBeInTheDocument();
    expect(await screen.findByText("tiago-foldered")).toBeInTheDocument();
    expect(screen.getByText("gustavo-foldered")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Submitted by"), "Gustavo");
    expect(await screen.findByRole("button", { name: /Gustavo Research/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tiago Research/ })).not.toBeInTheDocument();
    expect(collectionCount(/General/)).toBe(1);
    expect(collectionCount(/Archive/)).toBe(1);
    expect(screen.queryByRole("button", { name: "Create folder" })).not.toBeInTheDocument();
    expect(await screen.findByText("gustavo-general")).toBeInTheDocument();
    expect(screen.queryByText("tiago-general")).not.toBeInTheDocument();
  });

  it("closes the Union authentication popup when the requested attempt fails", async () => {
    seedAiSession();
    const user = userEvent.setup();
    const api = JOB_ORCHESTRATOR_API_URL.replace(/\/$/, "");
    let unionAuth: Record<string, unknown> = {
      status: "authentication_required",
      updated_at: 1,
      error: "Previous authentication error"
    };
    const popupDocument = document.implementation.createHTMLDocument();
    const closePopup = vi.fn();
    const popup = {
      close: closePopup,
      document: popupDocument,
      location: { href: "about:blank" },
      opener: window
    } as unknown as Window;
    const openWindow = vi.spyOn(window, "open").mockReturnValue(popup);

    server.use(
      http.get(`${api}/hosts`, () =>
        HttpResponse.json({
          available_hosts: ["union-inesctec"],
          hosts: {
            "union-inesctec": {
              online: true,
              last_seen: Date.now() / 1000,
              info: {
                executor: "union",
                max_active_jobs: 10,
                active_job_count: 0,
                union_auth: unionAuth
              },
              running: 0
            }
          }
        })
      ),
      http.post(`${api}/ops/workers/:workerId/authenticate`, () => {
        unionAuth = {
          status: "authentication_required",
          request_id: "auth-request-1",
          updated_at: 101,
          error: "Fresh authentication error"
        };
        return HttpResponse.json({
          worker_id: "union-inesctec",
          action: "union_authenticate",
          request_id: "auth-request-1",
          requested_at: 100
        });
      })
    );

    renderApp("/app/ai/jobs");
    await user.click(await screen.findByTitle("Open details for Union INESC TEC"));
    await user.click(await screen.findByRole("button", { name: "Authenticate with Union" }));

    await waitFor(() => expect(closePopup).toHaveBeenCalled());
    expect(await screen.findByText("Fresh authentication error")).toBeInTheDocument();
    openWindow.mockRestore();
  });

  it("selects two completed jobs and opens KPI compare page", async () => {
    seedAiSession();
    const user = userEvent.setup();
    renderApp("/app/ai/jobs");

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", {
        name: /select job-completed-001 for comparison/i
      })
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /compare kpis/i }));

    await user.click(
      screen.getByRole("checkbox", {
        name: /select job-completed-001 for comparison/i
      })
    );
    await user.click(
      screen.getByRole("checkbox", {
        name: /select job-completed-002 for comparison/i
      })
    );

    await user.click(screen.getByRole("button", { name: /open kpi compare/i }));

    expect(await screen.findByRole("heading", { name: /compare jobs/i })).toBeInTheDocument();
    // Two jobs use the reference/candidate scorecard; the full table is optional.
    expect(await screen.findByText("job-completed-001", { selector: "code" })).toBeInTheDocument();
    expect(await screen.findByText("job-completed-002", { selector: "code" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Decision scorecard" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /All KPI drill-down/i }));
    expect(await screen.findByRole("button", { name: /All KPI drill-down/i })).toHaveAttribute("aria-expanded", "true");
  });

  it("returns from job detail and restores jobs filters from querystring", async () => {
    seedAiSession();
    const user = userEvent.setup();
    renderApp("/app/ai/jobs?q=alpha&status=completed");

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: /see more about job-completed-001/i
      })
    );

    expect(await screen.findByRole("heading", { name: /job-completed-001/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /back to jobs/i }));

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/search jobs/i)).toHaveValue("alpha");
    expect(screen.getByDisplayValue("completed")).toBeInTheDocument();
  });

  it("shows a completed job without waiting for optional results or scanning its files", async () => {
    seedAiSession();
    let releaseResult!: () => void;
    const pending = new Promise<void>(resolve => { releaseResult = resolve; });
    let resultRequests = 0;
    let indexRequests = 0;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/job-completed-001`, async () => {
        resultRequests++;
        await pending;
        return HttpResponse.json({ simulation_data_available: false });
      }),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/index`, () => {
        indexRequests++;
        return HttpResponse.json({ files: [] });
      })
    );
    try {
      renderApp("/app/ai/jobs/job-completed-001");
      expect(await screen.findByRole("button", { name: "Open Logs" })).toBeInTheDocument();
      await waitFor(() => expect(resultRequests).toBe(1));
      expect(indexRequests).toBe(0);
      await userEvent.setup().click(screen.getByRole("button", { name: "Timeseries" }));
      expect(await screen.findByText("Loading simulation index...")).toBeInTheDocument();
      expect(screen.queryByText("No simulation data files")).not.toBeInTheDocument();
    } finally {
      await act(async () => { releaseResult(); await pending; });
    }
  });

  it("shows known missing simulation files without requesting an index, and keeps inline KPIs", async () => {
    seedAiSession();
    const user = userEvent.setup();
    let indexRequests = 0;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/job-completed-001`, () =>
        HttpResponse.json({ simulation_data_available: false, kpis: { total_cost_eur: 120.5 } })),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/index`, () => {
        indexRequests++;
        return HttpResponse.json({ files: [] });
      })
    );
    renderApp("/app/ai/jobs/job-completed-001?tab=timeseries");
    expect(await screen.findByText("No simulation data files")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "KPIs" }));
    await user.click(await screen.findByRole("button", { name: /All KPI drill-down/i }));
    expect(await screen.findByText("120.5", { exact: false })).toBeInTheDocument();
    expect(indexRequests).toBe(0);
  });

  it("shows missing KPIs directly without an empty scorecard or index scan", async () => {
    seedAiSession();
    let indexRequests = 0;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/job-completed-001`, () =>
        HttpResponse.json({ simulation_data_available: false })),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/index`, () => {
        indexRequests++;
        return HttpResponse.json({ files: [] });
      })
    );
    renderApp("/app/ai/jobs/job-completed-001?tab=kpis");
    expect(await screen.findByText("No KPIs available")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Decision scorecard" })).not.toBeInTheDocument();
    expect(indexRequests).toBe(0);
  });

  it("still loads a deployment bundle when no simulation CSVs exist", async () => {
    seedAiSession();
    let manifestRequests = 0;
    let indexRequests = 0;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/job-completed-001`, () =>
        HttpResponse.json({ simulation_data_available: false })),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/index`, () => {
        indexRequests++;
        return HttpResponse.json({ files: [] });
      }),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/file`, () => {
        manifestRequests++;
        return HttpResponse.text(JSON.stringify({ schema_version: "1.0", models: [] }));
      })
    );
    renderApp("/app/ai/jobs/job-completed-001?tab=deploy");
    expect(await screen.findByRole("heading", { name: "Artifact Manifest" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Model artifacts" })).toBeInTheDocument();
    expect(manifestRequests).toBe(1);
    expect(indexRequests).toBe(0);
  });

  it.each(["/app/ai/deploy", "/app/ai/deploy/old-site/charts"])("redirects retired AI deployment links from %s to Jobs", async path => {
    seedAiSession();
    renderApp(path);
    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    const navigation = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(within(navigation).queryByRole("link", { name: "Deploy" })).not.toBeInTheDocument();
    expect(within(navigation).getByRole("link", { name: "Jobs" })).toHaveAttribute("aria-current", "page");
  });

  it.each([404, 503])("checks older result metadata and distinguishes index response %s from empty results", async status => {
    seedAiSession();
    let indexRequests = 0;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/job-completed-001`, () => HttpResponse.json({})),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/index`, () => {
        indexRequests++;
        return HttpResponse.json({ detail: "Test response" }, { status });
      })
    );
    renderApp("/app/ai/jobs/job-completed-001?tab=timeseries");
    expect(await screen.findByText(status === 404 ? "No simulation data files" : "Could not load simulation files")).toBeInTheDocument();
    expect(indexRequests).toBe(1);
  });

  it.each(["finished", "failed", "canceled"])("updates an open job detail to %s and refreshes its result", async terminal => {
    seedAiSession();
    let status = "running";
    const resultStates: string[] = [];
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/status/lifecycle-test`, () => HttpResponse.json({ job_id: "lifecycle-test", status })),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/lifecycle-test`, () => {
        resultStates.push(status);
        return HttpResponse.json({ status });
      })
    );
    renderApp("/app/ai/jobs/lifecycle-test");
    expect((await screen.findAllByText("running")).length).toBeGreaterThan(0);
    status = terminal;
    await waitFor(() => expect(screen.getAllByText(terminal).length).toBeGreaterThan(0), { timeout: 7500 });
    await waitFor(() => expect(resultStates).toContain(terminal));
  }, 12000);

  it("keeps email notification metadata out of the jobs table and shows it in job details", async () => {
    seedAiSession();
    const user = userEvent.setup();
    renderApp("/app/ai/jobs");

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Email" })).not.toBeInTheDocument();
    expect(screen.queryByText("calof@isep.ipp.pt")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: /see more about job-completed-001/i
      })
    );

    expect(await screen.findByRole("heading", { name: /email notifications/i })).toBeInTheDocument();
    expect((await screen.findAllByText("calof@isep.ipp.pt")).length).toBeGreaterThan(0);
    expect(screen.getByText("[EnergAIze] Job completed: Baseline Alpha")).toBeInTheDocument();
  });

  it("returns from KPI compare and restores jobs filters from querystring", async () => {
    seedAiSession();
    const user = userEvent.setup();
    renderApp("/app/ai/jobs?q=job-completed&status=completed");

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    expect(await screen.findByText("job-completed-001")).toBeInTheDocument();
    expect(await screen.findByText("job-completed-002")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /compare kpis/i }));

    await user.click(
      screen.getByRole("checkbox", {
        name: /select job-completed-001 for comparison/i
      })
    );
    await user.click(
      screen.getByRole("checkbox", {
        name: /select job-completed-002 for comparison/i
      })
    );
    await user.click(screen.getByRole("button", { name: /open kpi compare/i }));

    expect(await screen.findByRole("heading", { name: /compare jobs/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /back to jobs/i }));

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/search jobs/i)).toHaveValue("job-completed");
    expect(screen.getByDisplayValue("completed")).toBeInTheDocument();
  });

  async function communityScreen() {
    await waitFor(()=>expect(document.querySelector('[data-community-workspace]')?.shadowRoot).toBeTruthy());
    return within(document.querySelector('[data-community-workspace]')!.shadowRoot! as unknown as HTMLElement);
  }

  it("opens DEMFLEX and lets the manager enter Inventory while site and permission requests are pending", async () => {
    const { recs } = useCommunityBackendFixture();
    // The energy chart uses DEMFLEX's registered ID to select the community archive.
    const demflex = { ...recs[0], id: "51ddd34d-99d0-5bf4-b4df-0e851292c167", name: "DEMFLEX Operacional" };
    recs.push(demflex);
    seedCommunitySession("rec_manager");
    sessionStorage.setItem("console-community", demflex.id);
    let releaseDirectory!: () => void;
    const directoryPending = new Promise<void>(resolve => { releaseDirectory = resolve; });
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    server.use(
      http.get("*/community-api/api/recs/", async () => {
        await directoryPending;
        return HttpResponse.json(recs);
      }),
      http.get("*/community-api/api/sites/", async () => {
        await pending;
        return HttpResponse.json([{ id: "owned-site", name: "RH01", site_type: "residential", assigned_rec_id: demflex.id, external_references: [] }]);
      }),
      http.get("*/community-api/api/identity/permissions", async () => {
        await pending;
        return HttpResponse.json({ read_site: ["owned-site"] });
      }),
      http.get("*/telemetry-api/api/measurements/communities/:id/energy/:metric/series", async () => {
        await pending;
        return HttpResponse.json({ points: [], sources: [] });
      }),
      http.get("*/community-api/api/recs/:id/kpi-scorecard", () => HttpResponse.json({}, { status: 404 }))
    );
    const requests: string[] = [];
    const record = ({ request }: { request: Request }) => requests.push(new URL(request.url).pathname);
    server.events.on("request:start", record);
    try {
      renderApp("/app/community/dashboard");
      await communityScreen();
      const workspace = document.querySelector("[data-community-workspace]")!.shadowRoot!;
      const view = within(workspace.getElementById("app")!);
      expect(await view.findByRole("heading", { name: "Overview" })).toBeVisible();
      expect(view.getByRole("heading", { name: "Scorecard" })).toBeVisible();
      expect(view.getByRole("heading", { name: "Community energy" })).toBeVisible();
      expect(view.getByRole("complementary", { name: "Site navigator" })).toBeVisible();
      const visual = workspace.querySelector('.rec-chart-pending .entry-vehicle');
      expect(visual).toBeVisible();
      expect(workspace.querySelector('.rec-banner-image')).toBeNull();
      await act(async () => releaseDirectory());
      expect(await view.findByRole("heading", { name: "DEMFLEX" })).toBeVisible();
      expect(workspace.querySelector('.rec-banner-image')).toBeNull();
      const nav = within(view.getByRole("navigation", { name: "Primary navigation" }));
      expect(nav.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
      expect(view.queryByText("RH01")).not.toBeInTheDocument();
      expect(view.queryByText(/Simulated data|No sites registered|Living Lab|São Mamede/i)).not.toBeInTheDocument();
      const edit = view.queryByRole("button", { name: "Edit community" });
      if (edit) expect(edit).toBeDisabled();
      for (const path of [
        "/community-api/api/users/", "/access-api/api/roles/", "/access-api/api/grants/",
        "/telemetry-api/api/telemetry-profiles/", "/flexibility-api/api/flexibility-events/", "/flexibility-api/api/calendars/"
      ]) expect(requests).not.toContain(path);

      await userEvent.click(nav.getByRole("button", { name: "Inventory" }));
      await act(async () => release());
      expect(await view.findByRole("heading", { name: "Inventory" })).toBeVisible();
      expect(await view.findByRole("button", { name: "RH01" })).toBeVisible();
    } finally {
      releaseDirectory();
      release();
      server.events.removeListener("request:start", record);
    }
  });

  it("plots DEMFLEX energy before the site catalogue and adds site coverage without loading the curves again", async () => {
    const { recs } = useCommunityBackendFixture();
    const id = "51ddd34d-99d0-5bf4-b4df-0e851292c167";
    recs.push({ ...recs[0], id, name: "DEMFLEX Operacional" });
    seedCommunitySession("rec_manager");
    sessionStorage.setItem("console-community", id);
    let releaseSites!: () => void;
    const catalogue = new Promise<void>(resolve => { releaseSites = resolve; });
    const base = `*/telemetry-api/api/measurements/communities/${id}/energy/`;
    const timestamp = new Date(Math.floor(Date.now() / 900000) * 900000 - 900000).toISOString();
    const solar = vi.fn(() => HttpResponse.json({
      sources: [{ site_id: "owned-site", channel_id: "pv-1", status: "linked" }, { site_id: "other-site", channel_id: "pv-2", status: "linked" }],
      points: [{ id: "solar", timestamp, value: null, observed_subtotal_kwh: 2.5, contributor_ids: ["pv-2"] }]
    }));
    const grid = vi.fn(() => HttpResponse.json({ points: [{
      timestamp, grid_import_kwh: 4, grid_export_kwh: 1, estimated_shared_kwh: 1, reporting_sites: 2, expected_sites: 2, generated: false
    }] }));
    server.use(
      http.get("*/community-api/api/sites/", async () => {
        await catalogue;
        const house = { site_type: "residential", assigned_rec_id: id, external_references: [] };
        return HttpResponse.json([{ ...house, id: "owned-site", name: "RH01" }, { ...house, id: "other-site", name: "RH02" }]);
      }),
      http.get(base + "solar-generation/series", solar),
      http.get(base + "grid-balance/series", grid),
      http.get(base + "equipment-reporting/series", () => HttpResponse.json([])),
      http.get("*/community-api/api/recs/:id/kpi-scorecard", () => HttpResponse.json({}, { status: 404 }))
    );
    try {
      renderApp("/app/community/dashboard");
      await communityScreen();
      const workspace = document.querySelector("[data-community-workspace]")!.shadowRoot!;
      const view = within(workspace.getElementById("app")!);
      const chart = await view.findByRole("region", { name: "Community energy chart" });
      await waitFor(() => {
        expect(solar).toHaveBeenCalledOnce();
        expect(grid).toHaveBeenCalledOnce();
        expect(chart).toHaveAttribute("data-measurements-settled", "true");
      });
      fireEvent.click(within(chart).getByRole("button", { name: "Site coverage" }));
      expect(within(chart).getByText(/coverage is waiting for the site inventory/i)).toBeInTheDocument();
      expect(chart.querySelector(".telemetry-interval-details button")).toBeNull();

      await act(async () => releaseSites());
      const missingSite = await within(chart).findByText("RH01", { selector: "button" });
      expect(workspace.querySelector('[aria-label="Community energy chart"]')).toBe(chart);
      expect(missingSite).toBeEnabled();
      expect(missingSite.closest('[aria-label="Site coverage for selected interval"]')).toHaveTextContent("1 of 2 sites reporting");
      expect(solar).toHaveBeenCalledOnce();
      expect(grid).toHaveBeenCalledOnce();
    } finally {
      releaseSites();
    }
  });

  it("opens RH01 and its equipment with slow site telemetry, and isolates a failed sibling profile", async () => {
    const { recs } = useCommunityBackendFixture();
    const id = "51ddd34d-99d0-5bf4-b4df-0e851292c167";
    recs.push({ ...recs[0], id, name: "DEMFLEX Operacional" });
    seedCommunitySession("rec_manager");
    sessionStorage.setItem("console-community", id);
    const equipment = [
      { id: "meter", name: "Grid meter RH01", type: "grid_meter" },
      { id: "battery", name: "Battery RH01", type: "battery" },
      { id: "solar", name: "PV RH01", type: "pv_system" },
      { id: "charger", name: "Charger RH01", type: "ev_charger" }
    ];
    const catalogues = [
      "/community-api/api/users/", "/access-api/api/roles/", "/access-api/api/grants/",
      "/telemetry-api/api/telemetry-profiles/", "/flexibility-api/api/flexibility-events/", "/flexibility-api/api/calendars/"
    ];
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const requested: string[] = [];
    const globalRead = vi.fn(({ request }: { request: Request }) => HttpResponse.json({ detail: new URL(request.url).pathname + " unavailable" }, { status: 503 }));
    const verify = vi.fn(() => HttpResponse.json({ allowed: false }));
    const update = vi.fn(() => HttpResponse.json({}));
    server.use(
      ...catalogues.map(path => http.get("*" + path, globalRead)),
      http.get("*/community-api/api/sites/", () => HttpResponse.json([
        { id: "owned-site", name: "RH01", site_type: "residential", assigned_rec_id: id },
        { id: "other-site", name: "RH02", site_type: "residential", assigned_rec_id: id }
      ])),
      http.get("*/community-api/api/assets/", () => HttpResponse.json([
        ...equipment.map(a => ({ id: a.id, asset_type: a.type, version: "3".repeat(64), data: { site_id: "owned-site", name: a.name, model_name: "RH01 unit" } })),
        { id: "remote", asset_type: "battery", data: { site_id: "other-site", name: "RH02 unit" } }
      ])),
      http.get("*/community-api/api/identity/permissions", () => HttpResponse.json({ user_id: "manager", role: "rec_manager", read_site: ["owned-site"], manage_asset: ["battery"] })),
      http.get("*/telemetry-api/api/telemetry-profiles/by-asset/:id", async ({ params }) => {
        const asset = String(params.id);
        requested.push(asset);
        await pending;
        if (asset === "meter" && requested.filter(a => a === asset).length === 1)
          return HttpResponse.json({ detail: "Meter readings unavailable" }, { status: 503 });
        if (asset !== "battery") return HttpResponse.json({ detail: "Telemetry profile not found for this asset" }, { status: 404 });
        return HttpResponse.json({ asset_id: asset, profile_id: "profile-battery", capabilities: [
          { name: "charge", capability_id: "charge-1", capability_type: "sensor", description: "Recorded state of charge", tag: "charge", unit: "%", enabled: true }
        ] });
      }),
      http.get("*/community-api/openapi.json", () => HttpResponse.json({ components: { schemas: { BatteryUpdate: { type: "object", properties: { name: { type: "string" } } } } } })),
      http.get("*/access-api/api/access/check", verify),
      http.patch("*/community-api/api/assets/batteries/battery", update),
      http.get("*/community-api/api/recs/:id/kpi-scorecard", () => HttpResponse.json({}, { status: 404 })),
      http.get("*/telemetry-api/api/measurements/communities/:id/energy/equipment-reporting/series", () => HttpResponse.json([]))
    );
    try {
      renderApp("/app/community/inventory", true);
      await communityScreen();
      const shadow = document.querySelector("[data-community-workspace]")!.shadowRoot!;
      const view = within(shadow.getElementById("app")!);
      const site = await view.findByRole("button", { name: "RH01" });
      await waitFor(() => expect(view.getByRole("row", { name: "Open RH01" })).toHaveTextContent("Open site for channel details"));
      expect(requested).toEqual([]);
      await userEvent.click(site);
      expect(await view.findByRole("heading", { name: "RH01" })).toBeVisible();
      for (const asset of equipment) expect(view.getByRole("button", { name: asset.name })).toBeEnabled();
      await waitFor(() => expect([...requested].sort()).toEqual(equipment.map(a => a.id).sort()));
      await userEvent.click(view.getByRole("button", { name: "Battery RH01" }));
      expect(await view.findByRole("heading", { name: "Battery RH01" })).toBeVisible();
      expect(view.getByRole("heading", { name: "Technical details" })).toBeVisible();
      expect(view.getByText("RH01 unit")).toBeVisible();
      expect(view.getByText(/loading equipment telemetry/i)).toBeVisible();
      expect(view.queryByText(/no measurement channels|no source linked/i)).not.toBeInTheDocument();
      expect(screen.getByLabelText("Current route")).toHaveTextContent("equipment=battery");
      await act(async () => release());
      await userEvent.click(await view.findByRole("button", { name: "Channels" }));
      expect(await view.findByText("Recorded state of charge")).toBeVisible();
      await userEvent.click(view.getByRole("button", { name: "Equipment settings" }));
      const drawer = within(shadow.getElementById("overlay")!);
      const form = await drawer.findByRole("dialog", { name: "Battery RH01 · Equipment settings" });
      fireEvent.submit(form.querySelector("form")!);
      expect(await within(form).findByRole("alert")).toHaveTextContent(/permission/i);
      expect(verify).toHaveBeenCalledOnce();
      expect(update).not.toHaveBeenCalled();
      await userEvent.click(within(form).getByRole("button", { name: "Close" }));
      await userEvent.click(view.getByRole("button", { name: "RH01" }));
      expect(await view.findByRole("alert")).toHaveTextContent(/meter readings unavailable/i);
      await userEvent.click(view.getByRole("button", { name: "Settings" }));
      expect(await view.findByRole("heading", { name: "Site configuration" })).toBeVisible();
      expect(view.getByRole("button", { name: "Inventory reviews" })).toBeVisible();
      expect(view.queryByText(/equipment telemetry:/i)).not.toBeInTheDocument();
      await userEvent.click(within(view.getByRole("navigation", { name: "Site sections" })).getByRole("button", { name: "Overview" }));
      await userEvent.click(view.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(view.queryByText(/equipment telemetry:/i)).not.toBeInTheDocument());
      await waitFor(() => expect(view.queryByText(/loading equipment telemetry/i)).not.toBeInTheDocument());
      expect(view.getByRole("button", { name: "Edit site" })).toBeVisible();
      expect([...requested].sort()).toEqual([...equipment.map(a => a.id), "meter"].sort());
      expect(globalRead).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      await userEvent.click(view.getByRole("button", { name: "Flexibility" }));
      await waitFor(() => {
        const paths = globalRead.mock.calls.map(([{ request }]) => new URL(request.url).pathname);
        expect(paths).toContain("/flexibility-api/api/flexibility-events/");
        expect(paths).toContain("/flexibility-api/api/calendars/");
      });
    } finally {
      release();
    }
  });

  it("opens a linked device with only its profile and resolves a legacy manager identity before saving", async () => {
    useCommunityBackendFixture();
    seedCommunitySession("rec_manager");
    const scoped = vi.fn(({ params }: { params: Record<string, unknown> }) =>
      HttpResponse.json({ asset_id: params.id, profile_id: "battery-signals", capabilities: [] }));
    const verify = vi.fn(({ request }: { request: Request }) =>
      HttpResponse.json({ allowed: new URL(request.url).searchParams.get("user_id") === "manager" }));
    const saved = vi.fn();
    server.use(
      http.get("*/community-api/api/assets/", () => HttpResponse.json(["battery", "spare"].map(id =>
        ({ id, version: "a".repeat(64), asset_type: "battery", data: { name: id, site_id: "owned-site" } })))),
      http.get("*/telemetry-api/api/telemetry-profiles/by-asset/:id", scoped),
      http.get("*/community-api/openapi.json", () => HttpResponse.json({ components: { schemas: {
        BatteryUpdate: { type: "object", properties: { name: { type: "string" } } }
      } } })),
      http.get("*/access-api/api/access/check", verify),
      http.patch("*/community-api/api/assets/batteries/battery", async ({ request }) => {
        saved(await request.json());
        return HttpResponse.json({});
      }),
      http.get("*/telemetry-api/api/measurements/communities/:id/energy/equipment-reporting/series", () => HttpResponse.json([]))
    );
    renderApp("/app/community/inventory?site=owned-site&tab=summary&equipment=battery&deviceTab=sensors");
    await communityScreen();
    const shadow = document.querySelector("[data-community-workspace]")!.shadowRoot!;
    const view = within(shadow.getElementById("app")!);
    expect(await view.findByRole("button", { name: "Add channel" })).toBeVisible();
    expect(scoped.mock.calls.map(([{ params }]) => params.id)).toEqual(["battery"]);
    await userEvent.click(view.getByRole("button", { name: "Equipment settings" }));
    const drawer = within(shadow.getElementById("overlay")!);
    const dialog = await drawer.findByRole("dialog", { name: "battery · Equipment settings" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Battery room" } });
    fireEvent.submit(dialog.querySelector("form")!);
    await waitFor(() => expect(saved).toHaveBeenCalledWith({ name: "Battery room", expected_version: "a".repeat(64) }));
    await waitFor(() => expect(drawer.queryByRole("dialog")).not.toBeInTheDocument());
    expect(verify).toHaveBeenCalledOnce();
    expect(scoped.mock.calls.every(([{ params }]) => params.id === "battery")).toBe(true);
  });

  it("updates the inventory URL immediately and preserves the DEMFLEX chart when a late inventory response arrives", async () => {
    const { recs } = useCommunityBackendFixture();
    const id = "51ddd34d-99d0-5bf4-b4df-0e851292c167";
    recs.push({ ...recs[0], id, name: "DEMFLEX Operacional" });
    seedCommunitySession("rec_manager");
    sessionStorage.setItem("console-community", id);
    let releaseAssets!: () => void;
    const pending = new Promise<void>(resolve => { releaseAssets = resolve; });
    const assetsRequested = vi.fn();
    let assetsDelivered!: () => void;
    const delivered = new Promise<void>(resolve => { assetsDelivered = resolve; });
    const assetPath = "/community-api/api/assets/";
    const onResponse = ({ request }: { request: Request }) => {
      if (new URL(request.url).pathname === assetPath) assetsDelivered();
    };
    server.events.on("response:mocked", onResponse);
    server.use(
      http.get("*" + assetPath, async () => {
        assetsRequested();
        await pending;
        return HttpResponse.json([]);
      }),
      http.get("*/telemetry-api/api/measurements/communities/:id/energy/:metric/series", () => HttpResponse.json({ points: [], sources: [] })),
      http.get("*/community-api/api/recs/:id/kpi-scorecard", () => HttpResponse.json({}, { status: 404 }))
    );
    try {
      renderApp("/app/community/dashboard", true);
      const view = await communityScreen();
      const shadow = document.querySelector("[data-community-workspace]")!.shadowRoot!;
      const chart = () => shadow.querySelector("[data-community-energy]");
      await waitFor(() => expect(chart()).not.toBeNull());
      await userEvent.click(view.getByRole("button", { name: "Inventory" }));
      await waitFor(() => expect(assetsRequested).toHaveBeenCalledOnce());
      expect(screen.getByLabelText("Current route")).toHaveTextContent("/app/community/inventory");
      await userEvent.click(screen.getByRole("button", { name: "Browser back" }));
      await waitFor(() => expect(chart()).not.toBeNull());
      expect(screen.getByLabelText("Current route")).toHaveTextContent("/app/community/dashboard");
      const visibleChart = chart();
      await act(async () => {
        releaseAssets();
        await delivered;
        // Let fetch decode the delivered body and run the resource completion handler.
        await new Promise(resolve => setTimeout(resolve, 0));
      });
      expect(chart()).toBe(visibleChart);
      expect(screen.getByLabelText("Current route")).toHaveTextContent("/app/community/dashboard");
    } finally {
      releaseAssets();
      server.events.removeListener("response:mocked", onResponse);
    }
  });

  it.each([
    { user_id: "another-user", role: "rec_manager" },
    { user_id: "manager", role: "prosumer" }
  ])("closes the live manager view when permissions belong to $user_id with role $role", async permissions => {
    useCommunityBackendFixture();
    seedMockSession({ id: "manager", email: "rec@energaize.io", name: "REC Manager", role: "rec_manager", remember: true });
    server.use(http.get("*/community-api/api/identity/permissions", () => HttpResponse.json({ ...permissions, read_site: ["owned-site"] })));
    renderApp("/app/community/dashboard");
    const view = await communityScreen();
    expect(await view.findByRole("alert")).toHaveTextContent(/permissions|session|sign in/i);
    expect(view.queryByRole("button", { name: "My connected home" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Edit community" })).not.toBeInTheDocument();
  });

  it.each([
    { failure: "timeout", attempts: 2 },
    { failure: "forbidden", attempts: 1 }
  ])("limits retries when the site catalogue responds with $failure", async ({ failure, attempts }) => {
    useCommunityBackendFixture();
    seedCommunitySession("rec_manager");
    const fetchResource = globalThis.fetch;
    const readSites = vi.fn();
    const transport = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input), location.origin).pathname;
      if (path !== "/community-api/api/sites/") return fetchResource(input, init);
      readSites(init?.method);
      if (failure === "timeout") throw new DOMException("Site catalogue timed out", "TimeoutError");
      return HttpResponse.json({ detail: "Site catalogue forbidden" }, { status: 403 });
    });
    try {
      renderApp("/app/community/inventory");
      await communityScreen();
      const workspace = document.querySelector("[data-community-workspace]")!.shadowRoot!;
      const view = within(workspace.getElementById("app")!);
      expect(await view.findByRole("alert")).toHaveTextContent(/site catalogue/i);
      expect(view.getByRole("button", { name: "Try again" })).toBeVisible();
      expect(readSites.mock.calls).toEqual(Array.from({ length: attempts }, () => ["GET"]));
    } finally {
      transport.mockRestore();
    }
  });

  it("publishes pending configuration reviews on the first inventory visit", async () => {
    useCommunityBackendFixture();
    seedCommunitySession("rec_manager");
    let releaseReviews!: () => void;
    const pending = new Promise<void>(resolve => { releaseReviews = resolve; });
    server.use(
      http.get("*/telemetry-api/api/measurements/communities/rec-live/energy/equipment-reporting/series", () => HttpResponse.json([])),
      http.get("*/community-api/api/configuration-reviews", async () => {
        await pending;
        return HttpResponse.json([{ id: "review", rec_id: "rec-live", site_id: "owned-site", status: "pending" }]);
      })
    );
    try {
      renderApp("/app/community/inventory");
      const view = await communityScreen();
      const site = await view.findByRole("button", { name: "My connected home" });
      await act(async () => releaseReviews());
      await waitFor(() => expect(site).toHaveAttribute("aria-description", expect.stringContaining("1 inventory change awaiting review")));
      expect(view.getByRole("button", { name: "Another member’s home" }))
        .not.toHaveAttribute("aria-description", expect.stringContaining("awaiting review"));
    } finally {
      releaseReviews();
    }
  });

  it("opens Ermesinde directly without real data and loads it only when switching to a real community", async () => {
    useCommunityBackendFixture();
    seedCommunitySession("rec_manager");
    const calls: string[] = [];
    const record = ({ request }: { request: Request }) => calls.push(new URL(request.url).pathname);
    server.events.on("request:start", record);
    try {
      const user = userEvent.setup();
      renderApp("/app/community/demo/ermesinde?site=garden-house");
      await communityScreen();
      const workspace = document.querySelector("[data-community-workspace]")!.shadowRoot!;
      const view = within(workspace.getElementById("app")!);
      expect(await view.findByRole("heading", { name: "Casa do Jardim" })).toBeVisible();
      await user.click(view.getByRole("button", { name: "Inventory" }));
      expect(await view.findByRole("region", { name: "Inventory" })).toBeVisible();
      expect(calls).toContain("/community-api/api/identity/me");
      expect(calls.filter(path => path !== "/community-api/api/identity/me")).toEqual([]);

      await user.click(view.getByRole("button", { name: "Select community" }));
      const real = await view.findByRole("button", { name: /Connected community/ });
      expect(calls.filter(path => path !== "/community-api/api/identity/me")).toEqual(["/community-api/api/recs/"]);
      await user.click(real);
      expect(await view.findByRole("heading", { name: "Connected community" })).toBeVisible();
      await waitFor(() => expect(calls).toContain("/community-api/api/sites/"));
    } finally {
      server.events.removeListener("request:start", record);
    }
  });

  it("reveals the chooser and Ermesinde as complete views", async () => {
    useCommunityBackendFixture();
    seedCommunitySession("rec_manager");
    let releaseDirectory!: () => void;
    const directoryPending = new Promise<void>(resolve => { releaseDirectory = resolve; });
    server.use(http.get("*/community-api/api/recs/", async () => {
      await directoryPending;
      return HttpResponse.json([{ id: "rec-live", name: "Connected community" }]);
    }));
    try {
      renderApp("/communities");
      const view = await communityScreen();
      expect(screen.getByRole("status")).toHaveTextContent("Loading EnergAIze");
      expect(view.queryByRole("button", { name: /Estação de Ermesinde.*Demo/ })).not.toBeInTheDocument();
      await act(async () => releaseDirectory());
      const demo = await view.findByRole("button", { name: /Estação de Ermesinde.*Demo/ });
      expect(view.getByRole("button", { name: /Connected community/ })).toBeVisible();
      await userEvent.click(demo);
      expect(await view.findByRole("heading", { name: "Estação de Ermesinde" })).toBeVisible();
      expect(view.getByRole("heading", { name: "Scorecard" })).toBeVisible();
      expect(view.getByRole("region", { name: "Community energy chart" }))
        .toHaveAttribute("data-measurements-settled", "true");
      expect(screen.queryByText("Loading EnergAIze…")).not.toBeInTheDocument();
    } finally {
      releaseDirectory();
    }
  });

  it("opens the simulated Ermesinde community from the REC chooser and browses its inventory", async () => {
    useCommunityBackendFixture();
    const runtimeCall = vi.fn();
    server.use(http.all("/runtime-api/api/runtime/*", () => {
      runtimeCall();
      return new HttpResponse(null, { status: 500 });
    }));
    seedCommunitySession("rec_manager");
    const user = userEvent.setup();
    renderApp("/communities");
    const chooser = await communityScreen();
    const demo = await chooser.findByRole("button", { name: /Estação de Ermesinde.*Demo/ });
    await user.click(demo);
    const view = await communityScreen();
    expect(await view.findByRole("heading", { name: "Estação de Ermesinde" })).toBeInTheDocument();
    expect(view.getByText("Demo · Simulated data")).toBeInTheDocument();
    expect(view.getByRole("heading", { name: "Scorecard" })).toBeInTheDocument();
    expect(await view.findByRole("region", { name: "Community energy chart" })).toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Live" })).not.toBeInTheDocument();
    await user.click(view.getByRole("button", { name: "Prices" }));
    expect(await view.findByRole("region", { name: "Example electricity price chart" })).toBeInTheDocument();
    await user.click(view.getByRole("button", { name: "Inventory" }));
    const inventory = await view.findByRole("region", { name: "Inventory" });
    expect(within(inventory).getAllByRole("link")).toHaveLength(5);
    const tree = view.getByRole("complementary", { name: "Site navigator" });
    expect(within(tree).getByRole("link", { name: "Estação de Ermesinde" }).querySelector("img")).toHaveAttribute("src", "/assets/mediterranean/ermesinde-station-preview.webp");
    await user.click(within(inventory).getByRole("link", { name: /Estação de Ermesinde.*Railway station/ }));
    const station = await view.findByRole("region", { name: "Site overview" });
    await user.click(within(station).getByRole("button", { name: /Station battery/ }));
    expect(within(station).getByText("120 kWh")).toBeInTheDocument();
    expect(view.queryByRole("table")).not.toBeInTheDocument();
    expect(view.getByRole("heading", { name: "Site energy" })).toBeInTheDocument();
    await user.click(within(view.getByRole("navigation", { name: "Site sections" })).getByRole("link", { name: "Deployment" }));
    expect(within(await view.findByRole("region", { name: "Estação de Ermesinde · Edge server" }))
      .getByRole("button", { name: /Primary inference · Ready/ })).toBeVisible();
    expect(within(view.getByRole("region", { name: "SoftCPS server" }))
      .getByRole("button", { name: /Secondary inference · Awaiting algorithm/ })).toBeVisible();
    await user.click(within(view.getByRole("complementary", { name: "Site navigator" })).getByRole("link", { name: "Casa do Jardim" }));
    expect(await view.findByRole("heading", { name: "Casa do Jardim" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: /Rooftop panels/ }).querySelector('[data-ceramic-kind="sun"]')).toBeInTheDocument();
    const sections = within(view.getByRole("navigation", { name: "Site sections" }));
    await user.click(sections.getByRole("link", { name: "Equipment" }));
    await user.click(view.getByRole("link", { name: "Topology" }));
    const topology = view.getByRole("group", { name: "Site equipment topology" });
    expect(within(topology).getByText("↑ Generation to site")).toBeVisible();
    await user.click(sections.getByRole("link", { name: "Settings" }));
    expect(view.getByRole("region", { name: "Site configuration" })).toHaveTextContent("6.9 kVA");
    await user.click(sections.getByRole("link", { name: "Deployment" }));
    const central = within(view.getByRole("region", { name: "SoftCPS server" }));
    const primary = /Primary inference · Ready/;
    await user.click(central.getByRole("button", { name: primary }));
    fireEvent.change(view.getByLabelText("Machine"), { target: { value: "local" } });
    await user.click(view.getByRole("button", { name: "Save to demo plan" }));
    await user.click(sections.getByRole("link", { name: "Overview" }));
    await user.click(sections.getByRole("link", { name: "Deployment" }));
    expect(within(view.getByRole("region", { name: "Casa do Jardim · Edge server" }))
      .getByRole("button", { name: primary })).toBeVisible();
    expect(runtimeCall).not.toHaveBeenCalled();
    await user.click(view.getByRole("button", { name: "Select community" }));
    await user.click(within(view.getByLabelText("Community picker")).getByRole("button", { name: /Connected community/ }));
    expect(await view.findByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    expect(view.queryByRole("heading", { name: "Casa do Jardim" })).not.toBeInTheDocument();
  });

  it("opens the backend community workspace inside the same app and logs out through the common account menu", async () => {
    useCommunityBackendFixture();seedCommunitySession('rec_manager');
    localStorage.setItem('energaize_profile_photo:rec@energaize.io','data:image/jpeg;base64,community-photo');
    const user=userEvent.setup();renderApp('/communities');const view=await communityScreen();
    expect(await view.findByRole('heading',{name:'Choose a community'})).toBeInTheDocument();
    expect(screen.getAllByRole('contentinfo',{name:'Institutional partners'})).toHaveLength(1);
    expect(screen.getByRole('link',{name:'MATISSE'})).toHaveAttribute('href','https://matisse-kdt.eu/');
    await user.click(screen.getByRole('button',{name:'Minimise footer'}));
    expect(screen.queryByRole('link',{name:'MATISSE'})).not.toBeInTheDocument();
    const showFooter = screen.getByRole('button',{name:'Show partners and funding'});
    expect(showFooter).toHaveFocus();
    expect(showFooter).toHaveAttribute('aria-expanded','false');
    expect(document.getElementById(showFooter.getAttribute('aria-controls')!)).toHaveAttribute('inert');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('link',{name:'MATISSE'})).toBeVisible();
    expect(await view.findByRole('img',{name:'REC Manager'})).toHaveAttribute('src','data:image/jpeg;base64,community-photo');
    await user.click(view.getByRole('button',{name:/Connected community/}));
    expect(await view.findByRole('heading',{name:'Connected community'})).toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
    expect(sessionStorage.getItem('console-session-email')).toBeNull();
    await user.click(view.getByRole('button',{name:'Open user menu'}));
    await waitFor(()=>expect(view.getAllByRole('img',{name:'REC Manager'})).toHaveLength(2));
    await user.click(await view.findByRole('button',{name:'Logout'}));
    expect(await screen.findByRole('button',{name:'Log in'})).toBeInTheDocument();
    expect(localStorage.getItem('energaize_session')).toBeNull();
  });

  it("shows short community labels and keeps the registered name in settings", async () => {
    const { recs } = useCommunityBackendFixture();
    recs[0].name = "DEMFLEX Operacional";
    recs.push({ ...recs[0], id: "rec-integral", name: "DEMFLEX Integral V1" });
    seedCommunitySession("rec_manager");
    const user = userEvent.setup();
    renderApp("/communities");
    const view = await communityScreen();
    expect(await view.findByText("Integral V1", { exact: true })).toBeInTheDocument();
    expect(view.queryByText("DEMFLEX Integral V1", { exact: true })).toBeNull();
    await user.click(view.getByRole("button", { name: /^DEMFLEX\b/ }));
    expect(await view.findByRole("heading", { name: /^DEMFLEX$/ })).toBeInTheDocument();
    await user.click(view.getByRole("button", { name: "Community settings" }));
    await user.click(await view.findByRole("button", { name: "Edit community" }));
    expect(view.getByLabelText("Community name", { exact: true })).toHaveValue("DEMFLEX Operacional");
  });

  it("creates a community using the new backend form", async () => {
    const fixture=useCommunityBackendFixture();seedCommunitySession('rec_manager');
    const user=userEvent.setup();renderApp('/communities');const view=await communityScreen();
    await user.click(await view.findByRole('button',{name:'New Community'}));
    await user.type(view.getByLabelText('Name',{exact:true}),'Pilot REC');
    await user.type(view.getByLabelText('Location',{exact:true}),'Lisbon');
    await user.type(view.getByLabelText('Latitude',{exact:true}),'38');
    await user.type(view.getByLabelText('Longitude',{exact:true}),'-9');
    await user.click(view.getByRole('button',{name:'Continue'}));
    expect(fixture.recs.some(rec=>rec.id==='new-rec')).toBe(false);
    await user.click(view.getByRole('button',{name:'Save changes'}));
    expect(await view.findByRole('button',{name:/Pilot REC/})).toBeInTheDocument();
    expect(fixture.recs.find(rec=>rec.id==='new-rec')?.name).toBe('Pilot REC');
  });

  it("restores a house from the inventory URL and keeps the house navigator available", async () => {
    useCommunityBackendFixture();
    seedCommunitySession('rec_manager');
    renderApp('/app/community/inventory?site=other-site&tab=settings', true);
    await communityScreen();
    const workspace=document.querySelector('[data-community-workspace]')!.shadowRoot!;
    const houseName=()=>[...workspace.querySelectorAll('#app h1')].map(h=>h.textContent).join('/');
    const houseSettings=()=>workspace.querySelector('button[data-tab="settings"]');
    await waitFor(()=>expect(houseName()).toBe('Another member’s home'));
    expect(houseSettings()).toHaveClass('active');
    const tree=workspace.querySelector<HTMLElement>('aside.tree')!;
    expect(tree).toBeInTheDocument();
    await userEvent.click(within(tree).getByRole('button',{name:'My connected home'}));
    await waitFor(()=>expect(houseName()).toBe('My connected home'));
    expect(houseSettings()).toHaveClass('active');
    await userEvent.click(screen.getByRole('button',{name:'Browser back'}));
    await waitFor(()=>expect(houseName()).toBe('Another member’s home'));
    expect(houseSettings()).toHaveClass('active');
  });

  it("opens only the resident's owned site through the common session", async () => {
    const user=userEvent.setup();
    useCommunityBackendFixture();seedCommunitySession('prosumer');renderApp('/communities');const view=await communityScreen();
    expect(await view.findByRole('heading',{name:'My connected home'})).toBeInTheDocument();
    expect(screen.getAllByRole('contentinfo',{name:'Institutional partners'})).toHaveLength(1);
    expect(screen.getByRole('link',{name:'MATISSE'})).toBeInTheDocument();
    expect(view.queryByText('Another member’s home')).not.toBeInTheDocument();
    expect(view.queryByRole('heading',{name:'Choose a community'})).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: /Estação de Ermesinde/ })).not.toBeInTheDocument();
    const accountButton=()=>view.getByRole('button',{name:'Open user menu'});
    const workspace=document.querySelector('[data-community-workspace]')!.shadowRoot!;
    accountButton().focus();
    await user.keyboard('{Enter}');
    const menu=await view.findByRole('dialog',{name:'User menu'});
    expect(workspace.activeElement).toBe(accountButton());
    within(menu).getByRole('link',{name:'Account & preferences'}).focus();
    await user.keyboard('{Escape}');
    expect(view.queryByRole('dialog',{name:'User menu'})).not.toBeInTheDocument();
    expect(workspace.activeElement).toBe(accountButton());
  });

  it("opens the connected flexibility area from a direct resident route", async () => {
    useCommunityBackendFixture();seedCommunitySession('prosumer');renderApp('/app/community/flexibility');const view=await communityScreen();
    expect(await view.findByRole('heading',{name:'Flexibility'})).toBeInTheDocument();
    expect(await view.findByText('No plans for this day')).toBeInTheDocument();
    expect(view.getByRole('region',{name:'Flexibility calendar'})).toBeInTheDocument();
  });

  it("opens an empty flexibility calendar for a resident without a community or site", async () => {
    const fixture=useCommunityBackendFixture();
    const resident=fixture.users.find(u=>u.id==='resident')!;
    resident.rec_memberships=[];resident.site_accesses=[];
    server.use(http.get('*/community-api/api/recs/',()=>HttpResponse.json([])),http.get('*/community-api/api/sites/',()=>HttpResponse.json([])));
    seedCommunitySession('prosumer');renderApp('/app/community/flexibility');const view=await communityScreen();
    expect(await view.findByRole('heading',{name:'Flexibility'})).toBeInTheDocument();
    expect(await view.findByText('No plans for this day')).toBeInTheDocument();
    expect(view.getByRole('button',{name:'All equipment 0 connected'})).toHaveAttribute('aria-pressed','true');
    expect(view.queryByRole('button',{name:'Plan flexibility'})).not.toBeInTheDocument();
    expect(view.queryByText('Unable to open your workspace')).not.toBeInTheDocument();
    await userEvent.setup().click(within(view.getByRole('navigation',{name:'Primary navigation'})).getByRole('button',{name:'Overview'}));
    expect(await view.findByText('No site assigned yet')).toBeInTheDocument();
  });

  it("lets a resident leave Flexibility through every primary menu destination", async () => {
    const user = userEvent.setup();
    useCommunityBackendFixture();seedCommunitySession('prosumer');renderApp('/app/community/flexibility');
    const view=await communityScreen();
    expect(await view.findByRole('heading',{name:'Flexibility'})).toBeInTheDocument();
    for (const [menu, heading] of [['Overview','My connected home'],['Equipment','Equipment'],['My vehicles','My vehicles']]) {
      const nav=within(view.getByRole('navigation',{name:'Primary navigation'}));
      await user.click(nav.getByRole('button',{name:menu}));
      await waitFor(() => expect(view.queryByRole('heading',{name:heading})).toBeInTheDocument());
      expect(view.queryByRole('region',{name:'Flexibility calendar'})).not.toBeInTheDocument();
      const currentNav=within(view.getByRole('navigation',{name:'Primary navigation'}));
      expect(currentNav.getByRole('button',{name:menu})).toHaveClass('is-active');
      await user.click(currentNav.getByRole('button',{name:'Flexibility'}));
      expect(await view.findByRole('region',{name:'Flexibility calendar'})).toBeInTheDocument();
    }
  });
});
