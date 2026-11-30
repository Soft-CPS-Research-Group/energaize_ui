import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InferenceBundlePicker } from "./InferenceBundlePicker";

afterEach(() => vi.unstubAllGlobals());

it("shows both selections independently and delivers the training choice to the observed fallback", async () => {
  let chosen = false;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, "http://localhost");
    if (path.pathname.endsWith("/model-catalog")) return Response.json(["baseline"]);
    expect(path.searchParams.get("role")).toBe("fallback");
    if (path.pathname.endsWith("/active-bundle")) return Response.json({
      instance_id: "runner", model_id: "baseline", bundle_revision: "1", activation_id: "current",
    });
    if (path.pathname.endsWith("/training-policies")) return Response.json([
      {id: "typed", name: "TI-MARL V2", device: "cpu", job: "job-1", revision: "1"},
    ]);
    if (init?.method === "PUT") {
      expect(JSON.parse(String(init.body))).toEqual({instance_id: "runner", previous: null, choice: "typed"});
      chosen = true;
    }
    return Response.json({instance_id: "runner", selection: chosen
      ? {name: "TI-MARL V2", choice: "typed", digest: "revision", backend: "torch_cpu"} : null});
  });
  vi.stubGlobal("fetch", fetch);
  render(<InferenceBundlePicker site="house" placement="local" role="fallback" instance="runner" machine="Jetson" state="Running" />);
  const select = await screen.findByLabelText("Inference bundle");
  await screen.findByText("baseline · 1");
  expect(chosen).toBe(false);
  fireEvent.change(select, {target: {value: "training:typed"}});
  await screen.findByText("TI-MARL V2 · torch_cpu");
  expect(screen.getByText("Waiting for recorded frames")).toBeVisible();
  expect(screen.getByText("baseline · 1")).toBeVisible();
  await waitFor(() => expect(fetch.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1));
});
