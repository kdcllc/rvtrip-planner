# Architecture follow-ups (from ADR 0001)

Each item is a feature brief to start with `/feature`. Order is the recommended order. Every item
must keep `scripts/gate --scope full` green and should lower `design/baseline/counts.txt`.

## B. Shared zod contract and thin trips handler (done 2026-12-30)

**Outcome:** `api/src/contract/` (zod) now defines the trip, stop, vehicle and API body shapes;
`api/src/shared/types.ts`, `src/types/api.ts` and `src/types/auth.ts` re-export them, and
`src/domain` no longer imports `src/types/api` (the four `domain-not-to-wire-types` baseline lines
were dropped in commit `2b191e7`). Trip and vehicle request bodies are parsed with the
schemas and bad input gets a 400. Trips is split into `api/src/functions/trips.ts` (handler),
`api/src/core/trips.ts` (use cases and the `TripsRepository` port) and
`api/src/shared/tripsRepository.ts` (SQL). Still open: the same split for the other functions, one
per feature.

## C. Break up AuthenticatedApp (done 2026-12-30)

**Outcome:** `src/app/AuthenticatedApp.tsx` is now only the loader (198 lines, was 2,014) and
`src/app/Planner.tsx` (230 lines) is the composition shell. State and effects moved into
`src/features/trip/` (`useTripsPersistence`, `useStopFocus`, `useStopEditing`,
`useTripFuelPricing`, `useTripTotals`, `useTripExports`, `useTripActions`) and
`src/features/weather/useStopWeather.ts`, with timing constants in
`src/features/trip/plannerTiming.ts` and JSX in `PlannerHeader.tsx` and `TripSummaryCard.tsx`. The
work added 37 hook tests and left the existing app tests unchanged. Browser smoke of plan, edit, print and sync was not run; do it before deploy.

## Split TripForm and StopFormFields (done 2026-12-30)

**Outcome:** `src/features/trip/TripForm.tsx` is 213 lines (was 1,223) and `StopFormFields.tsx` is
271 (was 807). The work added `siteTypes.ts`, `stopFormSummary.ts`, `stopFormMapping.ts`,
`useStopAddressLookup.ts`, `useStopDrawer.ts`, `useStopsCarousel.ts`, `FormSection.tsx`,
`StopAddressField.tsx`, `StopStaySection.tsx`, `StopNotesSection.tsx`, `StopCostsSection.tsx`,
`StopCard.tsx` and `StopsSelectionBar.tsx` in `src/features/trip/`, each at most 300 lines, plus 36
unit tests (`stopFormSummary.test.ts`, `stopFormMapping.test.ts`). Existing tests are unchanged and
base-vs-new renders showed identical markup. The smaller items below are next.

## Smaller items (can be one feature)

1. **Done (2026-12-30):** a stop could stay `geocoding` because marking it `geocoding` re-ran the
   geocode effect, whose cleanup cancelled the in-flight result. `src/features/trip/useStopEditing.ts`
   now cancels only on unmount, skips a result whose stop was removed or re-addressed, runs one
   more pass for stops added meanwhile, and geocodes each id+address once (manual entries without
   coordinates no longer loop). Tests cover the `ready`, `error`, manual and re-addressed cases.
2. **Done (2026-12-30):** broke the `api/src/shared/admin.ts` <-> `session.ts` cycle:
   `isAdminEmail` is now in `api/src/shared/adminEmails.ts`.
3. **Done (2026-12-30):** the print layout moved to `src/services/print/TripPrintLayout.tsx`, next
   to `printTripPdf.tsx`, so the service no longer imports from `src/features/`.
4. **Done (2026-12-30):** the route-backed distance function is in
   `src/services/maps/tripDistances.ts`; the pure maths is in `src/domain/trip/distance.ts`.
5. **Done (2026-12-30):** `costCalculation`, `distance` and `date` moved from `src/utils/` to
   `src/domain/trip/`, and `src/domain` does not call `Date.now()`.
6. **Done (2026-12-30):** cleared the knip findings (commit `bf4a9b6`); the baseline in
   `design/baseline/counts.txt` is now empty.
7. Turn on `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` (extend
   `tsconfig.strict.json`), baselining existing errors first. Lowest priority.
8. Vehicle validation: with several faults in one garage body, the first 400 message can differ from
   before, because duplicate-id and default checks now run after the per-vehicle checks
   (`api/src/contract/vehicle.ts`). Accept/reject is unchanged.
9. When reading the body throws, `vehicles.ts` returns `INVALID_BODY` but `trips.ts` returns no
   code; align `trips.ts` (one line).
10. `FuelPriceResponse` in `src/domain/gas/travelPrices.ts` overlaps the contract's
    `GetFuelPricesResponse` (it is a narrower domain input type).
11. The trip path/body id mismatch in `api/src/functions/trips.ts` returns 400 without a code
    (unchanged behaviour, by design); add one only if a client needs it.
12. `handleImportTrips` resumes one microtask after the version and saved-trip refs update
    (`await importIntoAccount`); no user-visible effect found.
13. `src/features/weather/useStopWeather.test.tsx` does not assert error removal by `clearStop` or
    `reset`, or the refetch after `reset`.
    **Done (2026-12-30):** now asserted (`useStopWeather.test.tsx:61-102`, commit `8d94d75`).
14. Pre-existing: editing a stop turns a cost of 0 into an empty field (`stopToFormValues` in
    `src/features/trip/stopFormMapping.ts`, behaviour kept from the old `openEditDrawer`), so saving
    drops the 0.
    **Done (2026-12-30):** `stopToFormValues` keeps a cost of 0, covered by the
    `zero costs` test in `src/features/trip/stopFormMapping.test.ts`.
15. Possible flaky test: `src/__tests__/landing-admin-flow.test.tsx:152` (invite param stripped from
    the URL) failed once in a repeat loop; not reproduced in 15 runs on `feat/tripform-breakup` or
    on `master`.
    **Done (2026-12-30):** the assertion now waits with `waitFor` for the param to be
    stripped (commit `8d94d75`).
