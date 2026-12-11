import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { trainingRequest } from "../../api/trainingContext";
import { ResourceFolders, ResourceFolderSelect, useResourceFolders } from "./ResourceFolders";

vi.mock("../../api/trainingContext", () => ({
  TRAINING_ENABLED: true,
  trainingScopeUrl: (path: string) => path,
  trainingRequest: vi.fn(),
}));
vi.mock("../../contexts/TrainingWorkspaceContext", () => ({
  useTrainingWorkspace: () => ({ workspace: { actions: ["manage"] } }),
}));

function DatasetFolders() {
  const state = useResourceFolders("dataset");
  return <>
    <ResourceFolders state={state} />
    {state.visible("winter") && <section aria-label="Dataset winter"><ResourceFolderSelect state={state} name="winter" /></section>}
  </>;
}

it("offers folder creation first and shows assignments only for actual folders", async () => {
  const user = userEvent.setup();
  let created = false;
  let folderId: string | null = null;
  const request = vi.mocked(trainingRequest);
  request.mockImplementation(async (path, init) => {
    if (path === "/folders" && init?.method === "POST") {
      created = true;
      return {} as never;
    }
    if (path === "/folders?kind=dataset") return (created ? [{ id: "archive", name: "Winter runs" }] : []) as never;
    if (path.startsWith("/resources?")) return [{ id: "data-one", name: "winter", folder_id: folderId }] as never;
    if (path === "/resources/data-one/folder") {
      folderId = JSON.parse(String(init?.body)).folder_id;
      return {} as never;
    }
    throw new Error(`Unexpected request for ${path}`);
  });
  render(<QueryClientProvider client={new QueryClient()}><DatasetFolders /></QueryClientProvider>);

  const toolbar = within(screen.getByRole("region", { name: "Resource folders" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith("/folders?kind=dataset"));
  expect(toolbar.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Folder for winter")).not.toBeInTheDocument();
  expect(request.mock.calls.some(([path]) => path.startsWith("/resources?"))).toBe(false);

  await user.click(toolbar.getByRole("button", { name: "New folder" }));
  await user.type(toolbar.getByRole("textbox", { name: "Folder name" }), "Winter runs");
  await user.click(toolbar.getByRole("button", { name: "Create folder" }));
  const assignment = await screen.findByLabelText("Folder for winter");
  expect(screen.queryByRole("option", { name: "General" })).not.toBeInTheDocument();
  await user.selectOptions(assignment, "archive");
  await waitFor(() => expect(assignment).toHaveValue("archive"));
  await user.selectOptions(toolbar.getByRole("combobox"), "archive");
  expect(screen.getByRole("region", { name: "Dataset winter" })).toBeInTheDocument();
  await user.selectOptions(assignment, "");
  await waitFor(() => expect(screen.queryByRole("region", { name: "Dataset winter" })).not.toBeInTheDocument());
});
