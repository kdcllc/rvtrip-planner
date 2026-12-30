# Architecture follow-ups (from ADR 0001)

Each item is a feature brief to start with `/feature`. Order is the recommended order. Every item
must keep `scripts/gate --scope full` green and should lower `design/baseline/counts.txt`.

## B. Shared zod contract and thin trips handler (recommended next)

**Why:** fixes three findings at once: domain code depends on wire types, `api/src/shared/types.ts`
is a hand-kept copy of `src/domain/trip/types.ts`, and request bodies reach SQL unvalidated.

**Scope:**
1. Add zod. Define the trip, stop and vehicle schemas once, in a module both `src/` and `api/`
   import (decide in the feature: a `shared/` package root or a path alias), and derive the
   TypeScript types with `z.infer`.
2. Parse every request body in `api/src/functions/trips.ts` and `vehicles.ts` with those schemas;
   reject bad input with 400.
3. Split `trips.ts` into a handler (parse, call, map to HTTP), a core with no `@azure/functions` or
   `mssql` import, and a repository in `api/src/shared/` that holds the SQL.
4. Remove `src/domain` -> `src/types/api` imports.

**Done when:** the `domain-not-to-wire-types` baseline entries are gone, `api/src/shared/types.ts`
no longer mirrors trip shapes by hand, the trips core has unit tests without an `mssql` mock, and
invalid trip bodies return 400. Then repeat step 3 for the other functions, one per feature.

## C. Break up AuthenticatedApp

**Why:** `src/app/AuthenticatedApp.tsx` is 2,014 lines with about 101 hooks and 40 imports, the main
source of change risk and merge conflicts.

**Scope:**
1. Move state and effects into feature hooks (`useTrips`, `useRouting`, `usePricing`, `useWeather`,
   names decided in the feature) next to their features.
2. Leave `AuthenticatedApp` as a composition shell that wires hooks to components.
3. Then split `src/features/trip/TripForm.tsx` (1,223 lines) and `StopFormFields.tsx` (807 lines) the
   same way, as a separate feature.

**Done when:** `AuthenticatedApp.tsx` is under about 300 lines, behaviour is unchanged (existing
tests pass without weakening; QA smoke on plan, edit, print and sync), and no new baseline entries.

## Smaller items (can be one feature, or folded into B or C)

1. Break the `api/src/shared/admin.ts` <-> `session.ts` cycle: move `isAdminEmail` into `config.ts`
   or a new `adminEmails.ts`.
2. `src/services/print/printTripPdf.tsx` imports `src/features/trip/TripPrintLayout.tsx`: move the
   layout into `src/services/print/`, or move the PDF entry point into the feature.
3. `src/utils/distance.ts` imports `routesService`: move the route-backed function into
   `src/services/maps/`, keep the pure maths in utils.
4. Move pure logic from `src/utils/` (`costCalculation`, `distance`, `date`) into `src/domain/`, and
   inject the clock instead of calling `Date.now()` directly.
5. Clear the 30 knip findings (unused exports and types).
6. Turn on `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` (extend
   `tsconfig.strict.json`), baselining existing errors first. Lowest priority.
