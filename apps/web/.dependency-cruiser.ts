import type { IConfiguration } from "dependency-cruiser";

/**
 * The places in the server that are allowed to reach every slice: both build a
 * procedure caller out of the assembled routers — `server.ts` for server-side
 * calls, `prefetch.tsx` for the RSC options proxy — so importing modules is their
 * purpose. `prefetch.tsx` needs the static import: `dehydrate()` runs in the same
 * tick as the component, so a lazily awaited router would miss the pending-query
 * dehydration entirely.
 * Kept as a named constant because two rules below must exempt the same files, and
 * an inline `pathNot` copy in each of them would silently rot on a rename.
 */
const CALLER_FACTORY = "^src/server/core/trpc/(?:server[.]ts|prefetch[.]tsx)$";

const SERVER_SOURCE_ONLY = ["[.](?:spec|test)[.](?:ts|tsx)$"];

const config: IConfiguration = {
  extends: "@doxynix/config/depcruise-base.json",
  forbidden: [
    {
      comment:
        "This is an orphan module - it's likely not used (anymore?). Either use it or " +
        "remove it. If it's logical this module is an orphan (i.e. it's a config file), " +
        "add an exception for it in your dependency-cruiser configuration. By default " +
        "this rule does not scrutinize dot-files (e.g. .eslintrc.js), TypeScript declaration " +
        "files (.d.ts), tsconfig.json and some of the babel and webpack configs.",
      from: {
        orphan: true,
        pathNot: [
          "(^|/)[.][^/]+[.](?:js|cjs|mjs|ts|cts|mts|json)$",
          "[.]d[.]ts$",
          "(^|/)tsconfig[.]json$",
          "(^|/)(?:babel|webpack)[.]config[.](?:js|cjs|mjs|ts|cts|mts|json)$",
          "^src/tests/",
          "^src/instrumentation[.]ts$",
          "^src/instrumentation-client[.]ts$",
          // Source-text tests read their subject as a string, so `no-orphans` sees no inbound edge.
          "(?:^|[/.])motion(?:-consumers|-policy)?[.]test[.]ts$",
          "^src/instrumentation-client[.]test[.]ts$",
          "^src/sentry[.]edge[.]config[.]test[.]ts$",
          "^src/sentry[.]server[.]config[.]test[.]ts$",
          "^src/server/modules/analysis/tasks/analyze-repo[.]task[.]test[.]ts$",
          "^src/server/modules/analysis/tasks/analyze-pr[.]task[.]test[.]ts$",
          "^src/server/modules/analysis/tasks/generate-fix[.]task[.]test[.]ts$",
          "^src/server/modules/analysis/tasks/init[.]test[.]ts$",
          "^src/shared/lib/docs-integrity[.]test[.]ts$",
          // Consumed only by the manual prompt evaluation script outside src.
          "^src/server/modules/analysis/ai/prompt-eval[.]fixtures[.]ts$",
          "^src/server/modules/workspaces/workspace[.]router[.]test[.]ts$",
          "^src/app/\\[locale\\]/opengraph-image[.]tsx$",
          "^src/app/\\[locale\\]/\\(private\\)/dashboard/repo/\\[owner\\]/\\[name\\]/opengraph-image[.]tsx$",
          "^src/app/manifest[.]ts$",
          "^src/app/global-error[.]tsx$",
          "^src/app/api/\\[\\.\\.\\.[^\\]]+\\]/route[.]ts$",
          "^src/app/\\[locale\\]/\\[\\.\\.\\.[^\\]]+\\]/page[.]tsx$",
        ],
      },
      name: "no-orphans",
      severity: "error",
      to: {},
    },
    {
      comment: "Server modules: no imports between slices.",
      from: {
        path: "^src/server/modules/([^/]+)/",
        pathNot: SERVER_SOURCE_ONLY,
      },
      name: "no-cross-slice-imports",
      severity: "error",
      to: {
        path: "^src/server/modules/[^/]+/",
        pathNot: "^src/server/modules/$1/",
      },
    },
    {
      comment:
        "Server layering matrix. Rows may import columns. core/ and utils/ are peers on the infrastructure layer, domain/ sits above them holding concepts shared by several slices, and modules/ are the slices.\n" +
        "\n" +
        "               to:  core   utils  domain  modules\n" +
        "  from core/         -     yes      no      no\n" +
        "  from utils/       yes      -       no      no\n" +
        "  from domain/     yes     yes       -      no\n" +
        "  from modules/    yes     yes      yes    own slice only",
      from: {
        path: "^src/server/(?:core|domain|utils)/",
        pathNot: [...SERVER_SOURCE_ONLY, CALLER_FACTORY],
      },
      name: "no-lower-layer-to-module-imports",
      severity: "error",
      to: {
        path: "^src/server/modules/",
      },
    },
    {
      comment:
        "Server layering: core/ and utils/ are peers on the infrastructure layer, and neither may import domain/.",
      from: {
        path: "^src/server/(?:core|utils)/",
        pathNot: [...SERVER_SOURCE_ONLY, CALLER_FACTORY],
      },
      name: "infra-must-not-import-domain",
      severity: "error",
      to: {
        path: "^src/server/domain/",
      },
    },
    {
      comment:
        "Server layering: domain/ holds business concepts shared by several slices, so it must not import feature modules.",
      from: {
        path: "^src/server/domain/",
        pathNot: SERVER_SOURCE_ONLY,
      },
      name: "domain-must-not-reach-slices",
      severity: "error",
      to: {
        path: "^src/server/modules/",
      },
    },
  ],
  options: {
    reporterOptions: {
      archi: {
        collapsePattern:
          "^(?:packages|src|lib(s?)|app(s?)|bin|test(s?)|spec(s?))/[^/]+|node_modules/(?:@[^/]+/[^/]+|[^/]+)",
      },
      dot: {
        collapsePattern: "node_modules/(?:@[^/]+/[^/]+|[^/]+)",
      },
      text: {
        highlightFocused: true,
      },
    },
  },
};

export default config;
