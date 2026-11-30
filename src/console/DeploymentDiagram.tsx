import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import {
  Activity, BrainCircuit, Building2, CalendarClock, ChartNoAxesCombined, Cloud, Cpu, Database, Gauge,
  GripVertical, KeyRound, Layers3, Network, PlugZap, Radio, RefreshCw, Server, ShieldCheck, X,
} from "lucide-react";
import { backendKinds, isControlEdge, stamp, stateName, supportingKinds,
  type Edge, type GraphNode, type Placement, type graphLayout } from "./deploymentModel";

type Layout = ReturnType<typeof graphLayout>;

export function Overlay({
  title,
  children,
  onClose,
  wide = false,
}: {
  wide?: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const element = ref.current;
    const root = element?.getRootNode() as Document | ShadowRoot;
    const focused = root?.activeElement as HTMLElement | null;
    element?.showModal();
    return () => {
      element?.close();
      focused?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={"deployment-dialog" + (wide ? " deployment-dialog-wide" : "")}
      aria-labelledby={id}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="deployment-dialog-content">
        <header>
          <h3 id={id}>{title}</h3>
          <button className="btn text" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function useDeploymentWidth(ref: RefObject<HTMLElement>) {
  const [width, setWidth] = useState(920);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0)
        setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

const icon = (kind: string) =>
  kind === "sensors" ? (
    <Gauge size={19} />
  ) : kind === "flexibility" ? (
    <CalendarClock size={19} />
  ) : kind === "actuators" ? (
    <PlugZap size={19} />
  ) : kind === "training" ? (
    <BrainCircuit size={19} />
  ) : kind === "access" ? (
    <KeyRound size={19} />
  ) : kind === "supervisor" || kind === "fail_safe" ? (
    <ShieldCheck size={19} />
  ) : kind === "percepta" ? (
    <Radio size={19} />
  ) : kind === "controller" || kind === "controller_secondary" ? (
    <Cpu size={19} />
  ) : kind === "mongo" ? (
    <Database size={19} />
  ) : kind === "forecasting" ? (
    <ChartNoAxesCombined size={19} />
  ) : kind === "community" ? (
    <Building2 size={19} />
  ) : kind === "telemetry" ? (
    <Activity size={19} />
  ) : kind === "runtime" || kind === "backend" ? (
    <Server size={19} />
  ) : (
    <Network size={19} />
  );
export function DeploymentNode({ node: n, x, y, active, arrived, dragging, disabled, moveHandlers, onClick }: {
  node: GraphNode; x: number; y: number; active: boolean; arrived?: boolean; dragging?: boolean; disabled?: boolean;
  moveHandlers?: ComponentProps<"button">; onClick: () => void;
}) {
  const movable = !!moveHandlers;
  const supporting = supportingKinds.includes(n.kind);
  const signalLabel = supporting
    ? active
      ? "Service available"
      : "Availability unconfirmed"
    : active
      ? "Recent activity"
      : "No confirmed activity";
  return (
    <button
      type="button"
      data-module={n.kind}
      data-supporting={supporting || undefined}
      {...(supporting ? { title: signalLabel } : {})}
      data-active={active}
      data-service-tone={n.tone}
      data-arrived={arrived || undefined}
      aria-label={n.name + " · " + n.state}
      className={
        "deployment-node" +
        (movable ? " movable" : "") +
        (dragging ? " dragging" : "")
      }
      style={{
        left: n.x - x,
        top: n.y - y,
        width: n.width,
        height: n.height,
      }}
      disabled={disabled}
      {...moveHandlers}
      onClick={onClick}
    >
      <span className="deployment-service-icon">
        {icon(n.kind)}
        <i
          className={"deployment-signal" + (active ? " active" : "")}
          aria-label={signalLabel}
        />
      </span>
      <span className="deployment-service-name">
        <strong>{n.name}</strong>
        {!supporting && <small>{n.state === "Not included in plan" ? "Not in plan" : n.state}</small>}
      </span>
      {movable && <GripVertical className="deployment-grip" size={12} />}
    </button>
  );
}

export function deploymentEdgeName(layout: Layout, edge: Edge) {
  const members = [...layout.nodes, ...layout.terminals];
  const source = members.find(node => node.id === edge.source);
  const target = members.find(node => node.id === edge.target);
  return (source?.name || "") + (edge.twoWay ? " ↔ " : " → ") + (target?.name || "");
}

function DeploymentRoute({ row: e, layout, listed, housePlan, observed, onOpen }: {
  row: Edge; layout: Layout; listed: boolean; housePlan: boolean; observed: boolean; onOpen: (id: string) => void;
}) {
  const relationship = deploymentEdgeName(layout, e);
  const technical = housePlan && !isControlEdge(e);
  const stepOnly = e.stepOnly && !listed;
  return (
    <button
      type="button"
      key={e.id}
      data-planned-route={e.planned || undefined}
      data-infrastructure={technical || undefined}
      data-step-only={stepOnly || undefined}
      title={stepOnly ? e.label + (e.planned ? " · Planned" : "") : e.planned ? "Planned · no execution recorded" : observed ? "Recent evidence for this house" : e.label}
      className={"deployment-edge-label " + (observed ? "observed" : e.channel)}
      style={listed ? undefined : { left: e.x, top: e.y }}
      onClick={() => onOpen(e.id)}
      aria-label={relationship + " · " + (e.step ? e.step + " · " : "") + e.label}
    >
      {listed && <strong>{relationship}</strong>}
      {e.step && <b className="deployment-step">{e.step}</b>}
      {!stepOnly && e.label}
    </button>
  );
}

export function DeploymentDiagram({
  layout, width, housePlan, collectorPlacement, canvas, hover, busy, checking,
  activeEdge, renderNode, onOpenRoute, onCheck,
}: {
  layout: Layout; width: number; housePlan: boolean; collectorPlacement: Placement;
  canvas?: RefObject<HTMLDivElement>; hover?: string; busy?: boolean; checking?: string;
  activeEdge: (id: string) => boolean;
  renderNode: (node: GraphNode, x: number, y: number) => ReactNode;
  onOpenRoute: (id: string) => void;
  onCheck?: (id: string) => void;
}) {
  const marker = useId().replaceAll(":", "");
  const compact = layout.width > width + 2;
  return (
    <div className="deployment-scroll">
      <div
        ref={canvas}
        className="deployment-map"
        data-compact={compact}
        data-house-plan={housePlan}
        data-distributed={layout.hosts.length === 2 || undefined}
        style={{ width: layout.width, height: layout.height }}
      >
        <div
          role="group"
          aria-label="External devices"
          className="deployment-external"
        >
          <span
            className="deployment-external-title"
            style={{ left: layout.terminals[0]?.x }}
          >
            External devices
          </span>
          {layout.terminals.map((n) => renderNode(n, 0, 0))}
        </div>
        {layout.hosts.map((h) => (
          <section
            key={h.destination.id}
            aria-label={h.destination.name}
            data-deployment-host={h.destination.id}
            data-placement={h.destination.placement}
            data-device-lines={housePlan && h.destination.placement === collectorPlacement || undefined}
            className={
              "deployment-host" +
              (hover === h.destination.placement ? " is-drop-target" : "")
            }
            style={{
              left: h.x,
              top: h.y,
              width: h.width,
              height: h.height,
            }}
          >
            <header>
              {h.destination.placement === "cloud" ? <Cloud /> : <Cpu />}
              <div className="deployment-host-identity">
                <span className="eyebrow">
                  {h.destination.placement === "cloud"
                    ? "CENTRAL SERVER"
                    : "HOUSE MACHINE"}
                </span>
                <h3 title={h.destination.name}>{h.destination.name}</h3>
              </div>
              <div className="deployment-host-status">
                <span
                  className={
                    "deployment-state state-" + h.destination.check.state
                  }
                >
                  <i />
                  {h.destination.check.state === "online"
                    ? "Online"
                    : stateName(h.destination.check.state)}
                </span>
                <time
                  dateTime={h.destination.check.checked_at || undefined}
                >
                  {stamp(h.destination.check.checked_at)}
                </time>
              </div>
              {onCheck && <button
                className="deployment-refresh"
                title={"Refresh " + h.destination.name}
                aria-label={"Refresh " + h.destination.name}
                disabled={!!checking || busy || !h.destination.registered}
                onClick={() => onCheck?.(h.destination.id)}
              >
                <RefreshCw
                  size={15}
                  className={
                    checking === h.destination.id
                      ? "deployment-spinning"
                      : ""
                  }
                />
              </button>}
            </header>
            {layout.group?.destination === h.destination.id && (
              <div
                role="group"
                aria-label="Platform backends"
                className="deployment-backends"
                style={{
                  left: layout.group.x - h.x,
                  top: layout.group.y - h.y,
                  width: layout.group.width,
                  height: layout.group.height,
                }}
              >
                <div className="deployment-backends-footer">
                  <span className="deployment-backends-name">
                    <Layers3 size={14} />
                    Platform backends
                  </span>
                </div>
                {layout.nodes
                  .filter((n) => backendKinds.includes(n.kind))
                  .map((n) =>
                    renderNode(n, layout.group!.x, layout.group!.y),
                  )}
              </div>
            )}
            {layout.nodes
              .filter(
                (n) =>
                  n.destination === h.destination.id &&
                  !backendKinds.includes(n.kind),
              )
              .map((n) => renderNode(n, h.x, h.y))}
          </section>
        ))}
        <svg
          className="deployment-wires"
          width={layout.width}
          height={layout.height}
          aria-hidden="true"
        >
          <defs>
            {["http", "amqp", "storage", "observed", "infrastructure"].map((c) => (
              <marker
                key={c}
                id={marker + c}
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path
                  className={"deployment-wire " + c}
                  d="M 1 1 L 7 4 L 1 7"
                  fill="none"
                  strokeWidth="1.6"
                />
              </marker>
            ))}
          </defs>
          {layout.edges.map((e) => {
            const observed = !e.planned && activeEdge(e.id);
            const technical = housePlan && !isControlEdge(e);
            const type = observed ? "observed" : technical ? "infrastructure" : e.channel;
            const arrow = `url(#${marker}${type})`;
            return (
              <path
                key={e.id}
                data-route={e.id}
                className={"deployment-wire " + type}
                d={e.path}
                fill="none"
                strokeWidth={technical ? 1.25 : 1.6}
                strokeDasharray={e.planned ? "4 4" : undefined}
                markerEnd={arrow}
                markerStart={e.twoWay ? arrow : undefined}
              />
            );
          })}
        </svg>
        <div className="deployment-routes">
          {compact && <h3>Connections</h3>}
          {layout.edges.map(e => <DeploymentRoute key={e.id} row={e} layout={layout} listed={compact}
            housePlan={housePlan} observed={!e.planned && activeEdge(e.id)} onOpen={onOpenRoute}/>)}
        </div>
      </div>
    </div>
  );
}
