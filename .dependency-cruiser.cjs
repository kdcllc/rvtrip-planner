/**
 * Layer rules from design/adr/0001-architecture.md. Paths are package-relative: this config runs
 * from the repo root (web app, src/) and from api/ (Functions, api/src/), so both sets live here.
 *
 * Web app layers (inner -> outer):
 *   domain (src/domain)            pure rules, no I/O
 *   utils/types (src/utils, src/types)  pure helpers and shared shapes
 *   services (src/services)        infrastructure: fetch, storage, maps, print
 *   hooks (src/hooks)              React state over services
 *   UI (src/components, src/features, src/app)  interfaces
 * API: functions (api/src/functions) are adapters over shared (api/src/shared).
 */
const { existsSync } = require("node:fs");

module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "domain-not-to-outer-layers",
      severity: "error",
      comment: "The domain imports no services, hooks or UI.",
      from: { path: "^src/domain" },
      to: { path: "^src/(services|hooks|components|features|app)/" },
    },
    {
      name: "domain-not-to-wire-types",
      severity: "error",
      comment:
        "The domain must not depend on API wire shapes (src/types/api). Existing uses are baselined; follow-up feature B removed them.",
      from: { path: "^src/domain" },
      to: { path: "^src/types/api" },
    },
    {
      name: "utils-not-to-outer-layers",
      severity: "error",
      comment: "Pure helpers import no services, hooks or UI.",
      from: { path: "^src/(utils|types)" },
      to: { path: "^src/(services|hooks|components|features|app)/" },
    },
    {
      name: "services-not-to-ui",
      severity: "error",
      comment: "Infrastructure services never import hooks or UI.",
      from: { path: "^src/services" },
      to: { path: "^src/(hooks|components|features|app)/" },
    },
    {
      name: "shared-components-not-to-features",
      severity: "error",
      comment: "Common components and hooks import no feature or app code.",
      from: { path: "^src/(components|hooks)" },
      to: { path: "^src/(features|app)/" },
    },
    {
      name: "api-shared-not-to-functions",
      severity: "error",
      comment: "API shared code never imports a function (trigger adapter).",
      from: { path: "^src/shared" },
      to: { path: "^src/functions" },
    },
    {
      name: "api-functions-not-to-each-other",
      severity: "error",
      comment: "Functions share code through src/shared, not by importing each other.",
      from: { path: "^src/functions/[^/]+$", pathNot: "\\.test\\.ts$" },
      to: { path: "^src/functions/[^/]+$" },
    },
    {
      name: "contract-is-self-contained",
      severity: "error",
      comment: "The API contract imports only zod and its own files; tests may also import vitest.",
      from: { path: "^src/contract", pathNot: "\\.test\\.ts$" },
      to: { pathNot: ["^src/contract", "(^|node_modules/)zod(/|$)"] },
    },
    {
      name: "core-no-cloud-or-db",
      severity: "error",
      comment: "API core logic knows nothing of Azure Functions, SQL or the adapter folders.",
      from: { path: "^src/core" },
      to: { path: ["(^|node_modules/)(@azure/functions|mssql)(/|$)", "^src/(shared|functions)(/|$)"] },
    },
    {
      name: "domain-contract-constants-only",
      severity: "error",
      comment:
        "The web domain may load only the contract's constants at runtime; type-only imports of schemas are fine.",
      from: { path: "^src/domain" },
      to: { path: "^api/src/contract/", pathNot: "^api/src/contract/constants\\.ts$" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    // The root tsconfig.json only holds references; the web app's paths live in tsconfig.app.json.
    tsConfig: { fileName: existsSync("tsconfig.app.json") ? "tsconfig.app.json" : "tsconfig.json" },
  },
};
