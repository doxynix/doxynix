import { describe, expect, it } from "vitest";

import type { FileSignals, FrameworkFact, TechCategory, TechFact } from "./discovery.types";
import { FactCollector } from "./fact-collector";

const EMPTY_ROUTE_INVENTORY = {
  estimatedOperations: 0,
  frameworks: [],
  httpRoutes: [],
  rpcProcedures: 0,
  source: "extracted" as const,
  sourceFiles: [],
};

function makeSignals(path: string, overrides: Partial<FileSignals> = {}): FileSignals {
  return {
    analysisMode: "heuristic",
    apiSurface: 0,
    complexityMetrics: { complexity: 0, maxNesting: 0 },
    confidence: 60,
    entrypointHint: false,
    exports: 0,
    imports: [],
    path,
    source: "extraction",
    ...overrides,
  };
}

function collectFiles(
  files: Array<{ content: string; path: string }>,
  signalsByFile: Array<[string, FileSignals]> = [],
) {
  return FactCollector.collect(files, undefined, new Map(signalsByFile));
}

function findFact(facts: TechFact[], name: string): TechFact | undefined {
  return facts.find((fact) => fact.name === name);
}

describe("FactCollector.collect", () => {
  it("returns an empty list for no input", () => {
    expect(FactCollector.collect([])).toEqual([]);
  });

  it("parses package.json dependencies into framework facts", () => {
    const facts = collectFiles([
      {
        content: JSON.stringify({
          dependencies: { hono: "^4.0.0", react: "^19.0.0" },
          devDependencies: {},
          name: "example",
          scripts: { build: "tsc" },
        }),
        path: "package.json",
      },
    ]);

    expect(findFact(facts, "Hono")).toEqual({
      category: "Framework",
      confidence: 95,
      name: "Hono",
    });
    expect(findFact(facts, "React")).toEqual({
      category: "UI/Styling",
      confidence: 95,
      name: "React",
    });
  });

  it("parses pom.xml artifact ids and group ids into framework facts", () => {
    const facts = collectFiles([
      {
        content:
          "<project><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>",
        path: "pom.xml",
      },
    ]);

    expect(findFact(facts, "Spring Boot")).toEqual({
      category: "Framework",
      confidence: 92,
      name: "Spring Boot",
    });
  });

  it("parses csproj package references into framework facts", () => {
    const facts = collectFiles([
      {
        content:
          '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Hono" Version="4.0.0" /></ItemGroup></Project>',
        path: "src/App.csproj",
      },
    ]);

    expect(findFact(facts, "Hono")).toEqual({
      category: "Framework",
      confidence: 92,
      name: "Hono",
    });
  });

  it("parses requirements.txt entries into framework facts", () => {
    const facts = collectFiles([
      { content: "flask\nfastapi\nrequests\n", path: "requirements.txt" },
    ]);

    expect(findFact(facts, "Flask")?.confidence).toBe(88);
    expect(findFact(facts, "FastAPI")?.confidence).toBe(88);
  });

  it("parses go.mod dependencies into framework facts", () => {
    const facts = collectFiles([
      {
        content:
          "module example.com/app\n\ngo 1.22\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.1\n\tgithub.com/labstack/echo v4.0.0\n)\n",
        path: "go.mod",
      },
    ]);

    expect(findFact(facts, "Gin")?.confidence).toBe(88);
    expect(findFact(facts, "Echo")?.confidence).toBe(88);
  });

  it("parses cargo.toml dependencies into framework facts", () => {
    const facts = collectFiles([
      {
        content: '[dependencies]\nactix-web = "4.0"\ntokio = { version = "1" }\n',
        path: "cargo.toml",
      },
    ]);

    expect(findFact(facts, "Actix Web")).toEqual({
      category: "Framework",
      confidence: 88,
      name: "Actix Web",
    });
  });

  it("parses composer.json require sections into framework facts", () => {
    const facts = collectFiles([
      {
        content: '{"require":{"laravel/framework":"^10.0"},"require-dev":{"phpunit/phpunit":"^9"}}',
        path: "composer.json",
      },
    ]);

    expect(findFact(facts, "Laravel")).toEqual({
      category: "Framework",
      confidence: 94,
      name: "Laravel",
    });
  });

  it("derives facts from signals: framework hints and imports", () => {
    const facts = collectFiles(
      [{ content: "", path: "src/app.ts" }],
      [
        [
          "src/app.ts",
          makeSignals("src/app.ts", {
            frameworkHints: [
              { category: "framework", confidence: 80, name: "Fastify", sources: ["src/app.ts"] },
            ],
            imports: ["hono"],
          }),
        ],
      ],
    );

    expect(findFact(facts, "Fastify")).toEqual({
      category: "Framework",
      confidence: 80,
      name: "Fastify",
    });
    expect(findFact(facts, "Hono")).toEqual({
      category: "Framework",
      confidence: 72,
      name: "Hono",
    });
  });

  it("detects policy path facts for CI, docker, and terraform files", () => {
    const facts = collectFiles([
      { content: "", path: "repo/.github/workflows/ci.yml" },
      { content: "", path: "Dockerfile" },
      { content: "", path: "infra/main.tf" },
    ]);

    expect(findFact(facts, "GitHub Actions")).toEqual({
      category: "CI/CD",
      confidence: 100,
      name: "GitHub Actions",
    });
    expect(findFact(facts, "Docker")).toEqual({
      category: "Infrastructure",
      confidence: 100,
      name: "Docker",
    });
    expect(findFact(facts, "Terraform")).toEqual({
      category: "Infrastructure",
      confidence: 100,
      name: "Terraform",
    });
  });

  it("adds an OpenAPI fact when the route inventory source is openapi", () => {
    const facts = FactCollector.collect([], {
      configs: [],
      frameworkFacts: [],
      routeInventory: {
        estimatedOperations: 0,
        frameworks: [],
        httpRoutes: [],
        rpcProcedures: 0,
        source: "openapi",
        sourceFiles: ["openapi.json"],
      },
    });

    expect(findFact(facts, "OpenAPI")).toEqual({
      category: "Framework",
      confidence: 92,
      name: "OpenAPI",
    });
  });

  it("detects 1C:Enterprise files by path", () => {
    const facts = collectFiles([{ content: "", path: "src/catalogs/products.os" }]);

    expect(findFact(facts, "1C:Enterprise")).toEqual({
      category: "Language",
      confidence: 95,
      name: "1C:Enterprise",
    });
  });

  it("returns facts sorted by confidence descending", () => {
    const facts = collectFiles([
      {
        content: JSON.stringify({
          dependencies: { hono: "^4.0.0", react: "^19.0.0" },
          name: "example",
          scripts: {},
        }),
        path: "package.json",
      },
      { content: "", path: "Dockerfile" },
    ]);

    for (let index = 1; index < facts.length; index += 1) {
      const prev = facts[index - 1];
      const current = facts[index];
      if (prev == null || current == null) {
        continue;
      }
      expect(prev.confidence).toBeGreaterThanOrEqual(current.confidence);
    }
  });

  it("maps every framework category onto a tech category", () => {
    const expectedCategories: Array<[FrameworkFact["category"], TechCategory]> = [
      ["api", "Framework"],
      ["cloud", "Cloud"],
      ["database", "Database"],
      ["framework", "Framework"],
      ["infrastructure", "Infrastructure"],
      ["orm", "ORM"],
      ["testing", "Testing"],
      ["tooling", "CI/CD"],
      ["ui", "UI/Styling"],
      ["runtime", "Framework"],
    ];
    const frameworkFacts = expectedCategories.map(([category], index) => ({
      category,
      confidence: 90,
      name: `Stack ${index}`,
      sources: ["src/app.ts", "src/server.ts"],
    }));

    const facts = FactCollector.collect([], {
      configs: [],
      frameworkFacts,
      routeInventory: EMPTY_ROUTE_INVENTORY,
    });

    for (const [index, [, expectedCategory]] of expectedCategories.entries()) {
      expect(findFact(facts, `Stack ${index}`)?.category).toBe(expectedCategory);
    }
  });

  it("falls back to the library category for an unknown framework category", () => {
    const facts = FactCollector.collect([], {
      configs: [],
      frameworkFacts: [
        {
          category: "mystery" as FrameworkFact["category"],
          confidence: 90,
          name: "Mystery Stack",
          sources: ["src/app.ts", "src/server.ts"],
        },
      ],
      routeInventory: EMPTY_ROUTE_INVENTORY,
    });

    expect(findFact(facts, "Mystery Stack")?.category).toBe("Library");
  });

  it("detects build, infra, mobile, and styling facts from file names", () => {
    const facts = collectFiles([
      { content: "", path: "infra/main.tf" },
      { content: "", path: "scripts/release.ts" },
      { content: "{}", path: "package.json" },
      { content: "", path: ".gitlab-ci.yml" },
      { content: "", path: "docker-compose.yml" },
      { content: "", path: "ansible.cfg" },
      { content: "", path: "capacitor.config.ts" },
      { content: "", path: "expo.json" },
      { content: "", path: "k8s/deployment.yaml" },
      { content: "", path: "tailwind.config.ts" },
    ]);

    expect(findFact(facts, "Infrastructure as Code")).toEqual({
      category: "Infrastructure",
      confidence: 84,
      name: "Infrastructure as Code",
    });
    expect(findFact(facts, "Build Tooling")).toEqual({
      category: "CI/CD",
      confidence: 70,
      name: "Build Tooling",
    });
    expect(findFact(facts, "Configuration-Driven Setup")).toEqual({
      category: "Infrastructure",
      confidence: 66,
      name: "Configuration-Driven Setup",
    });
    expect(findFact(facts, "GitLab CI")?.confidence).toBe(100);
    expect(findFact(facts, "Docker Compose")?.confidence).toBe(100);
    expect(findFact(facts, "Ansible")?.confidence).toBe(100);
    expect(findFact(facts, "Capacitor")?.confidence).toBe(100);
    expect(findFact(facts, "Expo")?.confidence).toBe(100);
    expect(findFact(facts, "Kubernetes")?.confidence).toBe(100);
    expect(findFact(facts, "Tailwind CSS")?.confidence).toBe(100);
  });

  it("parses multiple csproj item groups and package references", () => {
    const facts = collectFiles([
      {
        content: [
          '<Project Sdk="Microsoft.NET.Sdk">',
          "  <ItemGroup>",
          '    <PackageReference Include="Hono" Version="4.0.0" />',
          '    <PackageReference Include="Express" Version="4.0.0" />',
          "  </ItemGroup>",
          "  <ItemGroup>",
          '    <PackageReference Include="Fastify" Version="4.0.0" />',
          "  </ItemGroup>",
          "</Project>",
        ].join("\n"),
        path: "src/App.csproj",
      },
    ]);

    expect(findFact(facts, "Hono")?.confidence).toBe(92);
    expect(findFact(facts, "Express")?.confidence).toBe(92);
    expect(findFact(facts, "Fastify")?.confidence).toBe(92);
  });

  it("parses multiple maven dependencies", () => {
    const facts = collectFiles([
      {
        content: [
          "<project><dependencies>",
          "<dependency><groupId>org.springframework.boot</groupId>",
          "<artifactId>spring-boot-starter-web</artifactId></dependency>",
          "<dependency><groupId>io.quarkus</groupId>",
          "<artifactId>quarkus-core</artifactId></dependency>",
          "</dependencies></project>",
        ].join(""),
        path: "pom.xml",
      },
    ]);

    expect(findFact(facts, "Spring Boot")?.confidence).toBe(92);
    expect(findFact(facts, "Quarkus")?.confidence).toBe(92);
  });

  it("parses pubspec dependencies into framework facts", () => {
    const facts = collectFiles([
      {
        content: ["name: app", "dependencies:", "  flutter:", "    sdk: flutter"].join("\n"),
        path: "pubspec.yaml",
      },
    ]);

    expect(findFact(facts, "Flutter")).toEqual({
      category: "Framework",
      confidence: 88,
      name: "Flutter",
    });
  });

  it("ignores pubspec content that is not a dependency map", () => {
    for (const content of ["just text", "null", "name: app"]) {
      const facts = collectFiles([{ content, path: "pubspec.yaml" }]);
      expect(findFact(facts, "Flutter")).toBeUndefined();
    }
  });

  it("adds an OpenAPI fact for a mixed route inventory", () => {
    const facts = FactCollector.collect([], {
      configs: [],
      frameworkFacts: [],
      routeInventory: { ...EMPTY_ROUTE_INVENTORY, source: "mixed", sourceFiles: ["openapi.yaml"] },
    });

    expect(findFact(facts, "OpenAPI")).toEqual({
      category: "Framework",
      confidence: 92,
      name: "OpenAPI",
    });
  });

  it("does not add an OpenAPI fact for an extracted inventory", () => {
    const facts = FactCollector.collect([], {
      configs: [],
      frameworkFacts: [],
      routeInventory: { ...EMPTY_ROUTE_INVENTORY, sourceFiles: ["src/api/users.ts"] },
    });

    expect(findFact(facts, "OpenAPI")).toBeUndefined();
  });

  it("never derives a framework fact from a lockfile basename or its contents", () => {
    // breaks when: a lockfile becomes a manifest handler again (a basename cannot name a framework)
    const derivedNames = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"].flatMap((path) =>
      collectFiles([{ content: '{"dependencies":{"hono":"^4.0.0"}}', path }]).map(
        (fact) => fact.name,
      ),
    );

    expect(derivedNames).not.toContain("Hono");
  });

  it("derives framework facts from discovered config files", () => {
    const facts = FactCollector.collect([], {
      configs: [{ confidence: 90, kind: "docker-compose.yml", path: "docker-compose.yml" }],
      frameworkFacts: [],
      routeInventory: EMPTY_ROUTE_INVENTORY,
    });

    expect(findFact(facts, "Docker")).toEqual({
      category: "Infrastructure",
      confidence: 68,
      name: "Docker",
    });
  });

  it("ignores malformed manifests instead of throwing", () => {
    const facts = collectFiles([
      { content: "{", path: "package.json" },
      { content: "<project><dependencies>", path: "pom.xml" },
      { content: "<Project>", path: "src/Broken.csproj" },
      { content: "{", path: "composer.json" },
      { content: "[", path: "pubspec.yaml" },
    ]);

    expect(facts.map((fact) => fact.name)).toEqual(["Configuration-Driven Setup"]);
  });
});

describe("FactCollector manifest file-name gating", () => {
  it("parses a manifest only for the file name its handler owns", () => {
    const cases: Array<{ content: string; name: string; path: string }> = [
      { content: '{"dependencies":{"hono":"^4.0.0"}}', name: "Hono", path: "tools/deps.json" },
      {
        content: '{"require":{"laravel/framework":"^10.0"}}',
        name: "Laravel",
        path: "composer.lock",
      },
      {
        content:
          "<project><dependencies><dependency><groupId>io.quarkus</groupId><artifactId>quarkus-core</artifactId></dependency></dependencies></project>",
        name: "Quarkus",
        path: "build.xml",
      },
      {
        content:
          '<Project><ItemGroup><PackageReference Include="Hono" Version="4.0.0" /></ItemGroup></Project>',
        name: "Hono",
        path: "src/Legacy.csproj.old",
      },
      { content: "flask\n", name: "Flask", path: "requirements-dev.txt" },
      { content: "github.com/gin-gonic/gin v1.9.1 h1:abc\n", name: "Gin", path: "go.sum" },
      { content: 'axum = "0.7"\n', name: "Axum", path: "deny.toml" },
      {
        content: "dependencies:\n  flutter:\n    sdk: flutter\n",
        name: "Flutter",
        path: "pubspec.lock",
      },
    ];

    for (const { content, name, path } of cases) {
      expect(
        findFact(collectFiles([{ content, path }]), name),
        `${name} from ${path}`,
      ).toBeUndefined();
    }
  });

  it("does not run manifest handlers for a file name none of them own", () => {
    const facts = collectFiles([
      { content: '{"require":{"laravel/framework":"^10.0"}}', path: "notes.json" },
    ]);

    expect(findFact(facts, "Laravel")).toBeUndefined();
  });

  it("does not infer a framework from an arbitrary config file name", () => {
    expect(
      findFact(collectFiles([{ content: "", path: "next.config.js" }]), "Next.js"),
    ).toBeUndefined();
  });
});

describe("FactCollector manifest parsing boundaries", () => {
  it("reads the composer require-dev section", () => {
    const facts = collectFiles([
      { content: '{"require-dev":{"laravel/framework":"^10.0"}}', path: "composer.json" },
    ]);

    expect(findFact(facts, "Laravel")?.confidence).toBe(94);
  });

  it("keeps composer sections that follow a null section", () => {
    const facts = collectFiles([
      {
        content: '{"require":null,"require-dev":{"laravel/framework":"^10.0"}}',
        path: "composer.json",
      },
    ]);

    expect(findFact(facts, "Laravel")?.confidence).toBe(94);
  });

  it("only reads cargo assignments that start a line and use a quoted value", () => {
    expect(
      findFact(collectFiles([{ content: '# axum = "0.7"\n', path: "cargo.toml" }]), "Axum"),
    ).toBeUndefined();
    expect(
      findFact(collectFiles([{ content: 'axum="0.7"\n', path: "cargo.toml" }]), "Axum"),
    ).toEqual({ category: "Framework", confidence: 88, name: "Axum" });
  });

  it("ignores commented requirement lines", () => {
    const facts = collectFiles([{ content: "# flask\nfastapi\n", path: "requirements.txt" }]);

    expect(findFact(facts, "Flask")).toBeUndefined();
    expect(findFact(facts, "FastAPI")?.confidence).toBe(88);
  });

  it("only reads go.mod module lines that start at a line boundary", () => {
    expect(
      findFact(
        collectFiles([{ content: "// github.com/gin-gonic/gin v1.9.1\n", path: "go.mod" }]),
        "Gin",
      ),
    ).toBeUndefined();
    expect(
      findFact(
        collectFiles([{ content: "github.com/gin-gonic/gin v1.9.1\n", path: "go.mod" }]),
        "Gin",
      )?.confidence,
    ).toBe(88);
    expect(
      findFact(
        collectFiles([{ content: "github.com/gin-gonic/gin  v1.9.1\n", path: "go.mod" }]),
        "Gin",
      )?.confidence,
    ).toBe(88);
  });

  it("collects csproj references without Include and after an empty item group", () => {
    const partial = collectFiles([
      {
        content:
          '<Project><ItemGroup><PackageReference Version="1.0.0" /><PackageReference Include="Hono" Version="4.0.0" /></ItemGroup></Project>',
        path: "src/Partial.csproj",
      },
    ]);
    expect(findFact(partial, "Hono")?.confidence).toBe(92);

    const grouped = collectFiles([
      {
        content:
          '<Project><ItemGroup></ItemGroup><ItemGroup><PackageReference Include="Hono" Version="4.0.0" /></ItemGroup></Project>',
        path: "src/Grouped.csproj",
      },
    ]);
    expect(findFact(grouped, "Hono")?.confidence).toBe(92);
  });

  it("collects maven coordinates when a dependency omits half of its coordinate", () => {
    const facts = collectFiles([
      {
        content:
          "<project><dependencies><dependency><groupId>io.quarkus</groupId></dependency><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>",
        path: "pom.xml",
      },
    ]);

    expect(findFact(facts, "Quarkus")?.confidence).toBe(92);
    expect(findFact(facts, "Spring Boot")?.confidence).toBe(92);
  });

  it("reads peerDependencies and keeps package.json facts at package confidence", () => {
    const peer = collectFiles([
      {
        content: JSON.stringify({ peerDependencies: { graphql: "^16.0.0" } }),
        path: "package.json",
      },
    ]);
    expect(findFact(peer, "GraphQL")?.confidence).toBe(94);

    const deps = collectFiles([
      { content: JSON.stringify({ dependencies: { hono: "^4.0.0" } }), path: "package.json" },
    ]);
    expect(findFact(deps, "Hono")?.confidence).toBe(95);
  });
});

describe("FactCollector fact precedence and policy facts", () => {
  it("records the category of every file-name policy fact", () => {
    const facts = collectFiles([
      { content: "", path: ".gitlab-ci.yml" },
      { content: "", path: "docker-compose.yaml" },
      { content: "", path: "ansible.cfg" },
      { content: "", path: "capacitor.config.ts" },
      { content: "", path: "expo.json" },
      { content: "", path: "tailwind.config.ts" },
    ]);

    expect(findFact(facts, "GitLab CI")).toEqual({
      category: "CI/CD",
      confidence: 100,
      name: "GitLab CI",
    });
    expect(findFact(facts, "Docker Compose")).toEqual({
      category: "Infrastructure",
      confidence: 100,
      name: "Docker Compose",
    });
    expect(findFact(facts, "Ansible")).toEqual({
      category: "Infrastructure",
      confidence: 100,
      name: "Ansible",
    });
    expect(findFact(facts, "Capacitor")).toEqual({
      category: "Mobile",
      confidence: 100,
      name: "Capacitor",
    });
    expect(findFact(facts, "Expo")).toEqual({
      category: "Mobile",
      confidence: 100,
      name: "Expo",
    });
    expect(findFact(facts, "Tailwind CSS")).toEqual({
      category: "UI/Styling",
      confidence: 100,
      name: "Tailwind CSS",
    });
  });

  it("detects Kubernetes from the directory, the yml name, and the yaml name", () => {
    const expected = { category: "Infrastructure", confidence: 100, name: "Kubernetes" };

    expect(
      findFact(collectFiles([{ content: "", path: "infra/k8s/service.yaml" }]), "Kubernetes"),
    ).toEqual(expected);
    expect(
      findFact(collectFiles([{ content: "", path: "config/deployment.yml" }]), "Kubernetes"),
    ).toEqual(expected);
    expect(
      findFact(collectFiles([{ content: "", path: "config/deployment.yaml" }]), "Kubernetes"),
    ).toEqual(expected);
  });

  it("detects 1C:Enterprise from bsl and os extensions", () => {
    const expected = { category: "Language", confidence: 95, name: "1C:Enterprise" };

    expect(
      findFact(collectFiles([{ content: "", path: "src/module.bsl" }]), "1C:Enterprise"),
    ).toEqual(expected);
    expect(
      findFact(collectFiles([{ content: "", path: "src/module.os" }]), "1C:Enterprise"),
    ).toEqual(expected);
  });

  it("requires a source file before adding the OpenAPI fact from a route inventory", () => {
    const facts = FactCollector.collect([], {
      configs: [],
      frameworkFacts: [],
      routeInventory: { ...EMPTY_ROUTE_INVENTORY, source: "openapi", sourceFiles: [] },
    });

    expect(findFact(facts, "OpenAPI")).toBeUndefined();
  });

  it("collects file facts without a signals map", () => {
    expect(FactCollector.collect([{ content: "", path: "src/app.ts" }])).toEqual([]);
  });

  it("derives import facts from signals without framework hints", () => {
    const facts = collectFiles(
      [{ content: "", path: "src/app.ts" }],
      [["src/app.ts", makeSignals("src/app.ts", { imports: ["hono"] })]],
    );

    expect(findFact(facts, "Hono")).toEqual({
      category: "Framework",
      confidence: 72,
      name: "Hono",
    });
  });

  it("keeps the strongest confidence when the same fact is added twice", () => {
    const policy = FactCollector.collect([{ content: "", path: "repo/.github/workflows/ci.yml" }], {
      configs: [{ confidence: 90, kind: "github actions", path: "repo/.github/workflows/ci.yml" }],
      frameworkFacts: [],
      routeInventory: EMPTY_ROUTE_INVENTORY,
    });
    expect(findFact(policy, "GitHub Actions")).toEqual({
      category: "CI/CD",
      confidence: 100,
      name: "GitHub Actions",
    });

    const evidence = FactCollector.collect(
      [{ content: JSON.stringify({ dependencies: { openapi: "^3.0.0" } }), path: "package.json" }],
      {
        configs: [],
        frameworkFacts: [],
        routeInventory: {
          ...EMPTY_ROUTE_INVENTORY,
          source: "openapi",
          sourceFiles: ["openapi.yaml"],
        },
      },
    );
    expect(findFact(evidence, "OpenAPI")).toEqual({
      category: "Framework",
      confidence: 95,
      name: "OpenAPI",
    });
  });
});
