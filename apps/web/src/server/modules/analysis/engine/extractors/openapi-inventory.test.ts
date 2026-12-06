import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/core/app-logger", () => ({
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

import { appLogger } from "@/server/core/app-logger";

import { OpenApiDiscoveryEngine } from "./openapi-inventory";

const SWAGGER_YAML = `
swagger: "2.0"
paths:
  /pets:
    get: {}
`;

const OPENAPI_YAML = `
openapi: 3.0.0
paths:
  /api/v1/users:
    get: {}
    post: {}
  /api/v1/users/{id}:
    delete: {}
`;

const OPENAPI_JSON = JSON.stringify({
  openapi: "3.0.0",
  paths: {
    "/users": { get: {}, post: {} },
    "/users/{id}": { delete: {} },
  },
});

describe("OpenApiDiscoveryEngine.collect / recognized documents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    {
      content: OPENAPI_YAML,
      name: "an OpenAPI 3 YAML document",
      operations: 3,
      path: "docs/openapi.yaml",
      paths: ["/api/v1/users", "/api/v1/users/{id}"],
    },
    {
      content: SWAGGER_YAML,
      name: "a Swagger 2 YAML document",
      operations: 1,
      path: "docs/swagger.yaml",
      paths: ["/pets"],
    },
    {
      content: OPENAPI_YAML,
      name: "a .yml document",
      operations: 3,
      path: "docs/openapi.yml",
      paths: ["/api/v1/users", "/api/v1/users/{id}"],
    },
    {
      content: OPENAPI_JSON,
      name: "an OpenAPI JSON document",
      operations: 3,
      path: "docs/openapi.json",
      paths: ["/users", "/users/{id}"],
    },
  ])("extracts $name", ({ content, operations, path, paths }) => {
    const inventory = OpenApiDiscoveryEngine.collect([{ content, path }]);

    expect(inventory).toEqual({
      estimatedOperations: operations,
      pathPatterns: paths,
      sourceFiles: [path],
    });
  });

  it("routes .json through JSON.parse, not the YAML superset", () => {
    // JSON.parse keeps the last of two duplicate keys; YAML.parse rejects them outright. Seeing
    // /last proves the .json suffix selects the JSON parser.
    const duplicateKeys =
      '{"openapi":"3.0.0","paths":{"/first":{"get":{}}},"paths":{"/last":{"post":{}}}}';

    // breaks when: the isJson branch is dropped and every document goes through YAML.parse.
    const inventory = OpenApiDiscoveryEngine.collect([
      { content: duplicateKeys, path: "docs/openapi.json" },
    ]);

    expect(inventory.sourceFiles).toEqual(["docs/openapi.json"]);
    expect(inventory.pathPatterns).toEqual(["/last"]);
    expect(inventory.estimatedOperations).toBe(1);
  });
});

describe("OpenApiDiscoveryEngine.collect / invalid documents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    {
      content: '["openapi: 3.0.0", "paths"]',
      name: "a top-level array",
      path: "docs/array.json",
    },
    {
      content: "# openapi: 3.0.0\n# paths",
      name: "a document that parses to null",
      path: "docs/empty.yaml",
    },
    {
      content: "openapi: 3.0.0\npaths:\n  - /a\n  - /b",
      name: "a paths value that is an array",
      path: "docs/array-paths.yaml",
    },
    {
      content: "openapi: 3.0.0\npaths: 42",
      name: "a paths value that is a scalar",
      path: "docs/scalar-paths.yaml",
    },
    {
      content: '"openapi: 3.0.0 paths"',
      name: "a body that parses to a scalar",
      path: "docs/scalar.yaml",
    },
    {
      content: "openapi: 3.0.0\n# paths is not declared",
      name: "a document without paths",
      path: "docs/openapi-no-paths.yaml",
    },
    {
      content: "openapi: 3.0.0\npaths:\n  users:\n    get: {}",
      name: "paths whose keys do not start with a slash",
      path: "docs/no-slash.yaml",
    },
  ])("ignores $name", ({ content, path }) => {
    // breaks when: a non-object body or a pathless document is added to the inventory and
    // Object.keys throws on the next line.
    const inventory = OpenApiDiscoveryEngine.collect([{ content, path }]);

    expect(inventory).toEqual({
      estimatedOperations: 0,
      pathPatterns: [],
      sourceFiles: [],
    });
  });

  it("treats a null body and a missing paths key as absent, not malformed", () => {
    // breaks when: the body/paths guards are removed and destructuring or Object.keys throws into
    // the catch, which would log these files as malformed named specs.
    const inventory = OpenApiDiscoveryEngine.collect([
      { content: "# openapi: 3.0.0\n# paths", path: "docs/openapi-null.yaml" },
      { content: "openapi: 3.0.0\n# paths", path: "docs/openapi-no-paths.yaml" },
    ]);

    expect(inventory.sourceFiles).toEqual([]);
    expect(appLogger.debug).not.toHaveBeenCalled();
  });

  it("skips a spec larger than the size limit", () => {
    // The header is inside the first 1000 chars, so only the size guard can reject this document.
    const content = `openapi: 3.0.0\npaths:\n  /huge:\n    get: {}\n${"x".repeat(6 * 1024 * 1024)}`;

    // breaks when: the 5 MB guard is removed and a pathological spec reaches the parser.
    const inventory = OpenApiDiscoveryEngine.collect([{ content, path: "docs/huge.yaml" }]);

    expect(inventory).toEqual({
      estimatedOperations: 0,
      pathPatterns: [],
      sourceFiles: [],
    });
    expect(appLogger.debug).toHaveBeenCalledWith({
      msg: "File size exceeds limit for OpenAPI scanning, skipped",
      path: "docs/huge.yaml",
    });
  });

  it("logs malformed specs only when the filename names the format", () => {
    const malformed = '{"openapi": "3.0.0", "paths":';

    // breaks when: the catch block stops distinguishing a named spec from an arbitrary malformed
    // JSON file, or the OR short-circuits before the openapi check.
    const inventory = OpenApiDiscoveryEngine.collect([
      { content: malformed, path: "docs/swagger.json" },
      { content: malformed, path: "docs/openapi.json" },
      { content: malformed, path: "docs/api.json" },
    ]);

    expect(inventory).toEqual({
      estimatedOperations: 0,
      pathPatterns: [],
      sourceFiles: [],
    });
    expect(appLogger.debug).toHaveBeenCalledTimes(2);
    expect(vi.mocked(appLogger.debug).mock.calls.map(([context]) => context)).toEqual([
      { msg: "Malformed OpenAPI spec ignored", path: "docs/swagger.json" },
      { msg: "Malformed OpenAPI spec ignored", path: "docs/openapi.json" },
    ]);
  });
});

describe("OpenApiDiscoveryEngine.collect / path and operation boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("counts only case-insensitive HTTP methods", () => {
    const content = `
openapi: 3.0.0
paths:
  /items:
    GET: {}
    Post: {}
    put: {}
    patch: {}
    delete: {}
    head: {}
    options: {}
    parameters: []
    x-internal: {}
`;

    // breaks when: the method allowlist is dropped (parameters/x-internal count) or lowercasing is.
    const inventory = OpenApiDiscoveryEngine.collect([{ content, path: "docs/http.yaml" }]);

    expect(inventory.estimatedOperations).toBe(7);
    expect(inventory.pathPatterns).toEqual(["/items"]);
  });

  it("keeps a path whose operation map is not an object", () => {
    const content = `
openapi: 3.0.0
paths:
  /null-ops: null
  /scalar-ops: "get"
`;

    // breaks when: the typeof guard is dropped and Object.keys("get") counts characters as methods.
    const inventory = OpenApiDiscoveryEngine.collect([{ content, path: "docs/odd.yaml" }]);

    expect(inventory.pathPatterns).toEqual(["/null-ops", "/scalar-ops"]);
    expect(inventory.estimatedOperations).toBe(0);
  });

  it("deduplicates a shared path and sums its operations across files", () => {
    const first = "openapi: 3.0.0\npaths:\n  /shared:\n    get: {}\n";
    const second =
      "openapi: 3.0.0\npaths:\n  /shared:\n    post: {}\n  /only-second:\n    get: {}\n";

    const inventory = OpenApiDiscoveryEngine.collect([
      { content: first, path: "docs/a.yaml" },
      { content: second, path: "docs/b.yaml" },
    ]);

    expect(inventory.pathPatterns).toEqual(["/only-second", "/shared"]);
    expect(inventory.estimatedOperations).toBe(3);
    expect(inventory.sourceFiles).toEqual(["docs/a.yaml", "docs/b.yaml"]);
  });

  it("sorts paths numerically and case-insensitively", () => {
    const content =
      "openapi: 3.0.0\npaths:\n  /v10:\n    get: {}\n  /V2:\n    get: {}\n  /v1:\n    get: {}\n";

    // breaks when: the comparator loses `numeric` or `sensitivity: base`.
    const inventory = OpenApiDiscoveryEngine.collect([{ content, path: "docs/sort.yaml" }]);

    expect(inventory.pathPatterns).toEqual(["/v1", "/V2", "/v10"]);
  });

  it.each([
    { name: "a source file", path: "src/api.ts" },
    { name: "a Markdown file", path: "docs/openapi.md" },
    { name: "a text file", path: "docs/openapi.txt" },
  ])("skips $name even when its body looks like a spec", ({ path }) => {
    // breaks when: the extension gate falls through to the content heuristic.
    const inventory = OpenApiDiscoveryEngine.collect([{ content: OPENAPI_YAML, path }]);

    expect(inventory.sourceFiles).toEqual([]);
  });

  it("stops after twenty recognized source files", () => {
    const files = Array.from({ length: 21 }, (_, index) => ({
      content: `openapi: 3.0.0\npaths:\n  /p${index}:\n    get: {}\n`,
      path: `docs/spec-${index}.yaml`,
    }));

    // breaks when: the cap is removed or checked before the twentieth file is recorded.
    const inventory = OpenApiDiscoveryEngine.collect(files);

    expect(inventory.sourceFiles).toHaveLength(20);
    expect(inventory.sourceFiles.at(-1)).toBe("docs/spec-19.yaml");
    expect(inventory.pathPatterns).toContain("/p19");
    expect(inventory.pathPatterns).not.toContain("/p20");
  });
});
