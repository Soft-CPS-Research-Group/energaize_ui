import { useId, useRef, useState } from 'react';
import { ControlPreview } from './ControlPreview';
import { DeploymentDiagram, DeploymentNode, Overlay, deploymentEdgeName, useDeploymentWidth } from './DeploymentDiagram';
import { graphLayout, servicesForDraft, sharedServices, type DeploymentMap, type Draft, type Placement, type Service, type ServicePlacements } from './deploymentModel';
import { demoEnd, type DemoSite } from './ermesindeDemoData';

function examplePlan(site: DemoSite): Draft {
  const hasEdge = site.id === 'station' || site.id === 'garden-house';
  return {
    site_id: site.id, revision: 'demo', base_revision: 'demo', current_base_revision: 'demo',
    updated_at: new Date(demoEnd).toISOString(), stale: false, launch_available: false, blockers: [], connections: {},
    services: {
      percepta: hasEdge ? 'local' : 'cloud',
      controller: site.id === 'station' ? 'local' : 'cloud',
      controller_secondary: site.id === 'garden-house' ? 'local' : 'cloud',
      fail_safe: hasEdge ? 'local' : 'cloud',
      forecasting: 'cloud',
    },
    included_services: ['percepta', 'controller', 'controller_secondary', 'fail_safe', 'forecasting'],
  };
}

function exampleMap(site: DemoSite, draft: Draft): DeploymentMap {
  const check = { state: 'online', checked_at: draft.updated_at };
  const destinations = [{ id: 'softcps', name: 'SoftCPS server', placement: 'cloud', registered: true, check }];
  if (site.id === 'station' || site.id === 'garden-house') {
    destinations.push({ id: 'edge', name: site.name + ' · Edge server', placement: 'local', registered: true, check });
  }
  return {
    site_id: site.id, revision: draft.revision, destinations, links: [], warnings: [],
    components: servicesForDraft(draft).map(kind => {
      const host = destinations.find(destination => destination.placement === draft.services[kind])!;
      return {
        id: kind, name: kind, kind, destination_id: host.id, planned_destination_id: host.id, supported: true,
        state: kind === 'controller_secondary' ? 'awaiting_algorithm' : 'ready', planned: false,
      };
    }),
  };
}

export function ErmesindeDemoDeployment({ site, overrides, onPlacement }: {
  site: DemoSite;
  overrides: Partial<ServicePlacements>;
  onPlacement: (service: Service, machine: Placement) => void;
}) {
  const initial = examplePlan(site);
  const draft = { ...initial, services: { ...initial.services, ...overrides } };
  const [selected, setSelected] = useState<string>();
  const [machine, setMachine] = useState<Placement>();
  const machineId = 'demo-machine-' + useId().replaceAll(':', '');
  const screen = useRef<HTMLElement>(null);
  const width = useDeploymentWidth(screen);
  const map = exampleMap(site, draft);
  const layout = graphLayout(map, draft, 'telemetry', width);
  const flow = layout.edges.find(edge => 'route:' + edge.id === selected);
  const node = [...layout.nodes, ...layout.terminals].find(entry => entry.kind === selected);
  const service = servicesForDraft(draft).find(kind => kind === selected);
  const title = flow ? deploymentEdgeName(layout, flow) + ' · ' + flow.label : node?.name;
  const close = () => setSelected(undefined);

  return <section ref={screen} className="deployment-workspace demo-deployment" aria-label="Deployment">
    <header className="deployment-heading">
      <div><h2>Deployment</h2><p className="demo-deployment-note">Simulated deployment</p></div>
      <div className="deployment-legend" aria-label="Connection status">
        <span>Example activity</span><span className="configured-route">Route</span><span>Planned</span>
      </div>
    </header>
    <DeploymentDiagram layout={layout} width={width} housePlan collectorPlacement={draft.services.percepta}
      activeEdge={id => ['observations', 'request', 'decision', 'cycles', 'archive', 'write'].includes(id)}
      onOpenRoute={id => setSelected('route:' + id)}
      renderNode={(entry, x, y) => <DeploymentNode key={entry.id} node={entry} x={x} y={y}
        active={entry.state === 'Ready' || !entry.component}
        onClick={() => {
          setMachine(undefined);
          setSelected(entry.kind);
        }}/>} />
    {title && <Overlay title={title} onClose={close}>
      {service ? <form onSubmit={event => {
        event.preventDefault();
        if (machine) {
          onPlacement(service, machine);
          close();
        }
      }}>
        <div className="deployment-field">
          <label htmlFor={machineId}>Machine</label>
          <select id={machineId} value={machine ?? draft.services[service]} onChange={event => setMachine(event.target.value as Placement)}>
            {map.destinations.map(host => <option key={host.id} value={host.placement}>{host.name}</option>)}
          </select>
        </div>
        <p>{node?.state}</p>
        <button type="submit" className="btn primary" disabled={!machine || machine === draft.services[service]}>Save to demo plan</button>
      </form> : flow ? <>
        <dl className="cycle-fields">
          <div><dt>Transport</dt><dd>{({ http: 'HTTP', amqp: 'AMQP', storage: 'MongoDB' })[flow.channel]}</dd></div>
          {flow.id === 'observations' && <div><dt>Example grid import</dt><dd>{(site.load / 60).toFixed(2)} kWh</dd></div>}
        </dl>
        <ControlPreview stage={flow.id.replace(/^secondary-/, '')} />
      </> : node && <p>{sharedServices[node.kind]?.description || node.state}</p>}
    </Overlay>}
  </section>;
}
