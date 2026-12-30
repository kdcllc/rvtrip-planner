# ADR 0001: Architecture style

- Status: accepted
- Date: 2026-12-30
- Hosting: functions (Azure Static Web App + managed Azure Functions, Azure SQL)

## Context

RV Trip Planner is one React/Vite single-page app (`src/`) plus one Azure Functions API (`api/`)
over one Azure SQL database, deployed together with `azd` on a $0/month steady-state budget
(`PLAN.md`). One small team owns everything; load is low and bursty. Nothing points to splitting
into separate services: there is one database, one deploy unit and no team boundary.

Measured on 2026-12-30:

1. `src/app/AuthenticatedApp.tsx` is 2,014 lines with about 101 React hooks and imports 40 modules.
2. `src/domain` imports wire types from `src/types/api` (4 files).
3. `api/src/shared/types.ts` is a hand-kept structural copy of `src/domain/trip/types.ts`.
4. API request bodies are read with `JSON.parse` and no schema check.
5. API function handlers run SQL directly (for example 19 query sites in `api/src/functions/trips.ts`).
6. `src/services/print/printTripPdf.tsx` imports UI; `src/utils/distance.ts` imports a service.
7. `api/src/shared/admin.ts` and `api/src/shared/session.ts` import each other (a cycle).

## Decision

A **modular monolith**: one app and one API, with internal layers and contexts whose import
directions are checked by tools. The API follows the serverless rule that a trigger only parses
input and calls code that knows nothing about Azure Functions.

Rejected: separate services per context (no team or scaling evidence; it would break the $0
budget and the single `azd` deploy). Revisit if a context needs its own scaling or deploy cadence,
or a second team takes ownership of one.

## Layers

Mapped onto the existing folders (see `design/layout.txt`); there is no separate application layer
yet.

| Layer | Web app (`src/`) | API (`api/src/`) |
| --- | --- | --- |
| domain | `domain/`, `utils/`, `types/` | (none yet; follow-up B adds a core) |
| infrastructure | `services/`, `config/` | `shared/` |
| interfaces | `hooks/`, `components/`, `features/`, `app/`, `main.tsx` | `functions/` |

## Bounded contexts

| Context | Responsibility | Public API (the only thing others may use) |
| --- | --- | --- |
| trip | Trips, stops, timeline, sync merge, print model | `src/domain/trip`, `api/src/functions/trips.ts` |
| vehicle | Vehicle profiles and the garage (up to 10 per account) | `src/domain/vehicle`, `api/src/functions/vehicles.ts` |
| gas | Fuel prices and travel cost | `src/domain/gas`, `src/services/gas`, `api/src/functions/fuelPrices.ts` |
| weather | Forecasts and climate along the route | `src/domain/weather`, `src/services/weather` |
| routing and maps | Geocoding, routes, map display and capture | `src/services/maps`, `src/services/geocoding`, `src/features/map` |
| identity and admin | Sign-up, login, sessions, invites, admin | `api/src/shared/session.ts`, `api/src/shared/admin.ts`, `src/services/auth` |

## Allowed dependencies

- Web app: `interfaces` -> `infrastructure` -> `domain`. In detail:
  - `domain`, `utils`, `types` import no services, hooks or UI.
  - `domain` does not import API wire shapes from `src/types/api`.
  - `services` import no hooks or UI.
  - `components` and `hooks` import no `features` or `app` code.
- API: `functions` -> `shared`; `shared` never imports `functions`; functions do not import each
  other (tests excepted).
- No circular imports anywhere.

Everything not listed is forbidden.

## Fitness functions

Each rule above is enforced by a tool, not by review. Existing violations are recorded in
`design/baseline/` and may only go down.

| Rule | Tool | Config path |
| --- | --- | --- |
| Layer and context import direction, no cycles | dependency-cruiser | `.dependency-cruiser.cjs` |
| Files sit in a layer folder; naming and test locations | software-design layout check | `design/layout.txt` |
| Unused files and exports | knip | `knip.json` |
| Types (`strict`) | tsc | `tsconfig.app.json`, `api/tsconfig.json` |
| Lint | ESLint | `eslint.config.js` |
| Gate on stop, pre-push and CI | software-design gate | `.claude/settings.json`, `lefthook.yml`, `.github/workflows/software-design-typescript.yml` |

## Consequences

- New code cannot add a layer violation or cycle without the gate failing; the 7 baselined
  dependency violations and 30 knip findings are known debt.
- Thin API handlers and a shared contract need refactors, tracked as follow-up features in
  `design/follow-ups.md` (B: shared zod contract and thin trips handler, C: break up
  `AuthenticatedApp`, plus smaller items).
- The API has no testable core yet; until B lands, handler tests keep mocking `mssql`.
