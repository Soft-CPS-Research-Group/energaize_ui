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
export interface Draft {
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
export const supportsHousePlan = (draft: Draft) =>
  !!(draft.services.controller_secondary || draft.services.fail_safe);
export const servicesForDraft = (draft: Draft): Service[] =>
  supportsHousePlan(draft) ? [...services, "controller_secondary", "fail_safe"] : services;
export const includedServices = (draft: Draft) => {
  if (supportsHousePlan(draft) && !draft.revision && !draft.included_services?.length) return services;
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
const portuguesePlanStates: Record<string, string> = {
  awaiting_algorithm: "A aguardar algoritmo",
  awaiting_configuration: "A aguardar configuração",
  waiting_for_context: "A aguardar contexto",
  starting: "A iniciar",
  ready: "Pronto",
  deployment_failed: "Falha no deployment",
};
export const stateName = (state: string, language?: string) =>
  (language?.toLowerCase().split("-")[0] === "pt" && portuguesePlanStates[state]) ||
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
  language?: string,
) {
  const destinations = map.destinations;
  const extended = supportsHousePlan(draft);
  const desired = placements(map, draft);
  const cloud = destinations.find((d) => d.placement === "cloud");
  const ordered = [
    ...destinations.filter((d) => d !== cloud),
    ...(cloud ? [cloud] : []),
  ];
  const others = ordered.filter((d) => d !== cloud).length;
  const gap = extended ? 26 : 18,
    inset = 3;
  const mapWidth = extended ? Math.min(1160, availableWidth) : availableWidth;
  const localWidth = extended
    ? Math.max(356, Math.min(416, Math.floor(mapWidth * 0.38)))
    : Math.max(225, Math.min(310, Math.floor(mapWidth * 0.23)));
  const cloudWidth = Math.max(
    550,
    Math.floor(mapWidth - 2 * inset - others * (localWidth + gap)),
  );
  let right = inset;
  const hosts: HostBox[] = ordered.map((destination) => {
    const width = destination === cloud ? cloudWidth : localWidth;
    const host = {
      destination, x: right, width,
      y: extended ? 110 : 120,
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
          ? stateName(current.state, language)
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
      const column = local ? h.width / 2 : (h.width * columns[n.kind]) / 6;
      const width = chip
        ? Math.min(124, h.width / 3 - 30)
        : Math.min(224, local ? h.width - 70 : Math.floor(h.width / 3) - 30);
      place(n, h, h.x + column, nextY, width, chip ? 30 : 58);
    }
    nextY += Math.max(...members.map((n) => n.height)) + gap;
  }
  const collector = node("percepta");
  const localCollector = collector && hostOf(collector) !== backendHost;
  const supervisor = extended ? "fail_safe" : "supervisor";
  const safety = node(supervisor);
  const primary = node("controller");
  const secondary = node("controller_secondary");
  const forecast = node("forecasting");
  const earlyBroker =
    extended && localCollector &&
    (!safety || hostOf(safety) !== backendHost) &&
    (!forecast || hostOf(forecast) === backendHost);
  if (extended) {
    // Both hosts share the inference and control rows. When both runners
    // share a host, the reserve moves to the next column in that same row.
    const launchRows = [
      { offset: 84, members: [primary, secondary] },
      { offset: 238, members: [collector, safety] },
    ];
    for (const { offset, members } of launchRows) {
      for (const n of members) {
        if (!n) continue;
        const host = hostOf(n);
        const slots = host === backendHost ? 3 : 2;
        const sharesPrimaryHost = n === secondary && primary?.destination === n.destination;
        const col = n === safety ? slots - 1 : sharesPrimaryHost ? 1 : 0;
        const slotWidth = host.width / slots;
        const width = Math.min(216, Math.floor(slotWidth) - 25);
        const betweenRunners = n === collector && host === backendHost &&
          primary?.destination === n.destination && secondary?.destination === n.destination;
        const center = host.x + (betweenRunners ? slotWidth : (col + 0.5) * slotWidth);
        place(n, host, center, host.y + offset, width, 76);
      }
    }
    nextY = earlyBroker ? collector.y : 538;
  } else if (localCollector) {
    row(["controller"], 80);
    row(["percepta"], 90);
    row(["supervisor"], 60);
  } else row(["controller", "percepta", "supervisor"], 128);
  row(["forecasting", "broker"], extended ? 52 : 112);
  row(["community", "telemetry", "flexibility"], extended ? 28 : 86);
  row(["mongo"], extended ? 22 : 32);
  row(supportingKinds, 12);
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
  const localDispatch = extended && localCollector;
  if (collector) {
    const host = hostOf(collector);
    const terminalWidth = Math.min(176, (host.width - 32) / 2);
    for (const [kind, fraction, state] of [
      ["sensors", 0.25, "Provider readings"],
      ["actuators", 0.75, "Command destination"],
    ] as const) {
      const belowHost = localDispatch && kind === "actuators";
      const controlBottom = collector.y + collector.height + (included.includes("fail_safe") ? 67 : 0);
      terminals.push({
        id: kind,
        kind,
        name: names[kind],
        state,
        destination: "external",
        x: (belowHost ? centerX(collector) : host.x + host.width * fraction) - terminalWidth / 2,
        y: belowHost ? Math.max(host.y + host.height, controlBottom) + 62 : extended ? 20 : 27,
        width: terminalWidth,
        height: extended ? 62 : 50,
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
  // A common vertical band and ordered ports keep the four runner
  // paths in the same left-to-right order at both ends.
  if (extended && collector) {
    const runners = [primary, secondary]
      .filter((runner): runner is GraphNode => !!runner &&
        included.includes(runner === primary ? "controller" : "controller_secondary"))
      .sort((a, b) => centerX(a) - centerX(b));
    const ports = runners.length === 2 ? [-0.37, -0.12, 0.12, 0.37] : [-0.23, 0.23];
    runners.forEach((runner, index) => {
      const reserve = runner === secondary;
      const top = runner.y + runner.height;
      const bottom = collector.y;
      const mid = (top + bottom) / 2;
      for (const response of [false, true]) {
        const topX = centerX(runner) + (response ? 0.23 : -0.23) * runner.width;
        const bottomX = centerX(collector) + ports[2 * index + Number(response)] * collector.width;
        const step = response ? (reserve ? 3.1 : 3) : reserve ? 2.1 : 2;
        const t = response ? 0.72 : 0.27;
        const horizontal = t * t * (3 - 2 * t);
        const vertical = t * t * t + 1.5 * t * (1 - t);
        edges.push({
          id: (reserve ? "secondary-" : "") + (response ? "decision" : "request"),
          source: response ? runner.id : collector.id,
          target: response ? collector.id : runner.id,
          label: response ? "Proposal" : "Cycle",
          channel: "http",
          planned: reserve,
          step,
          path: response
            ? `M ${topX} ${top} C ${topX} ${mid} ${bottomX} ${mid} ${bottomX} ${bottom}`
            : `M ${bottomX} ${bottom} C ${bottomX} ${mid} ${topX} ${mid} ${topX} ${top}`,
          x: topX + (bottomX - topX) * horizontal,
          y: top + (bottom - top) * vertical,
        });
      }
    });
  }
  const [sensors, actuators] = terminals;
  if (collector && sensors && actuators) {
    const host = hostOf(collector);
    for (const input of [true, false]) {
      const terminal = input ? sensors : actuators;
      if (!input && localDispatch) {
        // Keep the output below the house so its wire stays clear of the
        // inference links that run between the house and the central server.
        const port = centerX(collector) - collector.width * 0.4;
        const track = terminal.y - 25;
        const end = centerX(terminal);
        connect("dispatch", collector, terminal, "Command", "http", [
          [port, collector.y + collector.height], [port, track], [end, track], [end, terminal.y],
        ], [(port + end) / 2, track], 6, true);
        continue;
      }
      const sx = centerX(terminal),
        sy = terminal.y + terminal.height,
        railY = 96;
      const sideRail = extended || localCollector;
      const railInset = extended ? 6 : 12;
      const tx = sideRail
        ? (input ? host.x + railInset : host.x + host.width - railInset)
        : centerX(collector) + (input ? -17 : 17);
      const targetY = extended && !input
        ? collector.y + collector.height + 81
        : sideRail ? centerY(collector) : collector.y;
      const points: Point[] = [
        [sx, sy],
        [sx, railY],
        [tx, railY],
        [tx, targetY],
      ];
      if (extended && !input) {
        const awayFromSafety = safety && centerX(safety) < centerX(collector) ? 1 : -1;
        const port = centerX(collector) + awayFromSafety * collector.width * 0.4;
        host.height = Math.max(host.height, targetY - host.y + 14);
        points.push([port, targetY], [port, collector.y + collector.height]);
      } else if (sideRail) {
        points.push([input ? collector.x : collector.x + collector.width, targetY]);
      }
      connect(
        input ? "observations" : "dispatch",
        input ? terminal : collector,
        input ? collector : terminal,
        input ? "Readings" : "Command",
        "http",
        input ? points : points.reverse(),
        [(sx + tx) / 2, railY],
        input ? 1 : 6,
        !input,
      );
    }
  }
  if (!extended) {
    parallelPorts("request", "percepta", "controller", "Cycle", true, 2);
    parallelPorts("decision", "controller", "percepta", "Proposal", false, 3);
  }
  if (!extended) {
    parallelPorts("safety", "percepta", supervisor, "Review", true, 4, true);
    parallelPorts("verdict", supervisor, "percepta", "Verdict", false, 5, true);
  } else if (collector && safety && included.includes("fail_safe")) {
    const direction = centerX(safety) > centerX(collector) ? 1 : -1;
    const bottom = collector.y + collector.height;
    for (const verdict of [false, true]) {
      const inset = verdict ? 0.15 : 0.33;
      const start = centerX(collector) + direction * collector.width * inset;
      const end = centerX(safety) - direction * safety.width * inset;
      const track = bottom + (verdict ? 52 : 23);
      const points: Point[] = [[start, bottom], [start, track], [end, track], [end, bottom]];
      connect(
        verdict ? "verdict" : "safety", verdict ? safety : collector, verdict ? collector : safety,
        verdict ? "Verdict" : "Review", "http", verdict ? points.reverse() : points,
        [(start + end) / 2, track], verdict ? 5 : 4, true,
      );
      const host = hostOf(safety);
      host.height = Math.max(host.height, track - host.y + 15);
    }
  }
  const broker = node("broker");
  if (localCollector && collector && broker) {
    for (const outgoing of [true, false]) {
      const tx = centerX(broker) + (outgoing ? 28 : -28),
        sy = centerY(collector) + (outgoing ? 12 : -12);
      const lane =
          hostOf(collector).x + hostOf(collector).width + (outgoing ? 12 : 4),
        y = broker.y - (outgoing ? 37 : 74);
      const port = centerX(collector) + (outgoing ? 6 : 32);
      const brokerPort = earlyBroker ? broker.y + broker.height : broker.y;
      const track = earlyBroker
        ? collector.y + collector.height + (outgoing ? 56 : 21)
        : extended ? broker.y - (outgoing ? 16 : 43) : y;
      const points: Point[] = extended
        ? [[port, collector.y + collector.height], [port, track], [tx, track], [tx, brokerPort]]
        : [[collector.x + collector.width, sy], [lane, sy], [lane, y], [tx, y], [tx, broker.y]];
      connect(
        outgoing ? "cycles" : "delivery",
        outgoing ? collector : broker,
        outgoing ? broker : collector,
        outgoing ? "AMQP · cycles" : "AMQP · forecasts",
        "amqp",
        outgoing ? points : points.reverse(),
        [((extended ? port : lane) + tx) / 2, track],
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
  if (forecast && broker) {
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
  vertical("sites", "community", "forecasting", "Sites", "http", 0.53, 0, -27);
  vertical(
    "history",
    "telemetry",
    "forecasting",
    "Energy history",
    "http",
    0.65,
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
      0,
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
  parallelPorts(
    "flex-history",
    "telemetry",
    "flexibility",
    "Charger history",
    false,
  );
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
