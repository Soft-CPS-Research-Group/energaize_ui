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
  expect(screen.getByText("Waiting for house telemetry")).toBeVisible();
  expect(screen.getByText("baseline · 1")).toBeVisible();
  await waitFor(() => expect(fetch.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1));
});

it("shows a flat recording selector with the saved policy and hides live choices on a replay site", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = new URL(url, "http://localhost").pathname;
    if (path.endsWith("/training-policies")) return Response.json([
      {id: "one", name: "House RBC", job: "House recording", device: "cpu"},
      {id: "two", name: "Community RBC", job: "House recording", device: "cpu"},
    ]);
    if (path.endsWith("/observation-policy")) return Response.json({
      instance_id: "replay", archive_only: true,
      selection: {choice: "one", name: "House RBC", backend: "CPU", last_frames: 11},
    });
    if (path.endsWith("/active-bundle")) return Response.json({instance_id: "replay", model_id: null});
    return Response.json(["native-live"]);
  }));
  render(<InferenceBundlePicker site="archive" placement="cloud" role="primary" instance="replay" machine="Server" state="Replay ready" />);
  await screen.findByText("House RBC · CPU");
  expect(screen.getByRole("combobox")).toHaveValue("training:one");
  expect(screen.queryByRole("option", {name: /native-live/})).toBeNull();
  expect(screen.getByRole("option", {name: "Community RBC"}).parentElement).toBe(screen.getByRole("combobox"));
});

it("shows the missing measurement for the selected observation policy", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = new URL(url, "http://localhost").pathname;
    if (path.endsWith("/observation-policy")) return Response.json({instance_id: "runner", selection: {
      choice: "one", name: "RBC", digest: "revision", backend: "cpu",
      status: "input_error", last_error: "Missing installation channel binding for site_load",
    }});
    if (path.endsWith("/active-bundle")) return Response.json({instance_id: "runner", model_id: "live"});
    return Response.json([]);
  }));
  render(<InferenceBundlePicker site="house" placement="local" role="primary" instance="runner" machine="Jetson" state="Running" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Missing installation channel binding for site_load");
  expect(screen.getByText("live")).toBeVisible();
});

it("refreshes a stale RBC choice without applying its replacement", async () => {
  let replaced = false;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, "http://localhost").pathname;
    if (path.endsWith("/training-policies")) return Response.json([
      {id: replaced ? "new-binding" : "old-binding", name: "Smart", device: "cpu", job: "run", revision: "1"},
    ]);
    if (path.endsWith("/active-bundle")) return Response.json({instance_id: "runner", model_id: "active-controller"});
    if (path.endsWith("/observation-policy")) {
      if (init?.method === "PUT") {
        replaced = true;
        expect(JSON.parse(String(init.body)).choice).toBe("old-binding");
        return Response.json({detail: "House mapping changed"}, {status: 409});
      }
      return Response.json({instance_id: "runner", selection: null});
    }
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetch);
  render(<InferenceBundlePicker site="house" placement="local" role="primary" instance="runner" machine="Server" state="Running" />);
  const label = {name: "Smart · Preview · run"};
  await waitFor(() => expect(screen.getByRole("option", label)).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Inference bundle"), {target: {value: "training:old-binding"}});
  await waitFor(() => expect(screen.getByRole("option", label)).toHaveValue("training:new-binding"));
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.getByText("None selected")).toBeVisible();
  expect(screen.getByText("active-controller")).toBeVisible();
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1);
});
