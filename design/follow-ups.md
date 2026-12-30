# Architecture follow-ups (from ADR 0001)

Each item is a feature brief to start with `/feature`. Order is the recommended order. Every item
must keep `scripts/gate --scope full` green and should lower `design/baseline/counts.txt`.

## B. Shared zod contract and thin trips handler (done 2026-12-30)

**Outcome:** `api/src/contract/` (zod) now defines the trip, stop, vehicle and API body shapes;
`api/src/shared/types.ts`, `src/types/api.ts` and `src/types/auth.ts` re-export them, and
`src/domain` no longer imports `src/types/api` (the four `domain-not-to-wire-types` baseline lines
drop when the gate ratchets after the commit). Trip and vehicle request bodies are parsed with the
schemas and bad input gets a 400. Trips is split into `api/src/functions/trips.ts` (handler),
`api/src/core/trips.ts` (use cases and the `TripsRepository` port) and
`api/src/shared/tripsRepository.ts` (SQL). Still open: the same split for the other functions, one
per feature.

## C. Break up AuthenticatedApp (recommended next)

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

## Smaller items (can be one feature, or folded into C)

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
7. Vehicle validation: with several faults in one garage body, the first 400 message can differ from
   before, because duplicate-id and default checks now run after the per-vehicle checks
   (`api/src/contract/vehicle.ts`). Accept/reject is unchanged.
8. When reading the body throws, `vehicles.ts` returns `INVALID_BODY` but `trips.ts` returns no
   code; align `trips.ts` (one line).
9. `FuelPriceResponse` in `src/domain/gas/travelPrices.ts` overlaps the contract's
   `GetFuelPricesResponse` (it is a narrower domain input type).
10. The trip path/body id mismatch in `api/src/functions/trips.ts` returns 400 without a code
    (unchanged behaviour, by design); add one only if a client needs it.
