import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ObservationSettings, useObservationPair } from "./ObservationPair";
import { runtimeRequest } from "../api/runtimeApi";

vi.mock("../api/runtimeApi", () => ({ runtimeRequest: vi.fn() }));
const call = vi.mocked(runtimeRequest);
const pair = {
  available: true,
  scope: "hq",
  choices: ["without_flex", "with_flex"],
  primary: "without_flex",
  shadow: "with_flex",
  revision: "a".repeat(64),
  restrictions: [],
};
afterEach(() => vi.resetAllMocks());

it("offers the connected-only candidate on the shadow lane only", async () => {
  const candidate = "connected_minimum_v1";
  call.mockResolvedValue({...pair, choices: [...pair.choices, candidate], shadow: candidate});
  const view = render(<Editor kind="controller" />);
  expect(await screen.findByLabelText("Algorithm")).toHaveValue("without_flex");
  expect(screen.queryByRole("option", {name: /connected vehicles/})).toBeNull();
  view.rerender(<Editor kind="controller_secondary" />);
  expect(await screen.findByLabelText("Shadow algorithm")).toHaveValue(candidate);
  expect(screen.getByRole("option", {name: /connected vehicles/})).toBeInTheDocument();
});
const saved = vi.fn();
it("keeps the two-arrival variant on the shadow lane and recognises the one-arrival primary", async () => {
  const one = "connected_reserve_one_v1";
  const two = "connected_reserve_two_v2";
  call.mockResolvedValue({...pair, choices: [...pair.choices, one, two], primary: one});
  const view = render(<Editor kind="controller"/>);
  expect(await screen.findByLabelText("Algorithm")).toHaveValue(one);
  expect(screen.queryByRole("option", {name: /two arrivals/})).toBeNull();
  view.rerender(<Editor kind="controller_secondary"/>);
  expect(screen.getByRole("option", {name: /two arrivals/})).toHaveValue(two);
});
function Editor({ kind }: { kind: "controller" | "controller_secondary" }) {
  const observation = useObservationPair("hq");
  return (
    <ObservationSettings
      kind={kind}
      observation={observation}
      onSaved={saved}
    />
  );
}

it("swaps reviewed roles in one observation-only request", async () => {
  call.mockResolvedValueOnce(pair).mockResolvedValue({
    ...pair,
    primary: "with_flex",
    shadow: "without_flex",
    revision: "b".repeat(64),
  });
  render(<Editor kind="controller" />);
  const primary = await screen.findByLabelText("Algorithm");
  fireEvent.change(primary, { target: { value: "with_flex" } });
  expect(
    screen.getByText(
      /Saving will move Boavista · without flexibility to secondary inference/,
    ),
  ).toBeVisible();
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() =>
    expect(call).toHaveBeenCalledWith(
      "/api/runtime/sites/hq/observation-policy?placement=cloud&role=pair",
      {
        method: "PUT",
        body: JSON.stringify({
          primary: "with_flex",
          shadow: "without_flex",
          expected_revision: pair.revision,
        }),
      },
    ),
  );
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
});
it("can turn off the shadow and never automatically retries a conflict", async () => {
  call
    .mockResolvedValueOnce(pair)
    .mockRejectedValueOnce(Error("Changed"))
    .mockResolvedValue({ ...pair, revision: "b".repeat(64) });
  render(<Editor kind="controller_secondary" />);
  fireEvent.change(await screen.findByLabelText("Shadow algorithm"), {
    target: { value: "" },
  });
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText(/Selection changed/);
  const writes = call.mock.calls.filter(([, init]) => init?.method === "PUT");
  expect(writes.length).toBe(1);
  expect(JSON.parse(String(writes[0][1]?.body)).shadow).toBe(null);
  expect((screen.getByText("Save") as HTMLButtonElement).disabled).toBe(true);
});
it("keeps the charger selector independent of the last simulation", async () => {
  call.mockResolvedValue({
    ...pair,
    restrictions: ["missing_phase_data"],
    last: { timestamp: new Date(Date.now() - 240000).toISOString() },
  });
  render(<Editor kind="controller" />);
  expect(await screen.findByLabelText("Algorithm")).toHaveValue("without_flex");
  expect(screen.getAllByRole("combobox")).toHaveLength(1);
  expect(screen.getAllByRole("option")).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  expect(
    screen.queryByText(
      /simulation|proposal|house deployment plan|phase readings|recent cycle/i,
    ),
  ).toBeNull();
});
