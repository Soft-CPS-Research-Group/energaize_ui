import { seedMockSession } from "./handlers";
import { useCommunityBackendFixture } from './communityBackendFixture';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, useNavigate } from "react-router-dom";
import YAML from "yaml";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { JOB_ORCHESTRATOR_API_URL } from "../api/client";
import { AuthProvider } from "../contexts/AuthContext";
import { UIProvider } from "../contexts/UIContext";
import { setMockJobStatus } from "./handlers";
import { server } from "./server";

function HistoryBack() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Browser back</button>;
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

describe("App integration", () => {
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
    const avatar = "/community-api/api/identity/avatars/profile-test?v=1";
    seedMockSession({
      email: "tiago.fonseca@energaize.io",
      name: "Tiago Fonseca",
      role: "training_manager",
      remember: true,
      avatar_url: avatar
    });
    const user = userEvent.setup();
    renderApp("/app/account");
    const trigger = await screen.findByRole("button", { name: "Open user menu" }, { timeout: 5000 });
    const profile = await screen.findByRole("region", { name: "Profile" });
    expect(within(profile).getByRole("img", { name: "Tiago Fonseca" })).toHaveAttribute("src", avatar);
    await user.click(trigger);
    const menu = within(screen.getByRole("dialog", { name: "User menu" }));
    expect(menu.getByRole("img", { name: "Tiago Fonseca" })).toHaveAttribute("src", avatar);
    expect(within(trigger).getByRole("img", { name: "Tiago Fonseca" })).toHaveAttribute("src", avatar);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "User menu" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.click(await screen.findByRole("heading", { name: "My account" }, { timeout: 5000 }));
    expect(screen.queryByRole("dialog", { name: "User menu" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Notifications" }));
    await user.click(screen.getByRole("link", { name: "View all notifications" }));
    expect(await screen.findByRole("heading", { name: "Notifications" }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the profile draft while switching account sections", async () => {
    seedAiSession();
    const user = userEvent.setup();
    renderApp("/app/account");

    const name = await screen.findByLabelText("Full name", undefined, { timeout: 5000 });
    await user.clear(name);
    await user.type(name, "Updated profile");
    const settings = within(screen.getByRole("navigation", { name: "Account settings" }));
    await user.click(settings.getByRole("button", { name: "Sign-in & security" }));
    expect(screen.getByRole("heading", { name: "Contact email" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Password" })).toBeVisible();
    await user.click(settings.getByRole("button", { name: "Workspace" }));
    expect(screen.getByLabelText("Active role")).toHaveValue("training_manager");
    await user.click(settings.getByRole("button", { name: "Profile" }));
    expect(screen.getByLabelText("Full name")).toHaveValue("Updated profile");
  });

  it("cycles dataset sorting through ascending, descending and original order", async () => {
    seedAiSession();
    const user = userEvent.setup();
    let respond!: () => void;
    const pending = new Promise<void>(resolve => { respond = resolve; });
    server.use(http.get(`${JOB_ORCHESTRATOR_API_URL}/datasets`, async () => {
      await pending;
      return HttpResponse.json([
        { name: "site10", format: "csv" },
        { name: "site2", type: "parquet" },
        { name: "Alpha", formats: ["csv", "parquet"] },
        { name: "zeta" }
      ]);
    }));
    renderApp("/app/ai/datasets");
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

  it("opens the REC Manager directory using the prefilled sign-in after closing the helper", async () => {
    useCommunityBackendFixture();
    const user = userEvent.setup();
    server.use(http.get("*/community-api/api/identity/test-accounts", () => HttpResponse.json({ accounts: [] })));
    renderApp("/login");

    const testAccounts = await screen.findByRole("button", { name: "View test accounts" }, { timeout: 5000 });
    testAccounts.focus();
    await user.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", { name: "Available test accounts" });
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(testAccounts).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "Email" })).toHaveValue("rec@energaize.io");

    await user.click(screen.getByRole("button", { name: /log in/i }));

    const directory = await communityScreen();
    expect(await directory.findByRole("button", { name: /Connected community Porto/ })).toBeInTheDocument();
  }, 10000);

  it("loads the consumer workspace underneath sign-in and reveals the same mounted workspace", async () => {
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
    await waitFor(() => {
      expect(profileRequests).toBe(1);
      expect(document.querySelector('[data-community-workspace]')).toBeTruthy();
    });
    const workspace=document.querySelector('[data-community-workspace]');
    const scene=document.querySelector('.is-arrive');
    expect(workspace).toBeTruthy();expect(scene).toBeTruthy();
    expect(workspace?.closest('[inert]')).toBeTruthy();
    // Finish the three-second minimum while one real bootstrap request is pending.
    await new Promise(resolve=>setTimeout(resolve,3100));
    expect(document.querySelector('.is-arrive')).toBe(scene);
    await act(async()=>releaseProfiles());
    await waitFor(()=>expect(document.querySelector('.is-arrive')).toBeNull());
    expect(document.querySelector('[data-community-workspace]')).toBe(workspace);
    expect(workspace?.closest('[inert]')).toBeNull();
    expect(workspace?.shadowRoot?.querySelector('[data-console-loader]')).toBeNull();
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

    expect(await screen.findByRole("heading", { name: /job-completed-001/i }, { timeout: 5000 })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /back to jobs/i }));

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/search jobs/i)).toHaveValue("alpha");
    expect(screen.getByDisplayValue("completed")).toBeInTheDocument();
  });

  it("shows the Union scheduler wait and GPU start in the jobs list and overview", async () => {
    seedAiSession();
    const user = userEvent.setup();
    const jobId = "union-timing-test";
    const details = {
      union_run_id: "union-run",
      union_gpu_wait_started_at: 1700000000,
      union_gpu_running_at: 1700000120
    };
    const info = { job_name: "Union timing test", target_host: "union-inesctec", submitted_by: "Tiago Fonseca", details };
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/jobs`, () =>
        HttpResponse.json([{ job_id: jobId, status: "finished", job_info: info, job_meta: { details } }])),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/status/${jobId}`, () =>
        HttpResponse.json({ job_id: jobId, status: "finished", details })),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/job-info/${jobId}`, () => HttpResponse.json(info))
    );

    renderApp("/app/ai/jobs?submitted=all");
    const jobName = await screen.findByText("Union timing test", { selector: "strong" }, { timeout: 5000 });
    const row = jobName.closest("tr")!;
    expect(within(row).getByText(/^GPU wait 2m 0s · GPU started /)).toBeInTheDocument();

    await user.click(within(row).getByRole("button", { name: /see more about union-timing-test/i }));
    expect(await screen.findByText("Union GPU", { selector: "dt" }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/^GPU wait 2m 0s · GPU started /)).toBeInTheDocument();
  }, 12000);

  it("loads the overview separately from results and opens the file index on demand", async () => {
    seedAiSession();
    let releaseResult!: () => void;
    const pending = new Promise<void>(resolve => { releaseResult = resolve; });
    let releaseStatus!: () => void;
    const pendingStatus = new Promise<void>(resolve => { releaseStatus = resolve; });
    let infoRequests = 0;
    let resultRequests = 0;
    let indexRequests = 0;
    let auxiliaryRequests = 0;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/status/job-completed-001`, async () => {
        await pendingStatus;
        return HttpResponse.json({ job_id: "job-completed-001", status: "finished" });
      }),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/job-info/job-completed-001`, () => {
        infoRequests++;
        return HttpResponse.json({ job_name: "Completed example" });
      }),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/job-completed-001`, async () => {
        resultRequests++;
        await pending;
        return HttpResponse.json({ simulation_data_available: false });
      }),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/index`, () => {
        indexRequests++;
        return HttpResponse.json({ files: [] });
      }),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/experiment-configs`, () => {
        auxiliaryRequests++;
        return HttpResponse.json([]);
      }),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/progress/job-completed-001`, () => {
        auxiliaryRequests++;
        return HttpResponse.json({ progress_pct: 100 });
      }),
    );
    try {
      renderApp("/app/ai/jobs/job-completed-001");
      await waitFor(() => expect(infoRequests).toBe(1));
      releaseStatus();
      expect(await screen.findByRole("button", { name: "Open Logs" })).toBeInTheDocument();
      expect(resultRequests).toBe(0);
      expect(indexRequests).toBe(0);
      expect(auxiliaryRequests).toBe(0);
      await userEvent.setup().click(screen.getByRole("button", { name: "Timeseries" }));
      expect(await screen.findByText("Loading simulation index...")).toBeInTheDocument();
      await waitFor(() => expect(resultRequests).toBe(1));
      expect(screen.queryByText("No simulation data files")).not.toBeInTheDocument();
    } finally {
      await act(async () => { releaseStatus(); releaseResult(); await pending; });
    }
  });

  it("shows Laboratory coverage on request and blocks a reversed date range", async () => {
    seedAiSession();
    const user = userEvent.setup();
    let coverageRequests = 0;
    server.use(http.get(`${JOB_ORCHESTRATOR_API_URL}/dataset/dates-available/living_lab`, () => {
      coverageRequests++;
      return HttpResponse.json([{
        installation: "R-H-01",
        oldest_record: "2026-02-01T10:00:00Z",
        newest_record: "2026-02-10T12:00:00Z"
      }]);
    }));

    renderApp("/app/ai/datasets");
    const generate = (await screen.findAllByRole("button", { name: "Generate Dataset" }))[0];
    await waitFor(() => expect(generate).toBeEnabled());
    await user.click(generate);
    const dialog = within(await screen.findByRole("dialog", { name: "Generate new dataset" }));
    expect(coverageRequests).toBe(0);
    await user.click(dialog.getByRole("button", { name: "Check data windows" }));
    expect(await dialog.findByText("R-H-01", { selector: "dt" })).toBeInTheDocument();
    expect(dialog.getByText("1 Feb 2026, 10:00 – 10 Feb 2026, 12:00 UTC")).toBeInTheDocument();

    fireEvent.change(dialog.getByLabelText("Start date and time (UTC)"), { target: { value: "2026-02-10T12:00" } });
    fireEvent.change(dialog.getByLabelText("End date and time (UTC)"), { target: { value: "2026-02-01T10:00" } });
    expect(dialog.getByRole("alert")).toHaveTextContent("The end date must be after the start date.");
    expect(dialog.getByRole("button", { name: "Create dataset" })).toBeDisabled();
  });

  it("loads the outcome summary on demand without opening logs or the series", async () => {
    seedAiSession();
    let resultRequests = 0;
    let indexRequests = 0;
    let logRequests = 0;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/status/job-completed-001`, () =>
        HttpResponse.json({ job_id: "job-completed-001", status: "finished" })),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/job-info/job-completed-001`, () =>
        HttpResponse.json({ job_name: "Completed example" })),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/job-completed-001`, () => {
        resultRequests++;
        return HttpResponse.json({ simulation_data_available: false, kpis: { community_cost_eur: 120.5 } });
      }),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/index`, () => {
        indexRequests++;
        return HttpResponse.json({ files: [] });
      }),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/file-logs/job-completed-001`, () => {
        logRequests++;
        return HttpResponse.text("");
      })
    );
    renderApp("/app/ai/jobs/job-completed-001");
    const show = await screen.findByRole("button", { name: "Show KPI summary" }, { timeout: 5000 });
    expect(resultRequests).toBe(0);
    await userEvent.setup().click(show);
    expect(await screen.findByText("Cost", { selector: "dt" })).toBeInTheDocument();
    expect(resultRequests).toBe(1);
    expect(indexRequests).toBe(0);
    expect(logRequests).toBe(0);
    expect(screen.getByRole("button", { name: "Hide KPI summary" })).toHaveAttribute("aria-expanded", "true");
  });

  it("keeps the selected dataset when a config starts from a template", async () => {
    seedAiSession();
    const user = userEvent.setup();
    let saved: { file_name: string; yaml_content: string } | undefined;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/datasets`, () => HttpResponse.json([{ name: "winter-v2" }])),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/experiment-configs`, () => HttpResponse.json(["starter.yaml"])),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/experiment-config/starter.yaml`, () =>
        HttpResponse.text(YAML.stringify({
          metadata: { experiment_name: "Starter experiment", run_name: "starter-run" },
          simulator: { dataset_name: "older-dataset", dataset_path: "/data/datasets/older-dataset/schema.json" },
          algorithm: { name: "RBCBasicPolicy" }
        }))),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/experiment-config/create`, async ({ request }) => {
        saved = await request.json() as typeof saved;
        return HttpResponse.json({ message: "Saved" });
      })
    );
    renderApp("/app/ai/datasets");
    await user.click(await screen.findByRole("link", { name: "Create config with winter-v2" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Create new experiment config" }, { timeout: 5000 }));
    await waitFor(() => expect(dialog.getByLabelText("Dataset")).toHaveValue("winter-v2"));
    expect(dialog.getByLabelText("Algorithm")).toHaveValue("MADDPG");
    expect(dialog.getByRole("button", { name: "Review config" })).toBeEnabled();
    await user.selectOptions(dialog.getByLabelText("Starter template"), "starter.yaml");
    await waitFor(() => expect(dialog.getByLabelText("Algorithm")).toHaveValue("RBCBasicPolicy"));
    expect(dialog.getByLabelText("Dataset")).toHaveValue("winter-v2");
    await user.click(dialog.getByRole("button", { name: "Review config" }));
    await user.click(dialog.getByRole("button", { name: "Save Experiment Config" }));
    await waitFor(() => expect(saved?.file_name).toBe("winter-v2.yaml"));
    expect(YAML.parse(saved!.yaml_content).simulator).toMatchObject({
      dataset_name: "winter-v2", dataset_path: "/data/datasets/winter-v2/schema.json"
    });
  });

  it("edits a registered pipeline stage without injecting legacy fields", async () => {
    seedAiSession();
    const user = userEvent.setup();
    const original = {
      schema_version: "algorithms.config.v1",
      metadata: { experiment_name: "MPC experiment", run_name: "mpc-run" },
      simulator: {
        dataset_name: "winter-v2", dataset_path: "/data/datasets/winter-v2/schema.json",
        interface: "entity", reward_function: "RewardFunction"
      },
      pipeline: [{
        algorithm: "LocalMPC",
        hyperparameters: { time_limit_seconds: 10, issued_forecasts_path: "/data/forecasts.jsonl", mip_relative_gap: 0.01 }
      }],
      evaluation: { episodes: 1 }
    };
    let saved: { yaml_content: string } | undefined;
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/datasets`, () => HttpResponse.json([{ name: "winter-v2" }])),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/experiment-configs`, () => HttpResponse.json(["mpc.yaml"])),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/experiment-config/mpc.yaml`, () => HttpResponse.text(YAML.stringify(original))),
      http.put(`${JOB_ORCHESTRATOR_API_URL}/experiment-config/mpc.yaml`, async ({ request }) => {
        saved = await request.json() as typeof saved;
        return HttpResponse.json({ message: "Saved" });
      })
    );

    renderApp("/app/ai/configs");
    await user.click(await screen.findByRole("button", { name: "View" }, { timeout: 5000 }));
    const dialog = within(await screen.findByRole("dialog", { name: "Experiment Config: mpc.yaml" }));
    expect(await dialog.findByRole("heading", { name: "Execution pipeline" })).toBeInTheDocument();
    expect(dialog.getByLabelText("Algorithm")).toHaveValue("LocalMPC");
    expect(within(dialog.getByLabelText("Algorithm")).getByRole("option", { name: "TIMARL" })).toBeInTheDocument();
    await user.click(dialog.getByText("Hyperparameters", { selector: "summary" }));
    fireEvent.change(dialog.getByLabelText(/Time Limit Seconds/i), { target: { value: "25" } });
    const update = dialog.getByRole("button", { name: "Update Experiment Config" });
    await waitFor(() => expect(update).toBeEnabled());
    await user.click(update);
    await waitFor(() => expect(saved).toBeDefined());
    expect(YAML.parse(saved!.yaml_content)).toEqual({
      ...original,
      pipeline: [{
        algorithm: "LocalMPC",
        hyperparameters: { ...original.pipeline[0].hyperparameters, time_limit_seconds: 25 }
      }]
    });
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

  it.each([
    {
      label: "named Parquet exports",
      files: ["exported_data_pt-s0092_ep0_part00000.parquet", "exported_data_pt-s0059_ep0_part00000.parquet"],
      buildingNames: ["PT-S0092", "PT-S0059"],
      withModel: /Pt S0059/i,
      withoutModel: /Pt S0092/i
    },
    {
      label: "legacy numbered CSV exports",
      files: ["exported_data_building_1_ep0.csv", "exported_data_building_2_ep0.csv"],
      buildingNames: undefined,
      withModel: /Building 2/i,
      withoutModel: /Building 1/i
    }
  ])("matches ONNX exports to buildings for $label", async ({ files, buildingNames, withModel, withoutModel }) => {
    seedAiSession();
    const user = userEvent.setup();
    const model = "onnx_models/agent_1.onnx";
    server.use(
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/index`, () => HttpResponse.json({ files })),
      http.post(`${JOB_ORCHESTRATOR_API_URL}/simulation-data/file`, async ({ request }) => {
        const { relative_path } = await request.json() as { relative_path: string };
        if (relative_path !== "bundle/artifact_manifest.json") return new HttpResponse(null, { status: 404 });
        return HttpResponse.json({
          environment: { building_names: buildingNames },
          agent: { artifacts: [{ agent_index: 1, path: model, format: "onnx" }] }
        });
      })
    );

    renderApp("/app/ai/jobs/job-completed-001?tab=deploy");
    await user.click(await screen.findByRole("button", { name: withModel }, { timeout: 5000 }));
    expect(await screen.findByRole("button", { name: "Download ONNX" })).toBeInTheDocument();
    expect(screen.getByText(model)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: withoutModel }));
    expect(screen.getByRole("heading", { name: "No ONNX model for this building" })).toBeInTheDocument();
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

  it.each(["finished", "failed", "canceled"])("refreshes the overview when a job reaches %s", async terminal => {
    seedAiSession();
    let status = "running";
    const resultStates: string[] = [];
    server.use(
      http.get(`${JOB_ORCHESTRATOR_API_URL}/status/lifecycle-test`, () => HttpResponse.json({ job_id: "lifecycle-test", status })),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/job-info/lifecycle-test`, () =>
        HttpResponse.json({ job_id: "lifecycle-test", job_name: `Metadata: ${status}` })),
      http.get(`${JOB_ORCHESTRATOR_API_URL}/result/lifecycle-test`, () => {
        resultStates.push(status);
        return HttpResponse.json({ status });
      })
    );
    renderApp("/app/ai/jobs/lifecycle-test");
    expect((await screen.findAllByText("running")).length).toBeGreaterThan(0);
    expect(await screen.findByText("Metadata: running")).toBeInTheDocument();
    status = terminal;
    await waitFor(() => expect(screen.getAllByText(terminal).length).toBeGreaterThan(0), { timeout: 7500 });
    expect(await screen.findByText(`Metadata: ${terminal}`)).toBeInTheDocument();
    expect(resultStates).toEqual([]);
    if (terminal === "finished") {
      await userEvent.setup().click(screen.getByRole("button", { name: "KPIs" }));
      await waitFor(() => expect(resultStates).toEqual(["finished"]));
    }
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

  it("requests only communities for the chooser and loads equipment after selection", async () => {
    useCommunityBackendFixture();
    seedCommunitySession('rec_manager');
    const requests: string[] = [];
    const record = ({request}: {request: Request}) => { requests.push(new URL(request.url).pathname); };
    server.events.on('request:start', record);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    server.use(http.get('*/telemetry-api/api/telemetry-profiles/', async () => {
      await pending;
      return HttpResponse.json([]);
    }));
    try {
      renderApp('/communities');
      const view = await communityScreen();
      const row = await view.findByRole('button', {name: /Connected community Porto/});
      expect(requests.filter(path=>path.includes('-api/') && !path.includes('/identity/me'))).toEqual(['/community-api/api/recs/']);
      await userEvent.click(row);
      expect(view.getByRole('heading', {name: 'Preparing your workspace'})).toBeInTheDocument();
      release();
      expect(await view.findByRole('heading', {name: 'Connected community'})).toBeInTheDocument();
      expect(requests).toContain('/community-api/api/assets/');
    } finally { release(); server.events.removeListener('request:start', record); }
  });

  it("keeps the manager account form and primary navigation together without loading inventory", async () => {
    useCommunityBackendFixture();
    seedCommunitySession('rec_manager');
    const reads: string[] = [];
    const record = ({request}: {request: Request}) => { reads.push(new URL(request.url).pathname); };
    server.events.on('request:start',record);
    const user = userEvent.setup();
    try {
      renderApp('/app/account');
      const view = await communityScreen();
      expect(await view.findByRole('heading', {name:'My account'})).toBeVisible();
      const name=view.getByLabelText('Full name');
      fireEvent.change(name,{target:{value:'Draft name'}});
      await user.click(view.getByRole('button',{name:'Open user menu'}));
      expect(name).toHaveValue('Draft name');
      expect(within(view.getByRole('dialog',{name:'User menu'})).queryByRole('link',{name:'Homes and people'})).not.toBeInTheDocument();
      expect(reads).not.toContain('/community-api/api/assets/');
      expect(reads).not.toContain('/community-api/api/recs/');
      await user.click(within(view.getByRole('navigation',{name:'Primary navigation'})).getByRole('button',{name:'Communities'}));
      expect(await view.findByRole('button',{name:/Connected community Porto/})).toBeInTheDocument();
    } finally { server.events.removeListener('request:start', record); }
  });

  it("opens the homes and people directory from the community toolbar and limits access to the selected community", async () => {
    const { recs } = useCommunityBackendFixture();
    recs.push({ ...recs[0], id: 'outside-rec', name: 'Outside community' });
    const invite = vi.fn();
    const resident = {
      id: 'resident', name: 'Resident', email: 'prosumer@energaize.io', role: 'prosumer',
      activated: true, homes: [{ site_id: 'owned-site', relation: 'visitor' }],
    };
    server.use(
      http.get('*/community-api/api/identity/people', () => HttpResponse.json({
        homes: [{ id: 'owned-site', name: 'My connected home' }, { id: 'outside-site', name: 'Outside home' }],
        shareable_homes: ['owned-site', 'outside-site'], communities: recs,
        people: [resident, { ...resident, id: 'outside', name: 'Outside resident', homes: [{ site_id: 'outside-site', relation: 'visitor' }] }],
      })),
      http.post('*/community-api/api/identity/invitations', async ({ request }) => {
        invite(await request.json());
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    seedCommunitySession('rec_manager');
    const user = userEvent.setup();
    renderApp('/communities');
    const view = await communityScreen();
    await user.click(await view.findByRole('button', { name: /Connected community Porto/ }));
    const tools = await view.findByRole('group', { name: 'Community management' });
    expect(within(tools).getAllByRole('button').map(button => button.getAttribute('aria-label')))
      .toEqual(['Homes and people', 'Administration', 'Community settings']);
    await user.click(within(tools).getByRole('button', { name: 'Homes and people' }));
    expect(await view.findByRole('heading', { name: 'Homes and people' })).toBeVisible();
    expect(await view.findByText('Resident', { exact: true })).toBeVisible();
    expect(view.queryByText('Outside resident')).not.toBeInTheDocument();
    await user.click(view.getByRole('button', { name: /^Homes 1$/ }));
    expect(view.getByText('My connected home')).toBeVisible();
    await user.click(view.getByRole('button', { name: 'Invite to home' }));
    expect(view.getByLabelText('Home or community')).toHaveValue('site:owned-site');
    expect(view.queryByRole('option', { name: /Outside/ })).not.toBeInTheDocument();
    await user.type(view.getByLabelText('Name', { exact: true }), 'New resident');
    await user.type(view.getByLabelText('Email', { exact: true }), 'new-resident@example.com');
    await user.click(view.getByRole('button', { name: 'Send invitation' }));
    expect(await view.findByText('Invitation queued for email delivery.')).toBeVisible();
    expect(invite).toHaveBeenCalledWith({
      name: 'New resident', email: 'new-resident@example.com', relation: 'visitor', site_id: 'owned-site',
    });
    await user.click(view.getByRole('button', { name: 'Administration' }));
    expect(view.getByRole('heading', { name: 'Administration' })).toBeVisible();
    expect(view.getByRole('heading', { name: 'Users & ownership' })).toBeVisible();
  });

  it('puts the access directory directly in Administration and moves technical tools out of settings', async () => {
    useCommunityBackendFixture();
    server.use(http.get('*/telemetry-api/api/measurements/sources', () => HttpResponse.json({ sources: [] })));
    seedCommunitySession('rec_manager');
    const user = userEvent.setup();
    renderApp('/app/community/administration');
    const view = await communityScreen();
    expect(await view.findByRole('heading', { name: 'Users & ownership' })).toBeVisible();
    expect(view.queryByRole('button', { name: /Inventory reviews|Import Excel|Measurement explorer|Community tariff/ })).not.toBeInTheDocument();
    const search = view.getByRole('searchbox', { name: 'Search users' });
    await user.type(search, 'resident');
    expect(view.getByRole('button', { name: 'View access for Resident' })).toBeVisible();
    expect(view.queryByRole('button', { name: 'View access for REC Manager' })).not.toBeInTheDocument();
    await user.click(view.getByRole('button', { name: 'View access for Resident' }));
    const access = view.getByRole('dialog', { name: 'User access' });
    expect(within(access).getByText('My connected home')).toBeVisible();
    await user.click(within(access).getByRole('button', { name: 'Close' }));
    await user.click(view.getByRole('button', { name: 'Community settings' }));
    expect(view.getByRole('heading', { name: 'Community tariff' })).toBeVisible();
    expect(view.queryByRole('heading', { name: 'Energy charts' })).not.toBeInTheDocument();
    await user.click(view.getByRole('button', { name: 'Inventory' }));
    expect(view.getByRole('button', { name: 'Import Excel' })).toBeVisible();
    await user.click(view.getByRole('button', { name: 'Overview' }));
    await user.click(view.getByLabelText('Measurement tools'));
    expect(view.getByRole('button', { name: 'Configure charts' })).toBeVisible();
    await user.click(view.getByRole('button', { name: 'Browse stored measurements' }));
    expect(await view.findByRole('heading', { name: 'Measurement explorer' })).toBeVisible();
    expect(view.getByText('No stored measurement sources are available.')).toBeVisible();
  });

  it.each([
    ['people', 'Homes and people'],
    ['administration', 'Administration'],
    ['users', 'Administration'],
    ['settings', 'Community settings'],
  ])('restores the community %s page when loaded directly', async (path, heading) => {
    useCommunityBackendFixture();
    server.use(http.get('*/community-api/api/identity/people', () => HttpResponse.json({
      homes: [], shareable_homes: [], communities: [], people: [],
    })));
    seedCommunitySession('rec_manager');
    renderApp(`/app/community/${path}`);
    const view = await communityScreen();
    expect(await view.findByRole('heading', { name: heading })).toBeVisible();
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
    await user.click(screen.getByRole('button',{name:'Show partners and funding'}));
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

  it("keeps the resident workspace usable when energy indicators are missing and preserves the home in the account header", async () => {
    const { users } = useCommunityBackendFixture();
    const resident = users.find(user => user.id === 'resident')!;
    resident.site_accesses.push({ ...resident.site_accesses[0], site_id: 'other-site' });
    server.use(
      http.get('*/community-api/api/identity/permissions', () => HttpResponse.json({read_site:['owned-site','other-site']})),
      http.get('*/community-api/api/recs/rec-live/kpi-scorecard', () => HttpResponse.json([])),
    );
    sessionStorage.setItem('console-site-resident','owned-site');
    seedCommunitySession('prosumer');
    const user = userEvent.setup();
    renderApp('/app/community/dashboard');
    const view = await communityScreen();
    const heading = await view.findByRole('heading',{name:'My connected home'});
    expect(heading).toBeVisible();
    expect(await view.findByText('Energy indicators will appear when readings are available.')).toBeVisible();
    await user.click(view.getByLabelText('Select my site, My connected home'));
    await user.click(view.getByRole('button',{name:'Another member’s home'}));
    expect(await view.findByRole('heading',{name:'Another member’s home'})).toBeVisible();
    expect(await view.findByText('Energy indicators will appear when readings are available.')).toBeVisible();
    await user.click(view.getByRole('button',{name:'Open user menu'}));
    await user.click(within(view.getByRole('dialog',{name:'User menu'})).getByRole('link',{name:'Account & preferences'}));
    expect(await view.findByRole('heading',{name:'My account'})).toBeVisible();
    expect(view.getByLabelText('Select my site, Another member’s home')).toBeVisible();
    await user.click(view.getByRole('button',{name:'Overview'}));
    expect(await view.findByRole('heading',{name:'Another member’s home'})).toBeVisible();
  });

  it("opens the connected flexibility area from a direct resident route", async () => {
    useCommunityBackendFixture();seedCommunitySession('prosumer');renderApp('/app/community/flexibility');const view=await communityScreen();
    expect(await view.findByRole('heading',{name:'Flexibility'})).toBeInTheDocument();
    expect(await view.findByRole('heading',{name:'No flexible equipment at this home'})).toBeInTheDocument();
    expect(view.queryByRole('region',{name:'Flexibility calendar'})).not.toBeInTheDocument();
    await userEvent.click(view.getByRole('button',{name:'View equipment'}));
    expect(await view.findByRole('heading',{name:'Equipment'})).toBeInTheDocument();
  });

  it("explains why flexibility is unavailable for a resident without a site", async () => {
    const fixture=useCommunityBackendFixture();
    const resident=fixture.users.find(u=>u.id==='resident')!;
    resident.rec_memberships=[];resident.site_accesses=[];
    server.use(http.get('*/community-api/api/recs/',()=>HttpResponse.json([])),http.get('*/community-api/api/sites/',()=>HttpResponse.json([])));
    seedCommunitySession('prosumer');renderApp('/app/community/flexibility');const view=await communityScreen();
    expect(await view.findByRole('heading',{name:'Flexibility'})).toBeInTheDocument();
    expect(await view.findByRole('heading',{name:'No flexible equipment at this home'})).toBeInTheDocument();
    expect(view.queryByRole('region',{name:'Flexibility calendar'})).not.toBeInTheDocument();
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
      expect(await view.findByRole('heading',{name:'No flexible equipment at this home'})).toBeInTheDocument();
    }
  });
});
