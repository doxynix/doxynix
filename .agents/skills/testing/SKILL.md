---
name: testing
description: Doxynix test strategy — which suite a change owes (unit, component, integration against real Postgres + ZenStack policies, Stripe sandbox, Playwright e2e, Stryker mutation, and the CLI/pure-utils suites in packages/*), how to write a test that fails for the right reason, and how to review one that does not. Use whenever you add, fix, debug or review a test anywhere in this monorepo; whenever a change touches a tRPC procedure, a ZenStack access policy, a tenancy boundary, the billing ledger, a migration, or a dxnx CLI command; when a test passes but you are not sure it proves anything; or when asked how to test something here.
---

# Testing in Doxynix

## Which test? (start here)

One question decides the level: **who is the judge of the truth?**

| The truth is decided by… | Test | Where |
| --- | --- | --- |
| pure values (math, mapping, parsing, dates, permissions matrix) | unit | next to the subject, `*.test.ts` |
| what a user sees and does (render, click, disabled, validation message) | component / RTL + jsdom | next to the component |
| the database, a policy, a transaction, a unique index, Redis, quota | integration | `src/tests/integration/` |
| a real browser (CSS, colour, layout, scroll, animation, motion) | Playwright: e2e or screenshot | `src/tests/e2e/` |
| a rule about the code itself (class name, token, forbidden API) | gate, not a test | `check-styles` / semgrep / lint |
| nothing (dead code, a string nobody reads) | delete it | — |

If the mock is the **subject**, the level is wrong — unless you are deliberately contract-testing a
test double. If the mock is an **input or an external boundary** (Stripe, Resend, Ably, GitHub, the
AI SDK), the unit test is right. Integration is never the answer for UI or motion; e2e is never the
answer for edge cases.


The doctrine lives in the `tdd` skill — behavior through public interfaces, seams, no tautological
assertions. This skill is the part that is specific to this repo: which suite a change owes, what
each suite can and cannot prove, and the concrete anatomy of the tests that carry the most weight
here (integration against real Postgres and real ZenStack policies).

Load `tdd` when you are deciding *what* to assert. Load `vitest` for runner mechanics, `trpc` for
procedure and component tests, `zenstack-migration` for what a policy means. Read this one for the
level decision and the local traps.

If this file and the repository disagree, the repository wins — fix this file in the same change.
Thresholds, file counts and config keys here rot silently otherwise. Last verified: 2026-12-16.

## 1. Pick the cheapest level that can fail for the right reason

| Level | Where | Run | Proves | Cost |
|---|---|---|---|---|
| Unit | colocated `src/**/*.test.ts` | `bun --filter @doxynix/web test <path>` | pure logic: mappers, parsers, formatters, URL/routing helpers, hooks | milliseconds, parallel |
| Component | same file, first line `// @vitest-environment jsdom` | same | what a user sees and clicks in one component | ms–s, needs jsdom |
| Integration | `src/tests/integration/*.test.ts` | `bun --filter @doxynix/web test:int` | ZenStack policies, tenancy isolation, transactions, unique constraints, billing ledger, migrations | real Postgres, one file at a time |
| Stripe | `src/tests/stripe/*.test.ts` | `bun --filter @doxynix/web test:stripe` | billing behavior against a real sandbox with test clocks | network, never in CI |
| E2E | `src/tests/e2e/*.spec.ts` | `bun --filter @doxynix/web test:e2e` | the app boots, a route renders, wiring holds | dev server + browser |
| Mutation | `stryker.config.json` | `bun --filter @doxynix/web test:stryker` | that existing unit tests actually bite | minutes |
| Package | `packages/*/src/**/*.test.ts` | `bun --filter @doxynix/cli test` · `@doxynix/shared` | CLI arg wiring, table/JSON formatters, pure utils | ms, no DB |

The `apps/web` scripts all run through `with-doppler`, so the Doppler CLI must be logged in locally;
`CI=true` passes straight through. Always invoke via `bun --filter`, never from the repo root —
there is no root-level wrapper. Package scripts are plain `TZ=UTC vitest run` and need no Doppler.
`bun run test` at the root is `turbo test`, and only `apps/web`, `packages/cli` and
`packages/shared` have a `test` script; `apps/siem-server` and `packages/config` have none.

### Package workspaces

`packages/cli` and `packages/shared` follow a different idiom worth knowing before adding another
(`rg --files -g '*.test.ts' packages/cli | wc -l` for the current count):

- **The seam is the command, not the module.** A CLI test builds a real `Command` with
  `exitOverride()`, registers the slice, and drives `program.parseAsync(["node", "dxnx", ...argv])`,
  asserting on what the command called and printed. Mock the `.service` module
  (`vi.hoisted` + `vi.mock("./keys.service")`) because it is the network boundary; do not mock
  commander, `src/core` or the formatters.
- **Formatters are pure and get their own file** (`keys.formatter.test.ts` next to
  `keys.command.test.ts`). Snapshot-free exact strings are the norm; a formatter test that
  re-implements the table layout is tautological.
- **`packages/shared` is byte-level logic** — cursors, branch names, error shapes, API key parsing.
  No setup, no mocks, no DB; if a shared test needs either, the code belongs elsewhere.
- Root `turbo test` carries `dependsOn: ["^build", "db:generate"]`, so a full run builds
  `apps/siem-server/dist` and regenerates Prisma before packages run. `bun --filter @doxynix/cli test`
  skips that, which is why the filtered command is the fast loop.

### Where the file lives

Placement follows the boundary the test crosses, not taste. A test that belongs to one module lives
beside it; a test that belongs to the system gets its own home.

| Test | Location | Reason |
|---|---|---|
| Unit, hook, formatter | next to the subject, `*.test.ts` | a rename or move carries the test along; an uncovered module is visible at a glance |
| Component (RTL, jsdom) | next to the component | same, and the feature folder stays the unit of ownership |
| Route handler | `app/api/<route>/route.test.ts` | Next allows colocated tests in `app/`; the file is not a route |
| Module integration (one service + DB) | next to the service | the subject is still one module |
| Cross-cutting integration (policies, tenancy, ledger) | `src/tests/integration` | no single module owns it; it needs the serial suite and `cleanupDatabase()` |
| E2E | `src/tests/e2e`, `*.spec.ts` | it does not map to `src/` at all and runs on a different runner |
| Stripe sandbox | `src/tests/stripe` | own credentials and 180s timeouts, never in CI |

Two rules that keep this from rotting:

- **Never mirror `src/` into a top-level `tests/` folder.** Two parallel trees drift: a moved module
  leaves a stale test path behind, and missing coverage stops being visible without a coverage run.
- **Helpers live with the suite that uses them.** `src/tests/helpers.ts` is Prisma-flavoured on
  purpose; moving it under `src/shared` would leak the database into unit tests.

Naming is part of the same convention: `.test.ts` is everything Vitest runs, `.spec.ts` is
Playwright only — the suffix before `.test.ts` says *what* is tested (`keys.command.test.ts`,
`button.motion.test.ts`).

### Moving a test between levels

One question decides it: **is the mock the subject or the input?**

- The database, the policy, Redis or a transaction is the judge of the behaviour → integration. A
  mocked `db` only asserts the shape of a query, and it stays green when the schema or the rule changes.
- The collaborator is an input and the test decides over plain data (entitlement fields, dates, error
  codes, seat arithmetic) → unit.
- The collaborator is an external system (Stripe, Resend, Ably, GitHub, Trigger.dev) → unit with a
  boundary mock; forcing that failure is the point of the test, not a compromise.
- The test reads source text → it belongs in a gate (`check-styles`, a semgrep rule) or in Playwright
  when the behaviour needs a browser. A text match cannot prove an animation, and a unit test cannot
  exercise CSS.
- The regression you fear is `P2002`, `P2025` or a policy denial → integration. A mock cannot produce
  those.

Mixed files are split, not rewritten: rules stay as unit tests (fast, precise codes), persistence moves
to `src/tests/integration` where `createTestUser` replaces hand-built relational fixtures. Only move
what needs the database — the integration suite is serial, so every unnecessary file costs the whole
team seconds on each run.

## 2. What each level cannot prove

Knowing the blind spot is what stops a green suite from lying.

- **Unit with mocks cannot prove a policy.** A mocked `db` returns whatever you tell it; it says
  nothing about whether `@@deny` on `Repo` denies. Anything whose subject is an access rule belongs
  in `src/tests/integration`.
- **Integration cannot prove UX or wiring.** It never renders, never routes, never calls tRPC over
  HTTP.
- **Package tests cannot prove the contract.** A CLI test asserts that the command called
  `keysService.create` with the right arguments; it says nothing about whether the server accepts
  them — that is the `apps/web` router tests (`*.router.test.ts`) and the integration suite. Package
  tests also never touch Postgres and never render, by design.
- **E2E cannot prove edge cases.** One spec exists (`home.spec.ts`) for a reason: the server, the
  browser and the build together cost minutes.
- **Coverage measures execution, not assertions.** There is no coverage threshold in
  `vitest.config.ts` by design; coverage correlates only weakly with test effectiveness
  (Inozemtseva & Holmes, ICSE 2014). Stryker is the honesty check.

## 3. Integration tests carry the weight here

The `src/tests/integration` suite covers the parts of this product where a silent bug is a security
or billing incident: policy denial, tenant isolation, ledger integrity, idempotency. That is why it
is worth the cost (`rg --files -g '*.test.ts' apps/web/src/tests/integration | wc -l` for the current
count). The anatomy is always the same.

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/core/db";
import { cleanupDatabase, createAnon, createTestUser, expectDenied } from "../helpers";

describe("Repo policy", () => {
  beforeEach(async () => {
    await cleanupDatabase();
  });

  it("denies reading another workspace's repo", async () => {
    const alice = await createTestUser("Alice");
    const bob = await createTestUser("Bob");

    const repo = await prisma.repo.create({
      data: {
        createdByUserId: bob.user.id,
        githubId: 7001,
        name: "bobs",
        owner: "bob",
        url: "https://github.com/bob/bobs",
        workspaceId: bob.workspace.id,
      },
    });

    await expectDenied(alice.db.repo.findUniqueOrThrow({ where: { id: repo.id } }));
    expect(await createAnon().db.repo.findUnique({ where: { id: repo.id } })).toBeNull();
  });
});
```

The rules that make this idiom work:

- **Seed with the raw client, assert through the policy client.** `prisma` is the fixture; the
  `db` handed back by `createTestUser` is `enhance(prisma, { user })`, and the policy layer is the
  subject. Asserting through raw `prisma` tests Postgres, not your access rules.
- **`cleanupDatabase()` in `beforeEach`, never `beforeAll`.** It `TRUNCATE`s every table in its
  hand-maintained list in one statement, so every test starts from empty and order stops mattering.
- **Unique natural keys per test.** `githubId`, `prAnalysisConfig`'s `repoId` and friends are unique.
  Reusing a literal that a previous test used makes the second test pass for the wrong reason.
- **One concern per test.** Two users, one attempted read, one assertion. When the failure is about
  nested writes or bulk operations, the existing `security-complex.test.ts` is the model.
- **Every denial test needs a positive control.** ZenStack denies by default, so a test that only
  asserts "the other user gets nothing" stays green when the `@@allow` rule is deleted outright — the
  feature disappears and the test cannot tell that from isolation working. Pair the denial with a
  caller who *must* succeed (the owner, a `MEMBER` of the same workspace), otherwise the test proves
  the model is locked, not that it is scoped.
- **Give the actor something to lose.** `deleteMany({})` returning `count: 0` is vacuous when the
  actor owns no rows at all: a policy of "nobody can delete anything" satisfies it. Seed a row the
  actor owns before asserting that a bulk operation left the other tenant untouched.

`expectDenied` and `expectValidationFail` are the repo-wide idiom, and they are deliberately blunt:
one regex accepts `/denied|p2004|p2025|not found|unique constraint|result is not allowed to be read
back/i`. Measured, not assumed: `expectDenied(bob.db.repo.update({ where: { id: randomUUID() } }))`
passes as a policy denial, because a missing row throws the same `P2025`. That is fine for the
"should not work" family of tests. It is not fine for a regression test on a specific bug — there,
assert the narrower failure (`rejects.toMatchObject({ code: "P2025" })`, `/denied/i`) against a row
you know exists, and make the test name say which failure it pins.

## 4. Make the test bite before you trust it

A test you have not seen fail is a hypothesis. Cheap proofs:

- **Red-first by hand.** Break the thing under test — loosen the `@@allow`, flip the `if`, drop the
  `await`, reverse the transaction — run the single file, watch it go red, revert. If it stays
  green, the assertion is not discriminating; that is the finding, not a nuisance. For policy tests
  the mutation is *loosening*, never deletion: deleting an `@@allow` turns the feature off rather
  than leaking, so a denial test cannot go red that way.
- **A policy edit only takes effect after `db:generate`.** `enhance()` reads the compiled rules from
  `node_modules/.zenstack/{policy,model-meta}.js`, not from `prisma/models/*.zmodel`. Skip the
  regenerate and both the edit and the red proof are fiction — the suite stays green and looks like
  a weak assertion.
- **A bug fix ships a red half.** Name the regression test after the failure mode, not the ticket,
  and confirm it fails against the unfixed code before the fix lands. Same rule as `tdd`.
- **Write the break down, once, in the test file.** A one-line `// breaks when: <the exact change
  that must turn this red>` above the case is what a reviewer can check, and what stops a test from
  drifting into decoration after the third refactor. If you cannot name the break, the test is not
  pinning a behavior yet.
- **Run it, do not reason about it.** When reviewing, executing the file (or a throwaway probe
  against `dxnx_web_test`) outranks any argument from reading: it is what turned "this looks
  covered" into "a random UUID passes as a policy denial".

Stryker is the same idea at scale. `stryker.config.json` mutates `src/server/modules/**/*.service.ts`,
`src/server/utils/**` and `src/shared/lib/**` with `coverageAnalysis: "perTest"`, so only the tests that
cover a mutant rerun. Current shape: `inPlace: true` plus `disableTypeChecks: false` — the first is what
lets it run under TypeScript 7 (`TSConfigPreprocessor` calls a JS API that TS 7 dropped), the second is
mandatory, because `disableTypeChecks: true` writes `// @ts-nocheck` into every project file, and in
`inPlace` mode that means your working tree. When you finish a run, check `grep -rl '@ts-nocheck'` is 0
and `.stryker-tmp` is gone. Scope each run with `STRYKER_TEST_FILE=<one test file>` plus
`--mutate <one source file>`, otherwise the dry run executes the whole serial unit suite. Surviving
mutants cluster around two habits: asserting a whole object with `toEqual` (which hides field-level
mutants) and asserting that a call happened rather than what it returned.

**A new test file is not done until a scoped mutation run says it bites.** After the file is green, run
Stryker over its subject (`STRYKER_TEST_FILE=<test file> --mutate <source file>`), then classify every
survivor as a weak assertion (strengthen it and re-run) or an equivalent mutant (one line on why the
mutation cannot change behaviour). A green test that kills no mutant is decoration, even when the manual
red proof passed once. Time-box the run and restore the source afterwards — `inPlace` rewrites it.

### When the test and the code disagree
A test written *after* the code tends to describe what the code does, including its bugs. Three checks
catch that:

- **Ask what change would turn it red.** If the only honest answer is "editing the code", it is a change
  detector, not a test.
- **Diff the assertion, not the file.** An expectation changed in the same change as the code it covers
  is a suspect: either the old expectation was wrong for a stated reason, or the test was bent to keep
  CI green. Demand the sentence.
- **Take expectations from the spec.** A literal from the requirement, a fixture, or a worked example —
  never a value recomputed the way the implementation computes it.

Local example: `packages/cli/src/core/git.test.ts` used to expect `"cli"` for
`ref: refs/heads/release/cli`, because it was written to match the bug in `getCurrentGitBranch`. The fix
was a source change **and** an expectation change (`"release/cli"`), and the reason went into the test.
A test that has to be edited to make a bug fix pass is a red flag until that sentence exists.

## 5. Landmines specific to this repo
- **`--no-isolate` is not a speed knob.** Module-level mocks and `process.env` leak between files and
  tests start failing; Vitest restricts `isolate: false` to pure unit tests that share no mutable
  state (vitest-dev/vitest#11152). Parallelism is the safe lever.
- **`TZ=UTC` is pinned by every script.** A date test that only passes in your timezone is broken.
- **The integration target must be named `*_test`.** `cleanupDatabase()` calls
  `assertDisposableDatabase()`, which refuses anything else, and `scripts/with-test-db.ts` derives
  `<db>_test` from whatever Doppler injected. `test:int` also runs `prisma db push --force-reset`
  before the suite unless `TEST_DB_RESET=0`. `db:push:test` (not `migrate deploy`) is the setup step
  because the database is disposable.
- **`cleanupDatabase()` is a hand-maintained list.** New model in `prisma/models/*.zmodel` means new
  row in `helpers.ts`. The list survives today partly because `TRUNCATE ... CASCADE` also clears
  tables that reference a listed one — `user_appearances` and `workspace_invites` are not listed and
  are cleared only that way. A new table with no FK into a listed table will leak state between
  tests, and the symptom is an unrelated test failing on order.
- **File-level encryption makes ciphertext unstable.** `setup-env.ts` generates a random
  `PRISMA_FIELD_ENCRYPTION_KEY` per worker, so never assert on an encrypted column's stored value;
  read it back through the client that decrypts.
- **The same policy text is copy-pasted across models.** `Analysis` (`review.zmodel:41-42`) and
  `Document` (`:71-72`) carry identical rules, so an edit and `db:generate` can land on the wrong
  model and still "work". Confirm the model in the diff before believing a red proof.
- **A `return` inside an `it` body is a silent pass.** It skips every assertion after it, so the test
  is green whether or not the behavior held. If a case is intentionally skipped, say so with a
  comment before any assertion; a bare `return` after assertions have started hides a real gap.
- **Never run two integration suites at once on one machine.** They share `dxnx_web_test` (every
  `test:int` starts with `prisma db push --force-reset`) and a single in-memory Redis on port 18777.
  A second run that hits `EADDRINUSE` gets a no-op handle, so it passes the setup and then dies with
  `ECONNREFUSED` the moment the first run exits. Serialize integration runs, or give each one a
  database whose name ends in `_test`.
- **`db:generate` and integration tests cannot overlap.** ZenStack rewrites
  `node_modules/.zenstack`, and a test process importing `enhance` mid-write fails with
  `Generated "enhance" function not found`. Run generation first, then the suite. When you bypass
  Doppler (`CI=true`), pass both `DATABASE_URL` and `DIRECT_URL` — otherwise `prisma.config.ts` aborts
  with `Missing required environment variable: DIRECT_URL`, generation half-finishes, and every tRPC
  test starts failing with that same "enhance not found" error, which looks like a test regression.
- **Redis is faked, not mocked.** `global-setup.ts` starts an in-memory Upstash-compatible server on
  `127.0.0.1:18777` and overwrites the URL. Unit and integration code paths that hit Redis work
  unchanged; `TEST_REAL_REDIS=1` opts out.
- **`CI=true` is enough for the unit suite — because `setup-env.ts` supplies a dummy
  `RESEND_API_KEY`.** `src/server/core/auth/index.ts` and `send-workspace-invite.ts` construct
  `new Resend(...)` at import time, so if that line is ever removed from `setup-env.ts`, every run
  dies before the first test. Keep the placeholder; do not reach for Doppler.
- **E2E writes into the tree.** `playwright-report/` and `test-results/` land inside
  `src/tests/e2e/`; do not commit them.
- **Component tests are `.test.ts`, not `.test.tsx`.** jsdom tests start with
  `// @vitest-environment jsdom` and most call hooks via `@testing-library/react` (`fireEvent`,
  `renderHook`); count them with `rg -l '@vitest-environment jsdom' apps/web/src | wc -l`.
  `user-event`, MSW and `jest-axe` are not installed — do not import them. For axe, `axe-core` is
  already present transitively via `@axe-core/react`: `const results = await axe.run(container)`
  then expect `results.violations` to be empty. `@axe-core/react` itself is dev-only console output,
  not an assertion.

## 6. Reviewing a test

Read the test and ask, in order:

1. **Would it survive a refactor?** If renaming a private function breaks it, it tests structure.
2. **Would it fail if the behavior regressed?** Name the specific break; if you cannot, say so.
3. **Is the expectation independent?** A value recomputed the way the code computes it proves nothing.
4. **Is it at the right level?** A policy rule tested with a mocked `db` is not tested at all.
5. **Is there a positive control?** A denial test with no caller who must succeed cannot tell "scoped"
   from "locked down".
6. **Does the actor own anything?** Bulk-operation assertions over an empty tenant are vacuous.
7. **Is the setup honest?** Raw-client seeding is fine; asserting through raw `prisma` over the
   policy client is the tell that the subject drifted.
8. **Does the name describe behavior?** "should work" and "handles edge cases" hide which guarantee
   is pinned; "denies reading another workspace's repo" does not.
9. **Is the unique-key fixture unique?** A shared `githubId` across tests couples them through the
   database.
10. **Are the failure assertions narrow enough** for what the bug was?

Report findings with file and line, and say which suite should cover the gap when the right answer
is a different level, not a longer test. When a finding is arguable, run the file or a probe instead
of settling it in prose — a measured `expectDenied` passing on a random UUID ends the discussion.
