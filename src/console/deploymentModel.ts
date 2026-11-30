export type InferenceService = "controller" | "controller_secondary";
export type Service = "percepta" | InferenceService | "forecasting" | "fail_safe";
export type Placement = "cloud" | "local";
export type ServicePlacements = Record<"percepta" | "controller" | "forecasting", Placement> &
  Partial<Record<"controller_secondary" | "fail_safe", Placement>>;
export type ConnectionId = "inference" | "forecasting" | "broker" | "mongo";
export interface Check {
  state: string;
  checked_at?: string | null;
  architecture?: string | null;
  memory_bytes?: number | null;
  message?: string | null;
}
export interface Destination {
  id: string;
  name: string;
  placement: string;
  registered: boolean;
  selectable_inference_device?: boolean;
  check: Check;
}
export interface Component {
  id: string;
  name: string;
  kind: string;
  destination_id: string;
  planned_destination_id: string;
  state: string;
  status_message?: string | null;
  health?: string | null;
  instance_id?: string | null;
  container_id?: string | null;
  managed?: boolean;
  image?: string | null;
  planned: boolean;
  supported: boolean;
  inference_model?: string | null;
}
export interface Link {
  id: string;
  source: string;
  target: string;
  label: string;
  endpoint?: string | null;
  port?: number | null;
  state: string;
  message: string;
}
export interface DeploymentMap {
  site_id: string;
  revision: string | null;
  destinations: Destination[];
  components: Component[];
  links: Link[];
  warnings: string[];
}
export interface Connection {
  mode: "automatic" | "manual";
  host?: string | null;
  port?: number | null;
}
export type FailSafeMode = "observe" | "off" | "enforce";
export interface Draft {
  fail_safe_mode?: FailSafeMode;
  fail_safe_enforce_allowed?: boolean;
  site_id: string;
  revision: string | null;
  base_revision: string | null;
  current_base_revision: string | null;
  updated_at: string | null;
  stale: boolean;
  services: ServicePlacements;
  included_services?: Service[];
  connections: Partial<Record<ConnectionId, Connection>>;
  launch_available: boolean;
  percepta_host_id?: string | null;
  blockers: string[];
  inference_device?: "cpu" | "gpu" | null;
  secondary_inference_device?: "cpu" | "gpu" | null;
  inference_models?: Partial<Record<InferenceService, string>> | null;
  inference_binding?: {
    model_id: string;
    instance_id: string;
    target_host_id: string;
    source_host_id: string;
  } | null;
}
export const services: Service[] = ["percepta", "controller", "forecasting"];
const firstHouseLaunch: Service[] = ["percepta", "controller", "fail_safe"];
export const supportsHousePlan = (draft: Draft) =>
  !!(draft.services.controller_secondary || draft.services.fail_safe);
export const servicesForDraft = (draft: Draft): Service[] =>
  supportsHousePlan(draft) ? [...services, "controller_secondary", "fail_safe"] : services;
export const includedServices = (draft: Draft) => {
  if (supportsHousePlan(draft) && !draft.revision && !draft.included_services?.length) return firstHouseLaunch;
  return draft.included_services ?? services;
};
export const names: Record<string, string> = {
  supervisor: "Fail-safe supervisor",
  fail_safe: "Fail-safe supervisor",
  percepta: "Percepta",
  controller: "Inference",
  controller_secondary: "Secondary inference",
  forecasting: "Forecasting",
  backend: "Platform backends",
  broker: "RabbitMQ",
  community: "Community",
  telemetry: "Telemetry",
  access: "Access Control",
  flexibility: "Flexibility",
  training: "AI Training",
  runtime: "Runtime",
  mongo: "MongoDB",
  sensors: "Sensors & meters",
  actuators: "Actuators",
};
export const serviceName = (kind: Service, extended: boolean) =>
  kind === "controller" && extended ? "Primary inference" : names[kind];
export const sharedServices: Record<
  string,
  { role: string; description: string }
> = {
  access: {
    role: "Roles & permissions",
    description: "Access Control manages platform access and permissions.",
  },
  flexibility: {
    role: "EV predictor & policies",
    description:
      "Flexibility manages flexibility policies and requests, including EV availability. Consumption and solar forecasts use the separate Forecasting service.",
  },
  training: {
    role: "Models & training runs",
    description: "AI Training manages algorithm preparation and training runs.",
  },
  community: {
    role: "House directory",
    description:
      "The Community API supplies the sites in the energy community to Forecasting so it can resolve the house’s site ID.",
  },
  telemetry: {
    role: "Cycle archive & history",
    description:
      "Telemetry consumes each house’s RabbitMQ archive queue, writes the cycles to MongoDB and serves derived consumption and solar generation series through its HTTP API.",
  },
  runtime: {
    role: "Deployment",
    description:
      "Runtime registers machines, deploys and monitors containers, and applies or rolls back their configuration.",
  },
  broker: {
    role: "AMQP broker",
    description:
      "RabbitMQ routes published cycles to the archive consumer and house forecasts to Percepta through separate exchanges and queues.",
  },
  mongo: {
    role: "Cycle storage",
    description:
      "The house collection stores one document per cycle. Telemetry uses these records to build the historical series.",
  },
};
export const backendKinds = [
  "community",
  "telemetry",
  "runtime",
  "access",
  "flexibility",
  "training",
  "mongo",
];
export const supportingKinds = ["access", "training", "runtime"];
export const stateName = (state: string) =>
  ({
    online: "Online at last check",
    unreachable: "Unreachable at last check",
    needs_setup: "Setup required",
    not_checked: "Not checked",
    not_registered: "Not registered",
    running: "Running",
    exited: "Stopped",
    not_deployed: "Not deployed",
    created: "Created",
    missing: "Container missing",
    simulation: "Simulation",
    unknown: "Unknown",
    replay_ready: "Replay ready",
    awaiting_algorithm: "Awaiting algorithm",
    awaiting_configuration: "Awaiting configuration",
    waiting_for_context: "Waiting for context",
    starting: "Starting",
    ready: "Ready",
    deployment_failed: "Deployment failed",
  })[state] || state.replaceAll("_", " ");
export const serviceTone = (state?: string) =>
  state === "deployment_failed" ? "error" :
  state === "awaiting_algorithm" || state === "awaiting_configuration" || state === "waiting_for_context" ? "warning" : undefined;
export const stamp = (s?: string | null) =>
  s
    ? new Date(s).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Never checked";
export interface GraphNode {
  id: string;
  kind: string;
  name: string;
  destination: string;
  state: string;
  tone?: ReturnType<typeof serviceTone>;
  component?: Component;
  instances?: Component[];
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface HostBox {
  destination: Destination;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Edge {
  id: string;
  source: string;
  target: string;
  label: string;
  channel: "http" | "amqp" | "storage";
  setting?: ConnectionId;
  twoWay?: boolean;
  step?: number;
  planned?: boolean;
  path: string;
  x: number;
  y: number;
  stepOnly?: boolean;
}
const controlEdges = new Set([
  "observations", "request", "decision", "secondary-request", "secondary-decision",
  "safety", "verdict", "dispatch",
]);
export const isControlEdge = (edge: Edge) => controlEdges.has(edge.id);
export const isSecondaryInferenceEdge = (edge: Edge) =>
  edge.id === "secondary-request" || edge.id === "secondary-decision";

export function placements(
  map: DeploymentMap,
  draft: Draft,
): ServicePlacements {
  const local = map.destinations.find((d) => d.placement === "local");
  const result: ServicePlacements = {
    percepta: local ? "local" : "cloud",
    controller: local ? "local" : "cloud",
    forecasting: "cloud",
  };
  const extended = supportsHousePlan(draft);
  for (const kind of servicesForDraft(draft)) {
    const actual = map.components.find((c) => c.kind === kind && !c.planned);
    const location = map.destinations.find(
      (d) => d.id === actual?.destination_id,
    )?.placement;
    const saved = draft.services[kind];
    if (saved && (extended || draft.revision && includedServices(draft).includes(kind)))
      result[kind] = saved;
    else if (location === "local" || location === "cloud")
      result[kind] = location;
    else if (kind === "controller_secondary" || kind === "fail_safe")
      result[kind] = result.percepta;
    if (!local) result[kind] = "cloud";
  }
  return result;
}

export function graphLayout(
  map: DeploymentMap,
  draft: Draft,
  archiveOwner?: string | null,
  availableWidth = 920,
) {
  const destinations = map.destinations;
  const extended = supportsHousePlan(draft);
  const desired = placements(map, draft);
  const cloud = destinations.find((d) => d.placement === "cloud");
  const gateways = destinations.filter(d => d !== cloud);
  const servers = cloud ? [cloud] : [];
  const ordered = extended ? [...servers, ...gateways] : [...gateways, ...servers];
  const distributed = extended && !!cloud && gateways.length > 0;
  const gap = extended ? 26 : 18,
    inset = 3;
  const mapWidth = extended
    ? Math.min(distributed ? 1300 : 1160, Math.max(860, availableWidth)) : availableWidth;
  const minServerWidth = 550;
  const gatewayBudget = distributed
    ? Math.floor((mapWidth - minServerWidth - 2 * inset) / gateways.length - gap)
    : mapWidth;
  const localWidth = extended
    ? Math.max(510, Math.min(645, gatewayBudget, Math.floor(mapWidth * 0.51)))
    : Math.max(225, Math.min(310, Math.floor(mapWidth * 0.23)));
  const cloudWidth = Math.max(
    minServerWidth,
    Math.floor(mapWidth - 2 * inset - gateways.length * (localWidth + gap)),
  );
  let right = inset;
  const hosts: HostBox[] = ordered.map((destination) => {
    const width = destination === cloud ? cloudWidth : localWidth;
    const host = {
      destination, x: right, width,
      y: extended ? 99 : 120,
      height: extended ? 86 : 168,
    };
    right += width + gap;
    return host;
  });
  const nodes: GraphNode[] = [];
  function add(
    kind: string,
    destination: string,
    state: string,
    component?: Component,
  ) {
    if (!hosts.some((h) => h.destination.id === destination)) return;
    nodes.push({
      id: component?.id ?? kind,
      kind,
      name: component?.name || names[kind] || kind,
      destination,
      state,
      component,
      x: 0,
      y: 0,
      width: 142,
      height: 52,
    });
  }
  const included = includedServices(draft);
  for (const kind of servicesForDraft(draft)) {
    const host = destinations.find((d) => d.placement === desired[kind]);
    const instances = map.components.filter(
      (c) => c.kind === kind && !c.planned,
    );
    const planned = extended ? map.components.find((c) => c.kind === kind && c.planned &&
      (c.planned_destination_id || c.destination_id) === host?.id) : undefined;
    const current =
      (extended && kind === "controller" ? instances.find(c => c.inference_model === "primary" && c.destination_id === host?.id) : undefined) ||
      (kind === "controller" ? instances.find((c) => c.id === draft.inference_binding?.instance_id && (!extended || c.destination_id === host?.id)) : undefined) ||
      instances.find((c) => c.destination_id === host?.id) ||
      planned ||
      instances[0];
    if (host) {
      const omitted = extended && !included.includes(kind) && (!current || current.planned);
      const state = omitted
        ? "Not included in plan"
        : current
        ? current === planned || current.destination_id === host.id
          ? stateName(current.state)
          : "Move pending"
        : kind === "forecasting" && host === cloud
          ? "Shared predictor"
          : "Awaiting deployment";
      add(kind, host.id, state, current);
      const added = nodes[nodes.length - 1];
      added.instances = instances;
      if (!omitted && (current === planned || current?.destination_id === host.id))
        added.tone = serviceTone(current?.state);
      if (extended) added.name = serviceName(kind, true);
      if (!extended && kind === "percepta") add("supervisor", host.id, "Not deployed");
    }
  }
  if (cloud) {
    for (const kind of [...backendKinds, "broker"])
      add(kind, cloud.id, sharedServices[kind].role);
  }
  const backendHost = hosts.find((h) => h.destination === cloud);
  const columns: Record<string, number> = {
    controller: 1,
    forecasting: 1,
    community: 1,
    access: 1,
    percepta: 3,
    broker: 3,
    telemetry: 3,
    mongo: 3,
    training: 3,
    supervisor: 5,
    flexibility: 5,
    runtime: 5,
  };
  const node = (kind: string) => nodes.find((n) => n.kind === kind);
  const hostOf = (n: GraphNode) =>
    hosts.find((h) => h.destination.id === n.destination)!;
  const centerX = (n: GraphNode) => n.x + n.width / 2;
  const centerY = (n: GraphNode) => n.y + n.height / 2;
  const collector = node("percepta");
  const localCollector = collector && hostOf(collector) !== backendHost;
  const crossHostPercepta = distributed && !!localCollector;
  function place(
    n: GraphNode, h: HostBox, center: number, y: number, width: number, height: number,
  ) {
    Object.assign(n, { x: center - width / 2, y, width, height });
    h.height = Math.max(h.height, y + height - h.y + 25);
  }
  let nextY = 272;
  function row(kinds: string[], gap: number) {
    const members = nodes.filter((n) => kinds.includes(n.kind));
    if (!members.length) return;
    for (const n of members) {
      const h = hostOf(n),
        local = h !== backendHost,
        chip = supportingKinds.includes(n.kind);
      const gatewayForecast = crossHostPercepta && local && n.kind === "forecasting";
      const column = local ? (gatewayForecast ? h.width - 112 : h.width / 2) : (h.width * columns[n.kind]) / 6;
      const width = chip
        ? Math.min(124, h.width / 3 - 30)
        : Math.min(gatewayForecast ? 184 : 224, local ? h.width - 70 : Math.floor(h.width / 3) - 30);
      place(n, h, h.x + column, nextY, width, chip ? 30 : 58);
    }
    nextY += Math.max(...members.map((n) => n.height)) + gap;
  }
  const supervisor = extended ? "fail_safe" : "supervisor";
  const safety = node(supervisor);
  const primary = node("controller");
  const secondary = node("controller_secondary");
  const forecast = node("forecasting");
  const controlTop = 174;
  const controlHeight = 64;
  const inferenceRow = 108;
  const edgeInset = 14;
  const primaryLinkWidth = 96;
  const runners = [primary, secondary].filter((n): n is GraphNode => !!n);
  const hasLocalRunner = !!collector && runners.some(n => n.destination === collector.destination);
  const serverSafetySlot = crossHostPercepta && safety?.destination === backendHost?.destination.id;
  const safetyOnServer = serverSafetySlot && included.includes("fail_safe");
  const expandedPrimaryLane = crossHostPercepta && !!collector && primary?.destination === collector.destination &&
    secondary?.destination !== collector.destination && included.includes("controller") && !safetyOnServer;
  const safetyBelowCollector = expandedPrimaryLane && safety?.destination === collector?.destination;
  const localPrimaryOnly =
    crossHostPercepta && !!collector && primary?.destination === collector.destination &&
    included.includes("controller") && !included.includes("controller_secondary") &&
    secondary?.destination === backendHost?.destination.id && (!secondary?.component || secondary.component.planned);
  if (extended) {
    for (const host of hosts) {
      const server = host === backendHost;
      const controlWidth = server
        ? Math.min(216, Math.floor(host.width / 3) - (crossHostPercepta ? 18 : 30))
        : Math.min(178, Math.floor((host.width - 84) / 3));
      const onHost = (n?: GraphNode) => n?.destination === host.destination.id;
      if (collector && onHost(collector)) {
        const center = expandedPrimaryLane
          ? Math.max(host.width / 2, edgeInset + controlWidth * 1.5 + primaryLinkWidth)
          : host.width / 2;
        place(collector, host, host.x + center, controlTop, controlWidth, controlHeight);
      }
      if (safety && onHost(safety)) {
        const safetyWidth = server ? controlWidth : Math.min(154, Math.round(host.width * 0.28));
        const right = host.x + (server ? host.width * 5 / 6 : host.width - safetyWidth / 2 - 12);
        place(safety, host, right, safetyBelowCollector ? controlTop + controlHeight + 70 : controlTop, safetyWidth, controlHeight);
      }
      const runnerX = server
        ? host.x + host.width * (crossHostPercepta ? 5 / 6 : 1 / 6)
        : host.x + controlWidth / 2 + edgeInset;
      let start = server ? 0 : 1;
      if (crossHostPercepta) {
        // A local inference gets the slot beside Percepta. A remote one
        // uses the next row so its arrows can pass below that local card.
        start = server ? Number(hasLocalRunner) + Number(serverSafetySlot) : Number(safetyOnServer);
      } else if (localCollector && onHost(collector)) {
        start = 0;
      }
      runners.filter(onHost).forEach((n, index) => {
        const idleReserve = localPrimaryOnly && n === secondary;
        const column = idleReserve ? host.x + host.width / 6 : runnerX;
        const row = idleReserve ? 0 : start + index;
        place(n, host, column, controlTop + row * inferenceRow, controlWidth, controlHeight);
      });
    }
    nextY = Math.max(controlTop + controlHeight, ...runners.map(n => n.y + n.height)) + 100;
  } else if (localCollector) {
    row(["controller"], 80);
    row(["percepta"], 90);
    row(["supervisor"], 60);
  } else row(["controller", "percepta", "supervisor"], 128);
  if (localPrimaryOnly && primary) {
    // Keep the AMQP connections below the local inference card, even when
    // the fail-safe review takes the first route across the two machines.
    nextY = primary.y + primary.height + 14;
  } else if (crossHostPercepta && !serverSafetySlot && forecast?.destination === backendHost?.destination.id) {
    nextY = controlTop + 63;
  }
  if (safetyBelowCollector && safety && forecast?.destination === safety.destination) {
    nextY = Math.max(nextY, safety.y + safety.height + edgeInset);
  }
  row(["forecasting", "broker"], crossHostPercepta ? 94 : extended ? 100 : 112);
  if (crossHostPercepta) {
    nextY = Math.max(nextY, ...runners.filter(n => hostOf(n) === backendHost).map(n => n.y + n.height + 50));
  }
  row(["community", "telemetry", "flexibility"], extended ? 66 : 86);
  row(["mongo"], extended ? 20 : 32);
  row(supportingKinds, 12);
  const broker = node("broker");
  if (crossHostPercepta && collector && broker) {
    const gateway = hostOf(collector);
    const crossHostBottom = Math.max(broker.y + broker.height,
      ...runners.filter(n => n.destination !== gateway.destination.id).map(n => n.y + 46));
    gateway.height = Math.max(gateway.height, crossHostBottom + 25 - gateway.y);
  }
  const community = node("community"),
    runtime = node("runtime");
  const group =
    community && runtime && backendHost
      ? {
          x: backendHost.x + 7,
          y: community.y - 32,
          width: backendHost.width - 14,
          height: runtime.y + runtime.height + 12 - (community.y - 32),
          destination: backendHost.destination.id,
        }
      : undefined;
  const width = Math.max(0, right - gap + inset);
  const terminals: GraphNode[] = [];
  if (collector) {
    const host = hostOf(collector);
    const terminalWidth = extended ? 148 : Math.min(176, (host.width - 32) / 2);
    const sensorsCenter = Math.max(host.x + 78, centerX(collector) - 82);
    for (const [kind, fraction, state] of [
      ["sensors", 0.25, "Provider readings"],
      ["actuators", 0.75, "Command destination"],
    ] as const) {
      const center = extended
        ? sensorsCenter + (kind === "actuators" ? 164 : 0)
        : host.x + host.width * fraction;
      terminals.push({
        id: kind,
        kind,
        name: names[kind],
        state,
        destination: "external",
        x: center - terminalWidth / 2,
        y: extended ? 18 : 27,
        width: terminalWidth,
        height: extended ? 54 : 50,
      });
    }
  }
  const edges: Edge[] = [];
  type Point = [number, number];
  function connect(
    id: string,
    source: GraphNode,
    target: GraphNode,
    label: string,
    channel: Edge["channel"],
    points: Point[],
    at: Point,
    step?: number,
    planned = false,
    stepOnly = false,
  ) {
    edges.push({
      id,
      source: source.id,
      target: target.id,
      label,
      channel,
      path: points
        .map(([x, y], i) => (i === 0 ? "M " : "L ") + x + " " + y)
        .join(" "),
      x: at[0],
      y: at[1],
      step,
      planned,
      stepOnly,
    });
  }
  function vertical(
    id: string,
    from: string,
    to: string,
    label: string,
    channel: Edge["channel"],
    lane: number,
    start = 0,
    end = 0,
    step?: number,
    planned = false,
  ) {
    const a = node(from),
      b = node(to);
    if (!a || !b) return;
    const down = a.y < b.y,
      sx = centerX(a) + start,
      tx = centerX(b) + end,
      sy = down ? a.y + a.height : a.y,
      ty = down ? b.y : b.y + b.height;
    const y = Math.min(sy, ty) + Math.abs(ty - sy) * lane;
    connect(
      id,
      a,
      b,
      label,
      channel,
      [
        [sx, sy],
        [sx, y],
        [tx, y],
        [tx, ty],
      ],
      [(sx + tx) / 2, y],
      step,
      planned,
    );
  }
  function parallelPorts(
    id: string,
    from: string,
    to: string,
    label: string,
    above: boolean,
    step?: number,
    planned = false,
  ) {
    const a = node(from),
      b = node(to);
    if (!a || !b) return;
    if (a.y !== b.y) {
      const offset = above ? -40 : 40;
      vertical(
        id,
        from,
        to,
        label,
        "http",
        above ? 0.3 : 0.71,
        offset,
        offset,
        step,
        planned,
      );
      return;
    }
    const sign = a.x < b.x ? 1 : -1,
      sx = centerX(a) + sign * a.width * 0.31,
      tx = centerX(b) - sign * b.width * 0.31;
    const anchor = a.y + (above ? 0 : a.height),
      y = anchor + (above ? -28 : 31);
    connect(
      id,
      a,
      b,
      label,
      "http",
      [
        [sx, anchor],
        [sx, y],
        [tx, y],
        [tx, anchor],
      ],
      [(sx + tx) / 2, y],
      step,
      planned,
    );
  }
  function serviceRelationship(
    id: string, from: GraphNode, to: GraphNode, label: string, channel: Edge["channel"],
  ) {
    const side = Math.sign(centerX(to) - centerX(from));
    const startX = centerX(from) + side * from.width / 2;
    const endX = centerX(to) - side * to.width / 2;
    const y = centerY(from);
    if (from.destination === to.destination && Math.abs(endX - startX) >= 108) {
      connect(id, from, to, label, channel, [[startX, y], [endX, y]], [(startX + endX) / 2, y]);
      return;
    }
    const bottom = from.y + from.height;
    const sx = centerX(from) + side * from.width * 0.31;
    const tx = centerX(to) - side * to.width * 0.31;
    const track = bottom + 22;
    connect(id, from, to, label, channel,
      [[sx, bottom], [sx, track], [tx, track], [tx, bottom]], [(sx + tx) / 2, track]);
  }
  const activeRunners = runners.filter(n => included.includes(n.kind as InferenceService));
  const brokerPortY = (n: GraphNode, cycle: boolean) => n.y + (cycle ? 43 : 14);
  const leftTracks = crossHostPercepta && collector && broker ? [
    brokerPortY(broker, false), brokerPortY(broker, true),
    ...activeRunners.filter(n => n.y > collector.y).flatMap(n => [n.y + 18, n.y + 46]),
  ].sort((a, b) => a - b) : [];
  function leftFromPercepta(n: GraphNode, target: Point): Point[] {
    // Order the bottom ports from left to right by the height of their
    // destination. Each lower horizontal span clears the preceding legs.
    const x = n.x + 12 + 18 * leftTracks.indexOf(target[1]);
    return [[x, n.y + n.height], [x, target[1]], target];
  }
  if (extended && collector) {
    const routes = activeRunners.flatMap(runner => [false, true].map(response => ({ runner, response })));
    const sideRoutes = routes
      .filter(({ runner }) => runner.y !== collector.y && centerX(runner) !== centerX(collector))
      .sort((a, b) => a.runner.y - b.runner.y);
    const localStack = runners.filter(n => centerX(n) === centerX(collector));
    const collectorBottom = collector.y + collector.height;
    for (const { runner, response } of routes) {
      const side = Math.sign(centerX(runner) - centerX(collector));
      const runnerY = runner.y + (response ? 46 : 18);
      const runnerX = centerX(runner) - side * runner.width / 2;
      const reserve = runner === secondary;
      let points: Point[];
      let label: Point;
      let stepOnly = false;
      if (runner.y === collector.y) {
        const origin = centerX(collector) + side * collector.width / 2;
        points = [[origin, runnerY], [runnerX, runnerY]];
        label = [(origin + runnerX) / 2, runnerY];
        stepOnly = Math.abs(runnerX - origin) < (response ? 84 : 66);
      } else if (leftTracks.length && side < 0) {
        points = leftFromPercepta(collector, [runnerX, runnerY]);
        const fromX = points[0][0];
        label = [(fromX + runnerX) / 2, runnerY];
        stepOnly = fromX - runnerX < (response ? 84 : 66);
      } else if (runner === localStack[0]) {
        const x = centerX(collector) + (response ? 37 : -37);
        points = [[x, collectorBottom], [x, runner.y]];
        label = [x, (collectorBottom + runner.y) / 2];
      } else if (side === 0) {
        const edge = collector.x;
        const lane = edge - (response ? 86 : 40);
        const originY = collector.y + (response ? 26 : 50);
        points = [[edge, originY], [lane, originY], [lane, runnerY], [runner.x, runnerY]];
        label = response ? [(lane + runner.x) / 2, runnerY] : [lane, runner.y - 17];
      } else {
        // The upper route leaves from the outer port. Lower routes begin
        // further in, so the parallel corners can nest without crossing.
        const siblings = sideRoutes.filter(({ runner: n }) =>
          Math.sign(centerX(n) - centerX(collector)) === side,
        );
        const index = siblings.findIndex(route => route.runner === runner && route.response === response);
        const port = centerX(collector) + side * (collector.width / 2 - 12 - index * 16);
        const needsBypass = localStack.length > 0;
        const lane = needsBypass
          ? centerX(collector) + side * (collector.width / 2 + (response ? 12 : 22))
          : port;
        const bend = collectorBottom + (response ? 24 : 11);
        points = needsBypass
          ? [[port, collectorBottom], [port, bend], [lane, bend], [lane, runnerY], [runnerX, runnerY]]
          : [[port, collectorBottom], [lane, runnerY], [runnerX, runnerY]];
        label = [(lane + runnerX) / 2, runnerY];
      }
      connect(
        (reserve ? "secondary-" : "") + (response ? "decision" : "request"),
        response ? runner : collector, response ? collector : runner,
        response ? "Proposal" : "Cycle", "http", response ? points.reverse() : points, label,
        response ? (reserve ? 3.1 : 3) : reserve ? 2.1 : 2, reserve, stepOnly,
      );
    }
  } else if (!extended) {
    parallelPorts("request", "percepta", "controller", "Cycle", true, 2);
    parallelPorts("decision", "controller", "percepta", "Proposal", false, 3);
  }
  const [sensors, actuators] = terminals;
  if (collector && sensors && actuators) {
    const host = hostOf(collector);
    for (const input of [true, false]) {
      const terminal = input ? sensors : actuators;
      const sx = centerX(terminal);
      const sy = terminal.y + terminal.height;
      const railY = extended ? 85 : 96;
      let points: Point[];
      let labelX: number;
      if (extended) {
        const halfPortSpacing = localCollector && collector.width < 160
          ? 60 : Math.min(82, collector.width / 2 - 8);
        const tx = centerX(collector) + (input ? -halfPortSpacing : halfPortSpacing);
        const targetY = collector.y - (input ? 5 : 0);
        points = sx === tx ? [[sx, sy], [tx, targetY]] :
          [[sx, sy], [sx, railY], [tx, railY], [tx, targetY]];
        labelX = input ? Math.min(sx, tx) - 48 : Math.max(sx, tx) + 56;
      } else {
        const inset = 12;
        const tx = localCollector
          ? (input ? host.x + inset : host.x + host.width - inset)
          : centerX(collector) + (input ? -17 : 17);
        const targetY = localCollector ? centerY(collector) : collector.y;
        points = [[sx, sy], [sx, railY], [tx, railY], [tx, targetY]];
        if (localCollector) points.push([input ? collector.x : collector.x + collector.width, targetY]);
        labelX = (sx + tx) / 2;
      }
      connect(
        input ? "observations" : "dispatch", input ? terminal : collector, input ? collector : terminal,
        input ? "Readings" : "Command", "http", input ? points : points.reverse(),
        [labelX, extended ? railY + 8 : railY], input ? 1 : 6, !input,
      );
    }
  }
  if (!extended) {
    parallelPorts("safety", "percepta", supervisor, "Review", true, 4, true);
    parallelPorts("verdict", supervisor, "percepta", "Verdict", false, 5, true);
  } else if (safetyBelowCollector && included.includes("fail_safe")) {
    // Keep this pair on the right so it clears the AMQP and reserve links
    // leaving the opposite side of Percepta.
    vertical("safety", "percepta", supervisor, "Review", "http", 0.29, 61, -9, 4, true);
    vertical("verdict", supervisor, "percepta", "Verdict", "http", 0.71, -42, 30, 5, true);
  } else if (collector && safety && included.includes("fail_safe")) {
    const direction = Math.sign(centerX(safety) - centerX(collector));
    const fromX = centerX(collector) + direction * collector.width / 2;
    const toX = centerX(safety) - direction * safety.width / 2;
    for (const verdict of [false, true]) {
      const y = collector.y + (verdict ? 46 : 18);
      connect(
        verdict ? "verdict" : "safety", verdict ? safety : collector, verdict ? collector : safety,
        verdict ? "Verdict" : "Review", "http",
        verdict ? [[toX, y], [fromX, y]] : [[fromX, y], [toX, y]],
        [(fromX + toX) / 2, y], verdict ? 5 : 4, true, Math.abs(fromX - toX) < 68,
      );
    }
  }
  if (extended && collector && broker) {
    for (const outgoing of [true, false]) {
      const offset = outgoing ? 51 : -29;
      const port = centerX(collector) + offset;
      const target = centerX(broker) + offset;
      const bottom = collector.y + collector.height;
      const track = broker.y - (outgoing ? 25 : 52);
      let points: Point[] = [[port, bottom], [target, broker.y]];
      let label: Point = [target, track];
      if (crossHostPercepta) {
        const x = broker.x + broker.width;
        const y = brokerPortY(broker, outgoing);
        points = leftFromPercepta(collector, [x, y]);
        label = [(points[0][0] + x) / 2, y];
      }
      connect(
        outgoing ? "cycles" : "delivery", outgoing ? collector : broker, outgoing ? broker : collector,
        outgoing ? "AMQP · cycles" : "AMQP · forecasts", "amqp",
        outgoing ? points : points.reverse(), label,
      );
    }
  } else if (localCollector && collector && broker) {
    for (const outgoing of [true, false]) {
      const tx = centerX(broker) + (outgoing ? 28 : -28),
        sy = centerY(collector) + (outgoing ? 12 : -12);
      const lane =
          hostOf(collector).x + hostOf(collector).width + (outgoing ? 12 : 4),
        y = broker.y - (outgoing ? 37 : 74);
      const points: Point[] = [[collector.x + collector.width, sy], [lane, sy], [lane, y], [tx, y], [tx, broker.y]];
      connect(
        outgoing ? "cycles" : "delivery",
        outgoing ? collector : broker,
        outgoing ? broker : collector,
        outgoing ? "AMQP · cycles" : "AMQP · forecasts",
        "amqp",
        outgoing ? points : points.reverse(),
        [(lane + tx) / 2, y],
        outgoing ? undefined : 1,
      );
    }
  } else {
    vertical(
      "cycles",
      "percepta",
      "broker",
      "AMQP · cycles",
      "amqp",
      0.4,
      27,
      27,
    );
    vertical(
      "delivery",
      "broker",
      "percepta",
      "AMQP · forecasts",
      "amqp",
      0.68,
      -27,
      -27,
      1,
    );
  }
  if (extended && forecast && broker) {
    serviceRelationship("publish", forecast, broker, "Publish forecasts", "amqp");
  } else if (forecast && broker) {
    const sx = centerX(forecast) + forecast.width * 0.24,
      tx = centerX(broker) - broker.width * 0.32,
      track = forecast.y + forecast.height + 23;
    connect(
      "publish",
      forecast,
      broker,
      "Publish forecasts",
      "amqp",
      [
        [sx, forecast.y + forecast.height],
        [sx, track],
        [tx, track],
        [tx, broker.y + broker.height],
      ],
      [(sx + tx) / 2, track],
    );
  }
  const forecastOnEdge = distributed && !!forecast && forecast.destination !== backendHost?.destination.id;
  vertical("sites", "community", "forecasting", "Sites", "http", forecastOnEdge ? 0.42 : 0.53, extended ? -27 : 0, -27);
  vertical(
    "history",
    "telemetry",
    "forecasting",
    "Energy history",
    "http",
    forecastOnEdge ? 0.74 : extended ? 0.51 : 0.65,
    -36,
    15,
  );
  if (archiveOwner !== "runtime") {
    vertical(
      "archive",
      "broker",
      "telemetry",
      "Archive queue",
      "amqp",
      0.41,
      20,
      extended ? 20 : 0,
    );
    vertical(
      "write",
      "telemetry",
      "mongo",
      "Write cycles",
      "storage",
      0.37,
      -32,
      -32,
    );
  }
  vertical(
    "read",
    "mongo",
    "telemetry",
    "Read history",
    "storage",
    0.73,
    32,
    32,
  );
  const telemetry = node("telemetry"), flexibility = node("flexibility");
  if (extended && telemetry && flexibility) {
    serviceRelationship("flex-history", telemetry, flexibility, "Charger history", "http");
  } else {
    parallelPorts("flex-history", "telemetry", "flexibility", "Charger history", false);
  }
  // Keep the numbered control path in reading order for keyboard and compact layouts.
  edges.sort((a, b) => (a.step ?? 99) - (b.step ?? 99));
  return {
    hosts,
    nodes,
    terminals,
    edges,
    group,
    width,
    height: Math.max(
      190, ...hosts.map((h) => h.y + h.height + 8), ...terminals.map((n) => n.y + n.height + 8),
    ),
  };
}
