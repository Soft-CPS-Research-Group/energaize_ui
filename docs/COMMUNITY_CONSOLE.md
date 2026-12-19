# Community Console

The REC Manager and consumer workspaces run inside the same React application as
the AI, predictor and KPI areas. They share authentication, profile photos, account
controls and the institutional footer. For setup, see [development](development.md).

## Navigation and access

REC Managers select a community and inspect its homes, equipment, contracts,
flexibility and deployment settings. Consumers see their accessible homes and
equipment, including a vehicle garage and flexibility requests. Site selection
does not grant ownership of a vehicle; equipment access is checked separately.

Community stores inventory and relationships. Access Control supplies grants and
authorization decisions. The backend authorizes requests; hiding a control in the
browser is not an authorization boundary.

The main routes are `/communities` and `/app/community/*`. `CommunityWorkspace`
mounts the community view modules compiled by `config/communityRuntime.ts` and
adds React components for measurements, calendars and deployment. Its Shadow DOM
isolates community styles. `public/console/` remains active application code.

## Inventory and equipment

Community, site and equipment forms save through the relevant backend and refresh
the displayed data after success. Equipment includes meters, PV, batteries,
chargers, vehicles and appliances. Repeated equipment types are grouped in the
overview, with individual items available from that group. The equipment view
offers topology and list navigation; equipment detail exposes its measurements
and configuration.

Site settings include identity, location, grid connection, limits and contracts.
The deployment view shows the associated machine and service placement. A machine
association is distinct from observed connectivity or a running service.

Inventory changes can leave configuration reviews for dependent services.
Recording a review confirmation does not itself deploy those services. Versioned
editors retain unsaved input when a concurrent change is detected; see
[concurrent editing](concurrent-editing.md).

## Measurements and charts

Telemetry owns channel profiles, units and stored-reading bindings. The UI reads
bound history through `/telemetry-api/api/measurements`. Binding a channel identifies
its database, collection and field explicitly. Tags and inventory IDs alone do
not establish that mapping.

Site and equipment charts share the React plotting components. They offer time
windows, calendar selection, zoom, refresh and Live mode. Missing values remain
missing; energy and power retain their configured units. Source-generated markers
are preserved. Live mode polls stored readings rather than subscribing to RabbitMQ.
Refresh failures and historical data must remain distinguishable from fresh data.

The Measurement explorer previews authorized sources without assigning them to a
site. Linking or unlinking a stored-reading source is a separate configuration
operation. Source availability, an enabled collection channel and a valid
measurement binding describe different states.

Long-window charts can use downsampled visual envelopes. Use the backend's raw
series contract for calculations; plotted envelopes are not an energy integral or
a KPI calculation API. Use `/telemetry-api` for current data. The legacy
`/measurement-api` path remains in development compatibility code and returns
410 in the packaged gateway.

## Flexibility

The calendar presents saved equipment requests and prediction information, with
equipment filters, recurring and one-off windows, request history and constraint
editors. The Flexibility backend owns persistence and source-selection semantics.
See its contracts before changing recurrence, cancellation or selection behavior.

An availability request or forecast is not evidence of physical execution.
Managers' visibility of requests does not imply permission to create requests on
another person's behalf. Errors, overlapping requests and missing community
associations have explicit UI states.

## Deployment

Open a house's **Deployment** tab to inspect the service plan and runtime state.
Drafts and review describe proposed placements. Observed instances describe
runtime state. A reviewed launch can apply Percepta and the selected Inference
and Fail-safe roles according to backend capabilities. A shared cloud Predictor runs
independently of the house plan. **Forecasts received** requires recent house
cycles and a native publication or a current receipt for that publication.
**Received forecasts** can read that exact publication from Telemetry when
it has left the recent messages. Saving a current house plan records
the plan. The legacy draft workflow can bind a model and apply the collector
after a placement move. Preserve this distinction in compatibility changes.

For a site with a reviewed simulation, open **Primary inference** to choose
the algorithm or **Secondary inference** to choose the shadow or turn it off.
**Save** updates the comparison on the next cycle. Selecting the current
shadow as primary swaps the roles. For batteries and chargers, open **3 · Proposal**
and select **Compare proposals** to inspect the same cycle in house messages.
For a skipped battery proposal, **View cycle** shows the missing or invalid input.
A withheld battery assessment displays the limiting condition. These simulations
never authorize dispatch.

**Fail-safe supervisor** has one mode selector. **Off**, **Observe** and
**Enforce** save directly to the house draft. **Enforce** is only available
when Runtime authorizes that mode. Editing the draft does not launch a service,
dispatch a command or change the separate simulation.

1. In REC Manager, open the house's **Deployment** map. Drag a service or use
   Shift+F10 to change placement. Sites without a reviewed simulation retain
   the inference plan editor for machine, model and execution settings.
2. Open Percepta on the map. Follow **Next: house data**, **Next: review** and
   **Generate configuration**. Generation saves collection settings and the
   plan revision, then requests a preview. Review the channels, services,
   destinations and warnings before launch.
3. Use **Deploy house** and confirm any reported move or replacement. Wait for
   the Runtime operation result, then inspect the observed service instances.

Use the reported archive owner when drawing service links. The deployment graph
shows the Telemetry archive queue and Mongo write links when Telemetry owns the
archive. Archived cycles are read through
`GET /telemetry-api/api/measurements/sites/{site_id}/cycle-archive` even when
Runtime owns the archive. Recent Percepta captures are a separate Runtime view.

Percepta's service manager provides source, equipment measurement and actuator
definition editors. Saving an actuator definition does not send an equipment
command. Configuration editing, generation and runtime actions are distinct
operations. Apply changes through the available service controls and review their
reported results. The planning workspace handles service placement and reviewed
launch. Model activation follows its own backend workflow.

### Percepta messages

REC Manager → community → house → **Deployment** → **Percepta messages** opens the
recent persisted output. The refresh interval follows the configured or reported
cycle length, rounded and bounded to 15–900 seconds, with a 60-second default.
The viewer supports pause, search, pinned selection, section/JSON views, copy and
download.

It reads `/runtime-api/api/runtime/percepta/sites/{site_id}/messages`. The backend
resolves the source from the authorized site. For the collection engine it serves
captures associated with the applied configuration. The legacy Mongo path uses
the site's `percepta-mongo` reference or applied configuration. The backend owns
the source selection, capture and credentials.

The message timestamp belongs to the stored Percepta output. A successful refresh
does not prove that every measurement is valid or that inference consumed it.
No-source, empty, stale and failed states are separate. The viewer does not consume
queues, start collectors or change deployment settings.

## Related documentation

- [Activity](activity.md): account-adjacent timeline and configuration review scope.
- [Concurrent editing](concurrent-editing.md): retained drafts and version conflicts.
- [Backend reference](https://github.com/Soft-CPS-Research-Group/bounded-context-be/tree/main/docs/backend-reference):
  Community, Access, Telemetry, Flexibility and Runtime contracts.
- [Percepta integration](https://github.com/Soft-CPS-Research-Group/bounded-context-be/tree/main/docs/percepta):
  collection configuration, health and runtime behavior.
