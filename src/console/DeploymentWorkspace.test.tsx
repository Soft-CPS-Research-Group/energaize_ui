import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { DeploymentWorkspace } from "./DeploymentWorkspace";
import {
  graphLayout,
  includedServices,
  placements,
  services,
  type DeploymentMap,
  type Draft,
  type Placement,
} from "./deploymentModel";
import { receivedForecasts, recent } from "./DeploymentFlow";
vi.mock("./PerceptaSetup", () => ({
  PerceptaSetup: ({ launchPlan }: { launchPlan?: { services?: { name: string }[] } }) => (
    <section aria-label="Collection setup">
      <p>Configure collection inputs</p>
      {launchPlan?.services?.map(({ name }) => <p key={name}>{name}</p>)}
    </section>
  ),
}));
vi.mock("./PerceptaMessages", () => ({
  PerceptaMessages: () => <p>House messages</p>,
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const data: DeploymentMap = {
  site_id: "house",
  revision: "r1",
  destinations: [
    {
      id: "cloud",
      name: "SoftCPS server",
      placement: "cloud",
      registered: true,
      check: { state: "not_checked" },
    },
    {
      id: "pi",
      name: "Raspberry · Leça",
      placement: "local",
      registered: true,
      check: { state: "not_checked" },
    },
  ],
  components: [
    {
      id: "percepta",
      name: "Percepta",
      kind: "percepta",
      destination_id: "pi",
      planned_destination_id: "pi",
      state: "not_deployed",
      planned: true,
      supported: true,
    },
    {
      id: "controller",
      name: "Inference",
      kind: "controller",
      destination_id: "cloud",
      planned_destination_id: "cloud",
      state: "not_deployed",
      planned: true,
      supported: true,
    },
    {
      id: "forecasting",
      name: "Forecasting",
      kind: "forecasting",
      destination_id: "cloud",
      planned_destination_id: "cloud",
      state: "not_deployed",
      planned: true,
      supported: false,
    },
  ],
  links: [],
  warnings: [],
};
const initial: Draft = {
  site_id: "house",
  revision: null,
  base_revision: "r1",
  current_base_revision: "r1",
  updated_at: null,
  stale: false,
  services: { percepta: "local", controller: "cloud", forecasting: "cloud" },
  connections: {},
  launch_available: false,
  blockers: ["Final service contracts are pending."],
};

function setup(map = data, draft = initial, fail = false, messages: unknown[] = [], policy:unknown={available:false}, forecasts?:unknown) {
  const calls = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, "http://localhost").pathname;
    const empty = {
      site_id: "house",
      messages: [],
      checked_at: new Date().toISOString(),
      available: false,
      lanes: [],
      ev_chargers: [],
      points: [],
    };
    if (path === "/access-api/api/health" || path === "/ai-training-api/health")
      return Response.json({ status: "ok" });
    if (path.endsWith("/messages")) return Response.json({...empty, available:true, messages});
    if (path.endsWith("/observation-policy")) return Response.json(policy);
    if (forecasts && path.endsWith("/forecasts/PR01/demand_power/series")) return Response.json(forecasts);
    if (path.endsWith("/model-catalog")) return Response.json([]);
    if (path.endsWith("/deployment-draft") && init?.method === "PUT") {
      if (fail)
        return new Response(
          JSON.stringify({ detail: "Another editor saved this draft" }),
          { status: 409 },
        );
      draft = {
        ...draft,
        ...JSON.parse(String(init.body)),
        revision: "updated",
      };
      return Response.json(draft);
    }
    return Response.json(
      path.endsWith("/deployment-view") || path.endsWith("/deployment-check")
        ? map
        : path.endsWith("/deployment-draft")
          ? draft
          : empty,
    );
  });
  vi.stubGlobal("fetch", calls);
  render(
    <DeploymentWorkspace
      siteId="house"
      siteName="RH01"
      communityName="LivingLab"
      navigate={() => {}}
    />,
  );
  return calls;
}
it("shows one map including all house services, and does not write on entry", async () => {
  const calls = setup();
  const host = await screen.findByRole("region", { name: "Raspberry · Leça" });
  for (const kind of ["Percepta", "Inference", "Fail-safe supervisor"])
    expect(
      within(host).getByRole("button", { name: new RegExp("^" + kind + " ·") }),
    ).toBeVisible();
  expect(screen.queryByText("Live services")).not.toBeInTheDocument();
  expect(screen.queryByText("Check machines")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Community ·/ }));
  expect(screen.getByRole("dialog")).toHaveTextContent("LivingLab");
  expect(calls.mock.calls.every(([, init]) => !init?.method)).toBe(true);
});
it("preserves saved placements and puts all services on a cloud-only site", () => {
  expect(placements(data, { ...initial, revision: "old" })).toEqual(
    initial.services,
  );
  const cloudOnly = { ...data, destinations: [data.destinations[0]] };
  expect(
    new Set(
      graphLayout(cloudOnly, { ...initial, revision: "old" }).nodes.map(
        (n) => n.destination,
      ),
    ),
  ).toEqual(new Set(["cloud"]));
});
it("keeps observed instances and distinguishes a pending move from a running service", () => {
  const c = {
    ...data.components[0],
    planned: false,
    state: "running",
    destination_id: "cloud",
  };
  const map = { ...data, components: [c] };
  expect(placements(map, initial).percepta).toBe("cloud");
  const node = graphLayout(map, { ...initial, revision: "saved" }).nodes.find(
    (n) => n.kind === "percepta",
  );
  expect(node).toMatchObject({
    destination: "pi",
    state: "Move pending",
    component: c,
  });
});
it("saves a move with automatic connections and the current revisions", async () => {
  const calls = setup();
  const card = await screen.findByRole("button", { name: /^Forecasting ·/ });
  fireEvent.keyDown(card, { key: "F10", shiftKey: true });
  fireEvent.change(screen.getByLabelText("Machine"), {
    target: { value: "local" },
  });
  await waitFor(() =>
    expect(
      within(
        screen.getByRole("region", { name: "Raspberry · Leça" }),
      ).getByRole("button", { name: /^Forecasting ·/ }),
    ).toBeVisible(),
  );
  const put = calls.mock.calls.find(([, init]) => init?.method === "PUT")!;
  expect(JSON.parse(String(put[1]?.body))).toMatchObject({
    included_services: services,
    services: { forecasting: "local" },
    connections: {},
    base_revision: "r1",
    expected_revision: null,
  });
});
it("reviews the primary inference and fail-safe by default for a new house", async () => {
  const draft: Draft = {
    ...initial,
    services: { ...initial.services, controller_secondary: "cloud", fail_safe: "cloud" },
    included_services: [],
  };
  const fetcher = setup(data, draft);
  fireEvent.click(await screen.findByRole("button", { name: /^Percepta ·/ }));
  const review = screen.getByRole("region", { name: "Collection setup" });
  expect(within(review).getByText("Percepta")).toBeVisible();
  expect(within(review).getByText("Primary inference")).toBeVisible();
  expect(within(review).getByText("Fail-safe supervisor")).toBeVisible();
  expect(within(review).queryByText("Secondary inference")).not.toBeInTheDocument();
  expect(fetcher.mock.calls.every(([, init]) => !init?.method)).toBe(true);

  const selected = ["percepta", "controller", "controller_secondary"] as const;
  expect(includedServices({ ...draft, revision: "saved", included_services: [...selected] })).toEqual(selected);
  expect(includedServices(initial)).toEqual(services);
});

it("edits the reserve and fail-safe independently and saves without launching services", async () => {
  const draft: Draft = {
    ...initial,
    revision: "plan-revision",
    fail_safe_mode: "observe",
    services: { ...initial.services, controller_secondary: "local", fail_safe: "cloud" },
    included_services: ["percepta", "controller", "controller_secondary"],
    inference_models: { controller: "primary-model" },
    connections: { broker: { mode: "manual", host: "archive.internal", port: 5672 } },
  };
  const map: DeploymentMap = {
    ...data,
    components: [
      ...data.components.filter(component => component.kind !== "controller"),
      { ...data.components[1], state: "starting" },
      {
        ...data.components[1], id: "reserve", kind: "controller_secondary",
        destination_id: "pi", planned_destination_id: "pi", state: "awaiting_algorithm",
        status_message: "The fallback package is missing on this machine.",
      },
    ],
  };
  const calls = setup(map, draft);
  const central = await screen.findByRole("region", { name: "SoftCPS server" });
  const local = screen.getByRole("region", { name: "Raspberry · Leça" });
  expect(within(central).getByRole("button", { name: "Primary inference · Starting" })).toBeVisible();
  const reserve = within(local).getByRole("button", { name: "Secondary inference · Awaiting algorithm" });
  expect(reserve).toHaveAttribute("data-service-tone", "warning");
  fireEvent.click(reserve);
  let dialog = screen.getByRole("dialog", { name: "Secondary inference" });
  expect(dialog).toHaveTextContent("The fallback package is missing on this machine.");
  expect(within(dialog).getByLabelText("Machine")).toHaveValue("local");
  fireEvent.change(within(dialog).getByLabelText("Machine"), { target: { value: "cloud" } });
  fireEvent.change(within(dialog).getByLabelText("Algorithm"), { target: { value: "reserve-model" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save to plan" }));
  await waitFor(() => expect(within(central).getByRole("button", { name: /^Secondary inference ·/ })).toBeVisible());
  await waitFor(() => expect(screen.queryByText("Saving house plan…")).not.toBeInTheDocument());
  fireEvent.click(within(central).getByRole("button", { name: "Fail-safe supervisor · Off" }));
  dialog = screen.getByRole("dialog", { name: "Fail-safe supervisor" });
  expect(within(dialog).queryByLabelText("Machine")).not.toBeInTheDocument();
  expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
  expect(within(dialog).getByRole("option", {name: "Enforce"})).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText("Mode"), { target: { value: "observe" } });
  await waitFor(() => expect(within(dialog).getByLabelText("Mode")).toHaveValue("observe"));
  const writes = calls.mock.calls.filter(([, init]) => init?.method === "PUT");
  expect(writes).toHaveLength(2);
  expect(JSON.parse(String(writes[1][1]?.body))).toMatchObject({
    services: { percepta: "local", controller: "cloud", controller_secondary: "cloud", fail_safe: "cloud" },
    fail_safe_mode: "observe",
    included_services: ["percepta", "controller", "controller_secondary", "fail_safe"],
    inference_models: { controller: "primary-model", controller_secondary: "reserve-model" },
    connections: draft.connections,
    expected_revision: "updated",
  });
  expect(calls.mock.calls.every(([, init]) => init?.method !== "POST")).toBe(true);
});
it("keeps the prior topology on a revision conflict", async () => {
  setup(data, initial, true);
  const card = await screen.findByRole("button", { name: /^Forecasting ·/ });
  fireEvent.contextMenu(card);
  fireEvent.change(screen.getByLabelText("Machine"), {
    target: { value: "local" },
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("Another editor");
  expect(
    within(screen.getByRole("region", { name: "SoftCPS server" })).getByRole(
      "button",
      { name: /^Forecasting ·/ },
    ),
  ).toBeVisible();
});
it("only checks the machine whose refresh button was pressed", async () => {
  const calls = setup();
  fireEvent.click(
    await screen.findByRole("button", { name: "Refresh Raspberry · Leça" }),
  );
  await waitFor(() =>
    expect(
      calls.mock.calls
        .filter(([, init]) => init?.method === "POST")
        .map(([url]) => url),
    ).toEqual([
      "/runtime-api/api/runtime/sites/house/deployment-check?host_id=pi",
    ]),
  );
});
it("exposes model selection, forecast settings and collection setup from the map", async () => {
  setup();
  fireEvent.click(await screen.findByRole("button", { name: /^Inference ·/ }));
  expect(screen.getByLabelText("Algorithm")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: /^Forecasting ·/ }));
  expect(
    screen.getByRole("region", { name: "House forecast plan" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: /^Percepta ·/ }));
  expect(screen.getByText("Configure collection inputs")).toBeVisible();
});
it("opens cycle, forecast, decision and archive evidence without exposing an address editor", async () => {
  setup();
  await screen.findByRole("heading", { name: "Deployment" });
  for (const [label, empty] of [
    [
      /Inference → Percepta/,
      "No recorded inference response in the latest cycles.",
    ],
    [/RabbitMQ → Percepta/, "No received forecasts in the latest cycles."],
    [/Telemetry → MongoDB/, "No recorded cycles for this house."],
  ] as const) {
    fireEvent.click(await screen.findByRole("button", { name: label }));
    expect(await screen.findByText(empty)).toBeVisible();
    expect(screen.queryByLabelText("Host or IP")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
  }
});
it("draws the telemetry archive only when it is the writer and preserves service placements", () => {
  for (let mask = 0; mask < 8; mask++) {
    const assigned = Object.fromEntries(
      services.map((s, i) => [s, mask & (1 << i) ? "local" : "cloud"]),
    ) as Record<(typeof services)[number], Placement>;
    for (const owner of ["runtime", "telemetry"]) {
      const layout = graphLayout(
        data,
        { ...initial, revision: "saved", services: assigned },
        owner,
      );
      expect(layout.edges.find((e) => e.id === "archive")?.target).toBe(
        owner === "telemetry" ? owner : undefined,
      );
      expect(layout.edges.find((e) => e.id === "write")?.source).toBe(
        owner === "telemetry" ? owner : undefined,
      );
      expect(
        layout.nodes.find((n) => n.kind === "supervisor")?.destination,
      ).toBe(layout.nodes.find((n) => n.kind === "percepta")?.destination);
      for (const node of layout.nodes) {
        const h = layout.hosts.find(
          (h) => h.destination.id === node.destination,
        )!;
        expect(node.x).toBeGreaterThan(h.x);
        expect(node.y + node.height).toBeLessThan(h.y + h.height);
      }
    }
  }
});
it("rejects stale evidence and generated forecasts", () => {
  const now = Date.now();
  const message = {
    id: "cycle",
    timestamp: new Date(now - 100000).toISOString(),
    truncated: false,
    payload: {
      entities: {
        forecast: {
          entity_type_id: "forecast_service",
          parameters: {
            solar: {
              generated: true,
              final_values: [{ value: 0, period_start: "a", period_end: "b" }],
            },
          },
        },
      },
    },
  };
  expect(recent(message, 15, now)).toBe(false);
  expect(receivedForecasts(message)).toEqual([]);
  message.payload.entities.forecast.parameters.solar.generated = false;
  expect(receivedForecasts(message)[0].intervals[0].value).toBe(0);
});

it("uses the available width and keeps the complete backend group inside the server", () => {
  const map = { ...data, destinations: [data.destinations[0]] };
  for (const width of [600, 960, 1440]) {
    const layout = graphLayout(map, initial, "telemetry", width);
    expect(layout.width).toBe(width);
    expect(layout.hosts[0].width).toBeGreaterThan(width - 10);
    const group = layout.group!;
    for (const kind of [
      "access",
      "community",
      "runtime",
      "telemetry",
      "flexibility",
      "training",
    ]) {
      const node = layout.nodes.find((n) => n.kind === kind)!;
      expect(node.x).toBeGreaterThan(group.x);
      expect(node.y + node.height).toBeLessThan(group.y + group.height);
    }
    expect(
      layout.edges
        .filter((e) => e.step)
        .map((e) => [e.step, e.source, e.target]),
    ).toEqual([
      [1, "sensors", "percepta"],
      [1, "broker", "percepta"],
      [2, "percepta", "controller"],
      [3, "controller", "percepta"],
      [4, "percepta", "supervisor"],
      [5, "supervisor", "percepta"],
      [6, "percepta", "actuators"],
    ]);
    expect(
      layout.terminals.every((t) => t.y + t.height < layout.hosts[0].y),
    ).toBe(true);
    expect(layout.edges.filter((e) => e.planned).map((e) => e.step)).toEqual([
      4, 5, 6,
    ]);
    expect(layout.nodes.find((n) => n.kind === "kpi")).toBeUndefined();
    expect(
      layout.edges.some((e) =>
        [e.source, e.target].some((k) =>
          ["access", "runtime", "training"].includes(k),
        ),
      ),
    ).toBe(false);
  }
});

it("uses platform health for the compact services and keeps unverified dispatch explicit", async () => {
  setup();
  const training = await screen.findByRole("button", {
    name: /^AI Training ·/,
  });
  await waitFor(() =>
    expect(training).toHaveAttribute("title", "Service available"),
  );
  expect(
    screen.getByRole("button", { name: /^Access Control ·/ }),
  ).toHaveAttribute("data-active", "true");
  fireEvent.click(screen.getByRole("button", { name: /Percepta → Actuators/ }));
  expect(screen.getByText(/No device dispatch is confirmed/)).toBeVisible();
});

it("previews the control sequence for a house without inference and sends no operations", async()=>{
  const calls=setup();
  fireEvent.click(await screen.findByRole("button",{name:/Inference → Percepta/}));
  fireEvent.click(await screen.findByRole("button",{name:"Preview example"}));
  const preview=screen.getByRole("region",{name:"Simulated control cycle"});
  for(const name of ["2 · Cycle","3 · Proposal","4 · Review","5 · Verdict","6 · Command"]){
    fireEvent.click(within(preview).getByRole("button",{name}));
    expect(within(preview).getByRole("button",{name})).toHaveAttribute("aria-current","step");
  }
  expect(within(preview).getByText("Simulated only")).toBeVisible();
  expect(calls.mock.calls.filter(([,init])=>init?.method && init.method!=="GET")).toHaveLength(0);
});

it("keeps the controls on their assigned machines and routes every placement orthogonally", () => {
  const controls = ["percepta", "controller", "controller_secondary", "fail_safe"] as const;
  for (let mask = 0; mask < 32; mask++) {
    const assigned: Draft["services"] = {
      ...initial.services, controller_secondary: "cloud", fail_safe: "cloud",
    };
    controls.forEach((kind, index) => {
      assigned[kind] = mask & (1 << index) ? "local" : "cloud";
    });
    assigned.forecasting = mask & 16 ? "local" : "cloud";
    const layout = graphLayout(data, {
      ...initial, revision: "saved", services: assigned,
      included_services: [...controls, "forecasting"],
    }, "telemetry", 1370);
    const find = (kind: string) => layout.nodes.find((node) => node.kind === kind)!;
    const [primary, secondary, percepta, failSafe] = [
      find("controller"), find("controller_secondary"), find("percepta"), find("fail_safe"),
    ];
    const [server, gateway] = layout.hosts;
    expect(server.destination.id).toBe("cloud");
    expect(gateway.destination.id).toBe("pi");
    expect(server.x + server.width).toBeLessThan(gateway.x);
    expect(server.y).toBe(gateway.y);
    expect(gateway.width).toBeGreaterThan(500);
    expect(percepta.y).toBe(failSafe.y);
    expect(failSafe.destination).toBe(assigned.fail_safe === "local" ? "pi" : "cloud");
    if (assigned.percepta === "local") {
      const center = (n: { x: number; width: number }) => n.x + n.width / 2;
      const [sensors, actuators] = layout.terminals;
      expect((center(sensors) + center(actuators)) / 2).toBeCloseTo(center(percepta));
      expect(center(percepta)).toBeCloseTo(center(gateway));
      const broker = find("broker");
      for (const id of ["delivery", "cycles"]) {
        const edge = layout.edges.find(e => e.id === id)!;
        const points = edge.path.slice(2).split(" L ").map(point => point.split(" ").map(Number));
        expect(points).toHaveLength(3);
        const [x, y] = id === "delivery" ? points[0] : points[2];
        expect(x).toBeCloseTo(broker.x + broker.width);
        expect(y).toBeGreaterThan(broker.y);
        expect(y).toBeLessThan(broker.y + broker.height);
      }
      if (failSafe.destination === gateway.destination.id) {
        if (assigned.forecasting === "cloud") expect(broker.y - percepta.y).toBeLessThan(percepta.height);
        const localRunners = [primary, secondary].filter(n => n.destination === gateway.destination.id);
        if (localRunners.length) expect(localRunners[0].y).toBe(percepta.y);
        for (const n of localRunners) expect(n.x + n.width).toBeLessThan(percepta.x);
      }
    }
    if (primary.destination === secondary.destination) {
      expect(primary.x).toBe(secondary.x);
      expect(primary.y + primary.height).toBeLessThan(secondary.y);
    }
    if (percepta.destination === failSafe.destination) {
      expect(percepta.x + percepta.width).toBeLessThan(failSafe.x);
    }
    for (const terminal of layout.terminals) {
      expect(terminal.y + terminal.height).toBeLessThan(percepta.y);
    }
    for (const edge of layout.edges) {
      const points = edge.path.slice(2).split(" L ").map(point => point.split(" ").map(Number));
      expect(points.length).toBeGreaterThanOrEqual(2);
      points.slice(1).forEach(([x, y], i) => {
        const [px, py] = points[i];
        expect(x === px || y === py, edge.id).toBe(true);
        if (!edge.step && edge.id !== "cycles" && edge.id !== "delivery") return;
        for (const n of layout.nodes) {
          const crosses = x === px
            ? x > n.x && x < n.x + n.width && Math.min(y, py) < n.y + n.height && Math.max(y, py) > n.y
            : y > n.y && y < n.y + n.height && Math.min(x, px) < n.x + n.width && Math.max(x, px) > n.x;
          expect(crosses, `${mask} ${edge.id} goes through ${n.kind}`).toBe(false);
        }
      });
    }
    for (const node of layout.nodes) {
      const host = layout.hosts.find(({ destination }) => destination.id === node.destination)!;
      expect(node.x).toBeGreaterThan(host.x);
      expect(node.x + node.width).toBeLessThan(host.x + host.width);
      expect(node.y + node.height).toBeLessThan(host.y + host.height);
    }
  }
});

it("shows the reserve's planned cycle and proposal alongside the infrastructure connections", async () => {
  const draft: Draft = {
    ...initial,
    revision: "reviewed",
    services: { percepta: "cloud", controller: "cloud", forecasting: "cloud", controller_secondary: "cloud", fail_safe: "cloud" },
    included_services: ["percepta", "controller", "controller_secondary", "fail_safe", "forecasting"],
  };
  const cloudMap = {
    ...data, destinations: [data.destinations[0]],
    components: [...data.components, {
      ...data.components[1], id: "fail-safe", kind: "fail_safe", state: "awaiting_configuration",
    }],
  };
  const layout = graphLayout(cloudMap, draft, "telemetry", 1200);
  const secondary = layout.nodes.find(node => node.kind === "controller_secondary")!;
  const primary = layout.nodes.find(node => node.kind === "controller")!;
  const collector = layout.nodes.find(node => node.kind === "percepta")!;
  const failSafe = layout.nodes.find(node => node.kind === "fail_safe")!;
  expect(primary.x).toBe(secondary.x);
  expect(primary.y + primary.height).toBeLessThan(secondary.y);
  expect(primary.x + primary.width).toBeLessThan(collector.x);
  expect(collector.x + collector.width).toBeLessThan(failSafe.x);
  expect(layout.edges.filter(edge => edge.step === 2.1 || edge.step === 3.1)).toMatchObject([
    { source: collector.id, target: secondary.id, planned: true, step: 2.1 },
    { source: secondary.id, target: collector.id, planned: true, step: 3.1 },
  ]);
  expect(graphLayout(cloudMap, {
    ...draft,
    included_services: draft.included_services!.filter(service => service !== "controller_secondary"),
  }).edges.some(edge => edge.step === 2.1 || edge.step === 3.1)).toBe(false);

  setup(cloudMap, draft);
  const reserveCycle = await screen.findByRole("button", { name: /Percepta → Secondary inference · 2.1 · Cycle/ });
  expect(screen.getByRole("button", { name: "Fail-safe supervisor · Awaiting configuration" })).toBeVisible();
  expect(reserveCycle).toHaveAttribute("title", "Planned · no execution recorded");
  expect(screen.getByRole("button", { name: /Secondary inference → Percepta · 3.1 · Proposal/ })).toBeVisible();
  fireEvent.click(reserveCycle);
  expect(screen.getByRole("dialog")).toHaveTextContent("Planned connection");
  expect(screen.queryByText("No recorded inference response in the latest cycles.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  const mapView = screen.getByRole("region", { name: "Deployment" });
  expect(within(mapView).getByRole("button", { name: /RabbitMQ → Percepta/ })).toBeVisible();
  expect(mapView.querySelector('svg path[data-route="delivery"]')).toBeInTheDocument();
  expect(mapView.querySelector('svg path[data-route="archive"]')).toBeInTheDocument();
});

it("opens the last observed allocation while the next minute is still settling", async () => {
  const timestamp = new Date(Date.now() - 92_000).toISOString();
  const route = {
    timestamp, mode: "observe", allocation_only:true, physical_validation:false,
    dispatch_authorized:false, dispatched:false, selected:"primary",
    native_minute:{outlets:19, occupied:0, measured_kw:0, solar_kw:0},
    primary:{state:"proposed", allocation_kw:36.8}, shadow:{state:"disabled"},
    fail_safe:{state:"evaluated", verified:true, outcome:"passed"},
  };
  const old = {timestamp, id:"prior", payload:{},truncated:false};
  setup(data, initial, false, [
    {...old, id:"current", timestamp:new Date(Date.now()-32_000).toISOString()},
    {...old, calculations:{observation_route:route}},
  ]);
  fireEvent.click(await screen.findByRole("button", {name:/^Inference → Percepta · 3 · Proposal/}));
  const compare = await screen.findByRole("button",{name:"Compare proposals"});
  expect(screen.getByText("No dispatch")).toBeInTheDocument();
  expect(screen.queryByText("No recorded inference response in the latest cycles.")).toBeNull();
  expect(screen.queryByText("Preview example")).toBeNull();
  fireEvent.click(compare);
  expect(await screen.findByText("House messages")).toBeInTheDocument();
});

it("shows the missing battery input on the matching proposal cycle", async () => {
  const timestamp = new Date(Date.now() - 70_000).toISOString();
  const route = {
    timestamp, mode: "observe", physical_validation:false, dispatched:false,
    dispatch_authorized:false, actions:[], selected:null, projection:null,
    input_issue:"missing_battery_state_of_charge",
    primary:{state:"invalid_or_stale_inputs"}, shadow:{state:"invalid_or_stale_inputs"},
    fail_safe:{state:"no_proposal",preview:[]},
  };
  setup(data, initial, false, [
    {timestamp,id:"battery",payload:{},truncated:false,calculations:{observation_route:route}},
  ]);
  fireEvent.click(await screen.findByRole("button",{name:/^Inference → Percepta · 3 · Proposal/}));
  expect(await screen.findByText("Battery state of charge missing")).toBeVisible();
  expect(screen.queryByText("No recorded inference response in the latest cycles.")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"View cycle"}));
  expect(await screen.findByText("House messages")).toBeVisible();
});

it("keeps the two algorithm selectors separate from the single fail-safe mode", async () => {
  const draft:Draft={...initial,revision:"saved",fail_safe_mode:"observe",fail_safe_enforce_allowed:false,
    services:{...initial.services,controller_secondary:"cloud",fail_safe:"cloud"},
    included_services:["percepta","controller","controller_secondary","fail_safe"]};
  const policy={available:true,scope:"battery",primary:"self_consumption",shadow:"forecast_balance",
    revision:"a".repeat(64),choices:["self_consumption","forecast_balance","peak_shaving"],restrictions:[],
    last:{timestamp:new Date().toISOString(),mode:"observe",physical_validation:false,dispatched:false,
      dispatch_authorized:false,selected:"primary",primary:{state:"proposed",proposal:[{value:-1.1}]},
      shadow:{state:"proposed",proposal:[{value:-0.8}]},fail_safe:{state:"passed",preview:[{value:-1.1}]}}};
  const map={...data,components:[...data.components,{
    ...data.components[1],id:"guard",kind:"fail_safe",planned:false,
    state:"awaiting_configuration",health:"unhealthy",
  }]};
  const calls=setup(map,draft,false,[],policy);
  const primary=await screen.findByRole("button",{name:"Primary inference · Self-consumption"});
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByText(/Observation only|Save comparison/)).not.toBeInTheDocument();
  fireEvent.click(primary);
  const checkDialog=(name:string)=>{
    const dialog=screen.getByRole("dialog",{name});
    expect(within(dialog).getAllByRole("combobox")).toHaveLength(1);
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
    expect(dialog).not.toHaveTextContent(/kW|House deployment plan|Only this proposal|Last simulation|Battery power|Awaiting configuration|Machine|Save to plan/i);
    return within(dialog);
  };
  const main=checkDialog("Primary inference");
  expect(main.getByRole("combobox",{name:"Algorithm"})).toHaveValue("self_consumption");
  expect(main.getAllByRole("option")).toHaveLength(3);
  fireEvent.change(main.getByLabelText("Algorithm"),{target:{value:"peak_shaving"}});
  expect(main.getByRole("button",{name:"Save"})).toBeEnabled();
  fireEvent.click(main.getByRole("button",{name:"Close"}));
  fireEvent.click(screen.getByRole("button",{name:"Secondary inference · Forecast balance"}));
  const secondary=checkDialog("Secondary inference");
  expect(secondary.getByRole("combobox",{name:"Shadow algorithm"})).toHaveValue("forecast_balance");
  expect(secondary.getByRole("option",{name:"Off"})).toBeInTheDocument();
  expect(secondary.queryByRole("option",{name:"Self-consumption"})).toBeNull();
  expect(secondary.getByRole("button",{name:"Save"})).toBeDisabled();
  fireEvent.click(secondary.getByRole("button",{name:"Close"}));
  expect(calls.mock.calls.every(([url,init])=>!url.includes("/model-catalog") && !init?.method)).toBe(true);
  const guard=screen.getByRole("button",{name:"Fail-safe supervisor · Observe"});
  expect(guard).toHaveAttribute("data-service-tone","warning");
  fireEvent.click(guard);
  const panel=checkDialog("Fail-safe supervisor");
  const mode=panel.getByRole("combobox",{name:"Mode"});
  expect(mode).toHaveValue("observe");
  expect(panel.getAllByRole("option").map(o=>o.textContent)).toEqual(["Off","Observe","Enforce"]);
  expect(panel.getByRole("option",{name:"Enforce"})).toBeDisabled();
  expect(panel.getAllByRole("button")).toHaveLength(1);
  fireEvent.change(mode,{target:{value:"enforce"}});
  expect(calls.mock.calls.every(([,init])=>!init?.method)).toBe(true);
  fireEvent.change(mode,{target:{value:"off"}});
  await waitFor(()=>expect(mode).toHaveValue("off"));
  const writes=calls.mock.calls.filter(([,init])=>init?.method);
  expect(writes).toHaveLength(1);
  expect(writes[0][0]).toMatch(/deployment-draft$/);
  expect(writes[0][1]?.method).toBe("PUT");
  expect(JSON.parse(String(writes[0][1]?.body))).toMatchObject({
    fail_safe_mode:"off",included_services:draft.included_services,services:draft.services,expected_revision:"saved",
  });
  expect(screen.getByRole("button",{name:"Fail-safe supervisor · Off"})).toBeVisible();
});

it("shows a recent shared forecast between publications without including the Predictor in a launch", async () => {
  const draft:Draft={...initial,revision:"saved",fail_safe_mode:"observe",
    services:{...initial.services,controller_secondary:"cloud",fail_safe:"cloud"},
    included_services:["percepta","controller","controller_secondary","fail_safe"]};
  const now=Date.now(), timestamp=new Date(now).toISOString();
  const start=Math.floor(now/900000)*900000;
  const target=new Date(start).toISOString(),published=new Date(Math.min(now,start+60000)).toISOString();
  const policy={available:true,primary:"self_consumption",shadow:"forecast_balance",
    revision:"a".repeat(64),choices:["self_consumption","forecast_balance"],last:{
      timestamp,mode:"observe",dispatched:false,dispatch_authorized:false,physical_validation:false,
      primary:{state:"proposed"},shadow:{state:"proposed"},forecast:{published,target,net_kw:0},
    }};
  const calls=setup(data,draft,false,[{timestamp,id:timestamp,truncated:false,payload:{}}],policy);
  const card=await screen.findByRole("button",{name:"Forecasting · Forecasts received"});
  expect(card).toHaveAttribute("data-active","true");
  for (const name of [/Forecasting → RabbitMQ/, /RabbitMQ → Percepta/])
    expect(screen.getByRole("button",{name})).toHaveClass("observed");
  expect(calls.mock.calls.every(([url,init])=>!url.includes("/forecasts/") && !init?.method)).toBe(true);
});

it("keeps a shared forecast inactive when there is no receipt or real prediction", async()=>{
  const draft: Draft={...initial,revision:"saved",fail_safe_mode:"off",
    services:{...initial.services,controller_secondary:"cloud",fail_safe:"cloud"},
    included_services:["percepta","controller"]};
  const policy={available:true,primary:"without_flex",shadow:"with_flex",revision:"a".repeat(64),
    choices:["without_flex","with_flex"]};
  const calls=setup(data,draft,false,[{timestamp:new Date().toISOString(),id:"live",truncated:false,payload:{}}],policy);
  expect(await screen.findByRole("button",{name:"Forecasting · No recent forecast"})).toHaveAttribute("data-active","false");
  fireEvent.click(screen.getByRole("button",{name:"Fail-safe supervisor · Off"}));
  expect(screen.getByRole("combobox",{name:"Mode"})).toHaveValue("off");
  expect(calls.mock.calls.every(([,init])=>!init?.method)).toBe(true);
});

it.each(["hq", "sm"])("uses archived forecasts between publications and distinguishes the isolated supervisor at %s", async scope => {
  const draft: Draft={...initial,revision:"saved",fail_safe_mode:"off",
    services:{...initial.services,controller_secondary:"cloud",fail_safe:"cloud"},
    included_services:["percepta","controller"]};
  const now=Date.now(), timestamp=new Date(now).toISOString();
  const policy={available:true,scope,primary:"without_flex",shadow:"with_flex",revision:"a".repeat(64),
    choices:["without_flex","with_flex"],last:{
      timestamp,mode:"observe",dispatched:false,dispatch_authorized:false,physical_validation:false,
      primary:{state:"proposed"},shadow:{state:"proposed"},
      enforce_rehearsal:{state:"validated",mode:"enforce",sent:false,physical_ready:false,dispatch_authorized:false},
    }};
  const issued_at=new Date(now-13*60000).toISOString();
  const entities={PR01:{entity_type_id:"forecast_service",parameters:{
    demand_power:{parameter_type_id:"power_consumption_prediction",measurement_unit:"kW",generated:true,final_values:[]},
  }}};
  const vintages=[{issued_at,unit:"kW",quality:"available",generated:false,
    intervals:[{period_start:issued_at,period_end:new Date(now+120000).toISOString(),value:0}]}];
  const calls=setup(data,draft,false,[{timestamp,id:"live",truncated:false,payload:{entities}}],policy,
    {site_id:"house",source_status:"linked",vintages});
  expect(await screen.findByRole("button",{name:"Forecasting · Forecasts received"})).toHaveAttribute("data-active","true");
  fireEvent.click(screen.getByRole("button",{name:"Fail-safe supervisor · Enforce (simulation) · Off (physical)"}));
  expect(screen.getByRole("combobox",{name:"Physical mode"})).toHaveValue("off");
  expect(screen.getByRole("option",{name:"Enforce"})).toBeDisabled();
  expect(calls.mock.calls.every(([,init])=>!init?.method)).toBe(true);
});
