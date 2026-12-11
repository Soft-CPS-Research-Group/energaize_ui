# Development and configuration

## Local setup

Use Node.js 22 (`.nvmrc`) and run `npm ci` with the committed lockfile.
The automated checks below use test fixtures and require no connected services.

For connected development, use [`.env.example`](../.env.example) to create `.env`
when it is absent. Edit an existing `.env` in place. The example uses same-origin
API paths for server-managed sessions. Verify the [upstream targets](#services-and-proxies)
before connecting a browser. In particular, Vite still points Jobs, legacy
Training, Predictor and KPI at shared services. Use mocked tests or explicitly
configured test upstreams for isolated work.

After configuring the intended services, start `npm run dev` or
`npm run dev:console`. The latter runs the same app at `127.0.0.1:5177`.
Neither starts backends or creates accounts. To exercise scoped Training, run
`VITE_AI_TRAINING_ENABLED=true npm run dev` to enable it for that process. Keep
the flag out of shared `.env` files so it does not change Vitest fixture behavior.
See [Training](training.md). Restart Vite after editing environment values.

## Services and proxies

The following are Vite's current targets. Backend processes must be available at
those addresses or at the configured overrides.

| Browser prefix | Purpose | Development target | Override |
| --- | --- | --- | --- |
| `/community-api` | Accounts, RECs, sites and assets | `127.0.0.1:8017` | `COMMUNITY_PROXY_TARGET` |
| `/access-api` | Roles, grants and authorization | `127.0.0.1:8018` | `ACCESS_PROXY_TARGET` |
| `/telemetry-api` | Channels, bindings and stored readings | `127.0.0.1:8019` | `TELEMETRY_PROXY_TARGET` |
| `/flexibility-api` | Requests, calendars and prediction sources | `127.0.0.1:8020` | `FLEXIBILITY_PROXY_TARGET` |
| `/runtime-api` | Deployment plans, instances and Percepta inspection | `127.0.0.1:8021` | `RUNTIME_PROXY_TARGET` |
| `/ai-training-api` | Scoped Training workspaces | `127.0.0.1:8022` | `AI_TRAINING_PROXY_TARGET` |
| `/measurement-api` | Legacy Vite compatibility path | `193.136.62.78:8000` | `MEASUREMENT_PROXY_TARGET` |
| `/jobs-api` | Job Orchestrator compatibility | `193.136.62.78:8011` | Defined in `vite.config.ts` |
| `/training-api` | Legacy training/deploy API | `193.136.62.78:8000` | Defined in `vite.config.ts` |
| `/predictor-api` | Forecasting service | `193.136.62.78:8006` | Defined in `vite.config.ts` |
| `/kpi-api` | KPI service | `193.136.62.78:8007` | Defined in `vite.config.ts` |

The Jobs, legacy Training, predictor and KPI gateways check workspace access
through the Community session before forwarding requests. Setting a browser API
URL to another origin changes that request path and requires a compatible session
and cross-origin configuration.

Use `/telemetry-api` for current measurement reads. The packaged Nginx
config returns 410 on `/measurement-api/`. Connected AI Manager uses
`/ai-training-api` for scoped workspaces. The original Backend API on port 8000
has been retired on SoftCPS. The `/training-api` and Vite `/measurement-api`
entries describe compatibility routing for installations that still supply it.

Backend setup and API contracts are maintained in
[bounded-context-be](https://github.com/Soft-CPS-Research-Group/bounded-context-be).
Local sandbox data is optional. Seed and integration scripts under `scripts/`
write backend records, and some default to server addresses. Review their target
URLs and authentication requirements before using them in an isolated test
environment. They are not required for the normal frontend checks below.

## Checks

| Command | Scope |
| --- | --- |
| `npm run lint` | CI script using the root TypeScript configuration, which currently has an empty `files` list |
| `npm test` | React, API adapter and utility tests under `src/` |
| `npm run test:console` | Community model and transport tests under `tests/console/` |
| `npm run build` | Project type-check and production Vite build into `dist/` |
| `npm run preview` | Preview the built frontend from `dist/` |

Run the build for the application and Vite TypeScript project checks. If a local
configuration already enables connected Training, run
`VITE_AI_TRAINING_ENABLED=false npm test` to preserve the standard fixture behavior.

Test output is the source of current test counts. These documents do not record
passing counts from earlier revisions as guarantees for later changes.

## Packaging and publication

The Dockerfile uses Node 22 to build and Nginx to serve `dist/`. To include the
connected AI Manager, pass `VITE_AI_TRAINING_ENABLED=true` as a Docker build argument;
the repository's CI already does so. Other `VITE_*` values are frontend build-time
configuration, not Nginx startup settings.

The Nginx template accepts these upstream variables at container startup:
`COMMUNITY_API_URL`, `ACCESS_API_URL`, `TELEMETRY_API_URL`, `FLEXIBILITY_API_URL`,
`RUNTIME_API_URL`, `AI_TRAINING_API_URL`, `JOBS_API_URL`, `TRAINING_API_URL`,
`PREDICTOR_API_URL` and `KPI_API_URL`. Upstreams need to be reachable from the
container; its `127.0.0.1` is not the host or a sibling service.

The root Compose file is a legacy image/Watchtower launcher. Its `VITE_*` runtime
entries do not rebuild frontend settings. Coordinated server configuration belongs
to the [infrastructure repository](https://github.com/Soft-CPS-Research-Group/opeva_infra_services).

The [UI workflow](../.github/workflows/docker-publish.yaml) runs the frontend
checks and publishes a commit-SHA Docker image on pushes to `main` and manual
dispatch. Use the local checks for unpublished branches. Published images are
selected for rollout separately in the infrastructure repository.

## Visual assets

Application images and institutional logos are under `public/assets/`. Generated
Mediterranean illustrations are concepts, not photographs of the selected property
or measured equipment geometry. Scene selection and hotspots are implemented in
`public/console/mediterranean-scenes.js` and the community view modules. Preserve
their equipment matching and alignment when replacing an illustration.

Generation prompts and asset provenance are retained in
[provenance.json](mediterranean-ceramic/provenance.json),
[login-backgrounds.json](mediterranean-ceramic/login-backgrounds.json),
[ev-artwork.json](mediterranean-ceramic/ev-artwork.json),
[ev-artwork-v2.json](mediterranean-ceramic/ev-artwork-v2.json) and
[ev-station-v3.json](mediterranean-ceramic/ev-station-v3.json).
These are historical asset records, not a build manifest. Their original generator
paths describe the creation environment and are not setup dependencies. The current
assets, login rotation and charging animation are defined by application code.

The [REC Manager demo portrait](../public/assets/profiles/rec-manager.webp) is a
fictional account photo generated with the built-in ImageGen tool and encoded as
a 384 × 384 WebP. The application uses it when the demo account has no saved photo.

> Use case: photorealistic-natural. Generate a square profile photo for the fictional REC Manager demo account in an energy-community application. An approachable man in his early forties with dark, slightly wavy hair, subtle stubble and a relaxed smile, wearing a simple dark olive overshirt. Warm natural window light, authentic skin texture, calm softly blurred warm stone and sage background. Professional editorial headshot at eye level, centered head and shoulders, with generous space around the head for a circular crop. The expression and face should read clearly at small avatar sizes. One person only. No branding, text, frame or watermark.
