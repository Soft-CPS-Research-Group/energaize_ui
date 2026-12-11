import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TestAccountPicker } from "./TestAccountPicker";
import type { TestAccount, TestAccountContext } from "../../api/testAccounts";

const home: TestAccountContext = {
  role: "prosumer",
  community_id: "rec",
  community_name: "DEMFLEX Operacional",
  site_id: "home",
  site_name: "RH38",
  equipment_count: 1,
};
const resident: TestAccount = {
  id: "resident",
  email: "resident@example.com",
  name: "Existing resident",
  contexts: [home,
    { ...home, site_id: "other-home", site_name: "RH39" },
    { ...home, community_id: "testing", community_name: "Testing", site_id: "office", site_name: "RH42" },
  ],
};
const manager: TestAccount = {
  id: "manager",
  email: "rec@energaize.io",
  name: "REC Manager",
  contexts: [
    { ...home, role: "rec_manager", site_id: null, site_name: null },
    { ...home, role: "rec_manager", community_id: "testing", community_name: "Testing", site_id: null, site_name: null },
  ],
};
const rows: TestAccount[] = [resident, manager, {
  id: "predictor",
  email: "predictor@example.com",
  name: "Predictor",
  contexts: [{
    role: "predictor", site_id: null, site_name: null,
    community_id: null, community_name: null, equipment_count: 0,
  }],
}];
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetcher = vi.fn(async () => new Response(JSON.stringify({ accounts: rows })));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("opens with one REC Manager account covering all communities", async () => {
  const select = vi.fn();
  const user = userEvent.setup();
  render(<TestAccountPicker onSelect={select} />);
  expect(within(screen.getByRole("group", { name: "Profiles" })).getAllByRole("button")
    .map(button => button.textContent)).toEqual(["REC Managers", "Consumers", "Other profiles"]);
  const entries = await screen.findAllByRole("button", { name: /REC Manager.*All communities/ });
  expect(entries).toHaveLength(1);
  await user.click(entries[0]);
  expect(select).toHaveBeenCalledWith({ account: manager, context: {
    ...manager.contexts[0], community_id: null, community_name: null,
  } });
  expect(fetcher).toHaveBeenCalledWith(
    "/community-api/api/identity/test-accounts",
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
});

it("accepts a DEMFLEX home code and excludes otherwise matching Testing homes", async () => {
  const select = vi.fn();
  const user = userEvent.setup();
  render(<TestAccountPicker onSelect={select} />);
  await user.click(screen.getByRole("button", { name: "Consumers" }));
  expect(await screen.findByRole("heading", { name: "DEMFLEX homes" })).toBeVisible();
  expect(screen.getByText(/same password/)).toBeVisible();
  expect(screen.queryByText("Existing resident")).not.toBeInTheDocument();
  const input = screen.getByRole("textbox", { name: "Home code" });
  await user.type(input, "rh42");
  expect(screen.getByRole("button", { name: "Use home" })).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("No DEMFLEX demo home");
  await user.clear(input);
  await user.type(input, "rh 38{Enter}");
  expect(select).toHaveBeenCalledWith({ account: resident, context: home });
});

it("keeps other profiles searchable", async () => {
  const user = userEvent.setup();
  render(<TestAccountPicker onSelect={() => {}} />);
  await user.click(screen.getByRole("button", { name: "Other profiles" }));
  expect(await screen.findByRole("heading", { name: "predictor" })).toBeVisible();
  await user.type(screen.getByRole("searchbox"), "unknown");
  expect(screen.getByText("No matching accounts.")).toBeVisible();
});

it("allows retry after a failed directory read", async () => {
  const user = userEvent.setup();
  fetcher.mockResolvedValueOnce(new Response("{}", { status: 503 }));
  render(<TestAccountPicker onSelect={() => {}} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: /REC Manager.*All communities/ })).toBeVisible();
});

it("aborts a directory read when the picker closes", async () => {
  fetcher.mockImplementation(() => new Promise(() => {}));
  const view = render(<TestAccountPicker onSelect={() => {}} />);
  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  const signal = fetcher.mock.calls[0][1].signal;
  view.unmount();
  expect(signal.aborted).toBe(true);
});
