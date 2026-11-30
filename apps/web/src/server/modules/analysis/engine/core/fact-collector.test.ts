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

  it("treats dependency lockfiles as package evidence", () => {
    const facts = collectFiles([{ content: "", path: "yarn.lock" }]);

    expect(facts).toEqual([]);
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
