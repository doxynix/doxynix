# Фаза 3 — журнал правок и доказательств

Ревизия: рабочее дерево `main`, без коммита. Правило: одна правка = один тест (+ исходник, если найден баг).
Каждый пункт проверен циклом **зелёный → сломал поведение → красный (только целевой тест) → вернул → зелёный**.

Прогон: `CI=true RESEND_API_KEY=re_test_placeholder bun --filter @doxynix/web test <file>`
(Doppler в этой сессии закрыт политикой; `scripts/doppler.ts` при `CI=true` — pass-through,
`RESEND_API_KEY` нужен, потому что `src/server/core/auth/index.ts` создаёт Resend на import).

## 1. `verify-api-key.test.ts` — успешный возврат ключа

Добавлен тест «should return the key record with its owner and scopes»: `toStrictEqual` с фикстурой,
включающей `scopes`, `user`, `userId`, `workspaceId`.

- зелёный: `8 passed`
- сломал: `verify-api-key.ts` → `return keyRecord` заменён на `return null`
- красный: `1 failed | 7 passed` — `expected null to strictly equal { expiresAt: null, …(8) }`
- вернул: `8 passed`

## 2. `audit.service.test.ts` — tenancy журнала

Добавлен тест «should scope the page to the calling user and the business models»:
`where.userId === USER_ID`, allowlist содержит `Repo/User/ApiKey` и не содержит `Session`.

- зелёный: `6 passed`
- сломал: из `where` в `audit.service.ts` удалён `userId`
- красный: `1 failed | 5 passed` — `expected undefined to be '0195a1b2-…'`
- вернул: `6 passed`

## 3. `banned-email.service.test.ts` — хеш нормализованного адреса

Вход заменён на `Spam+tag@googlemail.com`; утверждается запись `spam@gmail.com` и
`emailHash === getNormalizedHash("spam@gmail.com")` вместо `expect.any(String)`.

- зелёный: `11 passed`
- сломал: в `banned-email.service.ts` убрана `normalizeEmail(input.email)`
- красный: `2 failed | 9 passed` (целевой + существующий «normalizes the address…»)
- вернул: `11 passed`

## 4. `admin-user.service.test.ts` — запись роли

`toHaveBeenCalledTimes(1)` заменён на `toHaveBeenCalledWith(objectContaining({ data: { role: "ADMIN" }, where: { id: OTHER_ID } }))`.

- зелёный: `24 passed`
- сломал: `admin-user.service.ts` → `persistUserUpdate(..., { role: "USER" })`
- красный: `1 failed | 23 passed`
- вернул: `24 passed`

## 5. `api-key.service.test.ts` — дефолт scopes

Ложный тест «default new keys to full access» (передавал `scopes: ["FULL"]`) удалён. Вместо него —
реальный тест `update` с `scopes: []` → `["FULL"]` (ветка `api-key.service.ts:255-256`, ранее непокрытая).

- зелёный: `27 passed`
- сломал: `[ApiKeyScope.FULL]` → `[]`
- красный: `1 failed | 26 passed` — `expected [] to strictly equal [ 'FULL' ]`
- вернул: `27 passed`

## 6. `billing.operations.test.ts` — канонизация ключа

Сравнение идентичного литерала заменено на объект, собранный в обратном порядке:
`Object.fromEntries(Object.entries(ordered).reverse())` + вложенный reverse, чтобы обойти
Biome-assist, который пересортировывает литералы.

- зелёный: `12 passed`
- сломал: из `canonicalJson` удалён `.sort(...)` ключей
- красный: `1 failed | 11 passed`
- вернул: `12 passed`

## 7. `dashboard-parsers.test.ts` — prefetch-ключ

`client` больше не вычисляется тем же `dashboardRangeInput`: это литерал
`{ from, period: "7d", to }`, который передал бы контейнер.

- зелёный: `4 passed`
- сломал: в `dashboardRangeInput` добавлено лишнее поле `granularity` и `from ?? null`
- красный: `2 failed | 2 passed` (целевой + нормализация null→undefined)
- вернул: `4 passed`

## 8. `security-complex.test.ts` — передача владения

`return` в `catch` убран: теперь читается `final` и утверждается `bob.workspace.id`; re-throw только
для не-read-back ошибок.

- зелёный: `3 passed` (integration, реальный `dxnx_web_test`)
- сломал: в admin-update подставлен `alice.workspace.id` (передачи нет)
- красный: `1 failed | 2 passed` — `expected '01a2…c6f' to be '01a2…5c9'`
- вернул: `3 passed`

## 9. `property.test.ts` — анонимная изоляция

Перед fuzz сидируется репозиторий Alice; добавлены positive control (владелец читает) и
`{ id: repo.id }` в OR каждого прогона, поэтому свойство проверяет видимость, а не пустую БД.

- зелёный: `3 passed`
- сломал: `anonDb` заменён на `alice.db` (имитация снятой изоляции)
- красный: `1 failed | 2 passed` — `expected { …(21) } to be null`
- вернул: `3 passed`

## 10. `packages/cli/src/core/git.test.ts` + `git.ts` — баг с ветками

Ожидание `"cli"` заменено на `"release/cli"`; `getCurrentGitBranch` теперь снимает только
`refs/heads/`, а не последний сегмент.

- красный до фикса: `1 failed | 4 passed` — `expected 'cli' to be 'release/cli'`
- фикс: `5 passed`
- повторная поломка (`split("/").pop()`): `1 failed | 4 passed`
- вернул: `5 passed`; полный CLI-набор — `42 files / 288 tests passed`

## Итоговые прогоны

| проверка | результат |
| --- | --- |
| `@doxynix/web` unit | **350 files / 3242 tests passed** |
| `@doxynix/web` integration (2 затронутых файла) | **2 files / 6 tests passed** |
| `@doxynix/cli` (полный) | **42 files / 288 tests passed** |
| `@doxynix/shared` | **4 files / 16 tests passed** |
| `@doxynix/web` type-check | **no type errors, 1414 files** |
| `@doxynix/cli` type-check | **no type errors, 371 files** |
| `git diff --check` | clean |

Не делалось (осознанно): коммит/PR (нет тикета, работа на `main`), `.skip`, снапшоты,
Stryker — по плану он идёт следующим шагом, по 1–2 файлам за прогон.

---

# Фаза 3.2 — Task A (4 пункта) и Task B (проверка вердиктов + батч 8)

Прогон: `CI=true RESEND_API_KEY=re_test_placeholder bun --filter @doxynix/web test <file>`;
интеграция — `DATABASE_URL=…/dxnx_web_test TZ=UTC CI=true bun run vitest run --config vitest.integration.config.ts <file>`.

## A1. `api-error.test.ts` — маскировка в production

Оба «production»-теста теперь грузят свежую копию модуля через `vi.resetModules()` +
`vi.doMock("@/shared/config/env.flags", …IS_PROD: true)` + динамический `import`. Проверяется
`clientMessage()`: публичный код сохраняет текст, `INTERNAL_SERVER_ERROR` отдаёт
`"An unexpected error occurred, please try again later."` и не содержит `relation`.

- зелёный: `27 passed`
- сломал: `isPublicCode()` → `return true`
- красный: `1 failed | 26 passed` — `expected 'relation "User" does not exist' to be 'An unexpected…'`
- вернул: `27 passed`

## A2. `entitlements.test.ts` + `billing.state.test.ts` — истёкший grace

Ложный тест переименован в «rejects a GRACE snapshot that already reports no access» (утверждения
сохранены, `analysisGate` дату не читает). Граница `graceEndsAt <= now` закреплена новым кейсом
в таблице `billing.state.test.ts`: grace, истекающая ровно в `NOW`.

- зелёный: `25 passed` (entitlements) · `28 passed` (billing.state); совместно `53 passed`
- сломал: `billing.state.ts:87` `<=` → `<`
- красный: `billing.state` `1 failed | 27 passed` — «maps past_due with grace ending exactly now»
- вернул: `28 passed`

## A3. `field-encryption/extension.test.ts` — настоящий round-trip

Добавлен `decryptString(value, parsed.raw)` и `toBe("user@example.com")`.

- зелёный: `5 passed`
- сломал: `decryptString` → `return envelope`
- красный: `1 failed | 4 passed`
- вернул: `5 passed`

## A4. `path-classify/score.test.ts` — api ≠ runtimeSource

Путь заменён на реальный `src/app/api/users/route.ts` (90), рядом `src/server/repo/service.ts` (80)
и `expect(api).not.toBe(runtime)`.

- зелёный: `13 passed`
- сломал: удалена ветка `isApiPath` в `score.ts:69`
- красный: `1 failed | 12 passed` — `expected 80 to be 90`
- вернул: `13 passed`

## Task B — проверка оставшихся вердиктов

Проверено **65** WEAK (все, кроме 8, которые вы закрыли лично): открыт `file:line`, сформулирована
регрессия. Итог: **54 CONFIRMED · 3 REFUTED · 8 FIXED** (в этом заходе). Вместе с вашими двумя
(`git-metrics`, `pr-details`) в ledger — 56 CONFIRMED, 24 FIXED, 3 REFUTED.

REFUTED (вердикт был неверен, тест не «исправлялся»):
- `shared/lib/file-saver.test.ts:7` — тест валиден для SSR-ветки; браузерная ветка — пробел покрытия.
- `analysis/services/pr-impact.service.test.ts:109` — тест доказывает, что оба парсера получили
  analysis-row; лишний запрос не противоречит имени.
- `analysis/engine/core/metrics.schemas.test.ts:135` — дубль соседнего теста, но падает вместе с ним
  при дрейфе схемы; дублирование ≠ ложная уверенность.

Исправлены ссылки: `check-migrations` → `:36-38`, `pr-details` → `:74`, `button.motion` → `:19`
(regex ловит 300–900, не ловит `duration-1000`).

## Батч B (server/modules, 8 правок)

| # | тест | зелёный → сломал → красный → вернул |
| --- | --- | --- |
| B1 | `architect-digest.test.ts` — 35 findings | 5 → лимит 30→100: `1 failed \| 4` → 5 |
| B2 | `doc-section-matcher.test.ts` — per-doc cap при `totalLimit: 100` | 15 → cap 4→6: `1 failed \| 14` → 15 |
| B3 | `document-file-preview.test.ts` — `outputSchema` по ссылке | 12 → убрать `outputSchema`: `1 failed \| 11` → 12 |
| B4 | `safety-context.test.ts` — точный escaped path | 7 → `xml-attr`→`xml-text`: `1 failed \| 6` → 7 |
| B5 | `tokenizer.test.ts` — монотонность на удвоенном тексте | 14 → `return 1`: `1 failed \| 13` → 14 |
| B6 | `node-inspection.test.ts` — 9 кандидатов, cap 6 | 9 → cap 6→10: `1 failed \| 8` → 9 |
| B7 | `prompts-refactored.test.ts` — дефолтная подсказка фиксера | 28 → сменить текст: `1 failed \| 27` → 28 |
| B8 | `report-helpers.test.ts` — реальный fallback на modules | 4 → сломать fallback: `1 failed \| 3` → 4 |

Замечание по B3: при откате `outputSchema` автоформаттер на сохранении понизил ставший неиспользуемым
value-import до `import type`, из-за чего после первого восстановления упали 8 тестов
(`DocumentFilePreviewSchema is not defined`). Импорт восстановлен отдельной строкой, итог — `12 passed`.
Это единственный пункт, где краснело больше одного теста, и причина — форматтер, а не ассерт.

## Итоговые прогоны (Фаза 3.2)

| проверка | результат |
| --- | --- |
| `@doxynix/web` unit | **350 files / 3243 tests passed** |
| `@doxynix/web` integration (2 затронутых файла) | **2 files / 6 tests passed** |
| `@doxynix/cli` | **42 files / 288 tests passed** |
| `@doxynix/shared` | **4 files / 16 tests passed** |
| `@doxynix/web` type-check | **no type errors, 1414 files** |
| guard `toBeDefined|toBeTruthy|not.toThrow` в диффе | **пусто** |

Чужие правки на месте: `stryker.config.json`, `db.pool.test.ts`, `mcp-utils.test.ts`, `AGENTS.md`,
`.agents/skills/**` — не тронуты. Коммитов нет.

---

# Фаза 3.3 — поправки к отчёту, B2, B3 и Stryker

## Поправки к отчёту

- `pr-impact.service.test.ts` — REFUTED снят. Тест переименован в «parses both persisted snapshots
  from the analysis payload» и теперь пинит второй источник:
  `getRepoForImpact(db, REPO_ID, "ws-1", analysis.headSha)`.
  - зелёный: `12 passed`
  - сломал: `headSha` → `baseSha` в вызове
  - красный: `1 failed | 11 passed`
  - вернул: `12 passed`
  - ledger: **CONFIRMED**, пометка «имя, не ассерт».
- `file-saver.test.ts` — остаётся REFUTED; в `report.md` добавлен раздел «Пробелы покрытия (не WEAK)».
- `db.pool.test.ts` и `mcp-utils.test.ts` — в ledger статус **FIXED BY AUDITOR 2026-11-22**.
- A1: `afterEach` переставлен на `vi.resetModules()` → `vi.doUnmock(...)`; red/green повторён:
  `27` → `isPublicCode → true` → `1 failed | 26` → `27`.

## B2 — server/core (оставшийся CONFIRMED)

`audit-operations.test.ts` — вместо трёх точечных проверок весь контракт из 9 записей через `toEqual`.

- зелёный: `5 passed`
- сломал: `createMany: CREATE_MANY` → `CREATE`
- красный: `1 failed | 4 passed`
- вернул: `5 passed`

## B3 — 8 DECORATION + 1 MISPLACED

| файл | решение | обоснование |
| --- | --- | --- |
| `analysis/engine/pipeline/artifacts.test.ts` | **rewrite** | `findings.length >= 0` не может упасть; теперь точный список facts и ownership-находка (score 100, CRITICAL). Red: формула score → `70`: `1 failed` → откат: `1 passed` |
| `analysis/services/workspace.service.test.ts` | **rewrite** | снят мок `buildWorkspacePayload`; payload проверяется на реальном билдере (repo.name, docs.items, defaultNodeId, analysisRef). Red: `defaultNodeId → null`: `1 failed \| 4` → откат: `5 passed` |
| `tests/e2e/home.spec.ts` | **rewrite** | `body` виден и на 500; теперь `status === 200` + реальный h1. Прогон требует dev server/Playwright — не запускался |
| `tests/integration/concurrency.test.ts` | **rewrite** | удалены `atomic increments` и `rollback` (проверяли Postgres через сырой клиент); оставлены unique-race и Zod-инъекция. `2 passed` |
| `server/utils/string-utils.test.ts` | **delete** | все кейсы дублируются `email-guard.test.ts` и `path-operations.test.ts` |
| `analysis/tasks/analyze-pr.task.test.ts` | **delete** | source-grep; вызов в мёртвой ветке проходит |
| `analysis/tasks/analyze-repo.task.test.ts` | **delete** | то же; регулярки по тексту не исполняют задачу |
| `analysis/tasks/generate-fix.task.test.ts` | **delete** | то же |
| `core/field-encryption/field-encryption.integration.test.ts` | **move** | содержимое — unit (cipher/rewrite/config, без БД и `enhance`); переименован в `field-encryption.surface.test.ts`. Остаться integration не может: он никогда не трогает Postgres/ZenStack. Настоящая проводка расширения — пробел покрытия, зафиксирован в `report.md` |

Инварианты PII из удалённых task-тестов перенесены в «Пробелы покрытия»: поведенческий тест
требует мока `@trigger.dev/sdk` + `trackServerEvent` и вызова run задачи.

## Stryker — блокер

`--mutate` через `bun --filter` **пробрасывается**: `scripts/doppler.ts` склеивает все argv в одну
команду, поэтому аргумент доходит до Stryker. Но кампания не стартует вообще — падает чтение
конфига Stryker:

```
ERR_MODULE_NOT_FOUND: Cannot find module '/…/apps/web/vitest.config'
imported from /…/apps/web/vitest.stryker.config.ts
```

`vitest.stryker.config.ts` импортирует `./vitest.config` без расширения; Node-ESM внутри
`ConfigReader` его не резолвит (Vite резолвил). Это отдельная задача: фикс либо
`import … from "./vitest.config.ts"` + `allowImportingTsExtensions`, либо другая композиция конфига.
Обходной путь не применял, оба прогона (`hash.ts`, `date-utils.ts`) не запускались — **0 мутантов,
0 выживших, чисел нет**.

## Итоговые прогоны (Фаза 3.3)

| проверка | результат |
| --- | --- |
| `@doxynix/web` unit | **346 files / 3228 tests passed** |
| `@doxynix/web` integration (3 затронутых файла) | **3 files / 8 tests passed** |
| `@doxynix/cli` | **42 files / 288 tests passed** |
| `@doxynix/shared` | **4 files / 16 tests passed** |
| `@doxynix/web` type-check | **no type errors, 1410 files** |
| guard `toBeDefined\|toBeTruthy\|not.toThrow` | **пусто** |
| не-тестовый дифф | только `packages/cli/src/core/git.ts` (исправление ветки) |

Чужие правки на месте, коммитов нет.

---

# Фаза 3.4 — Stryker (harness), долги удалений, батч B4

## Stryker: три уровня блокера

1. `vitest.stryker.config.ts` импортировал `./vitest.config` без расширения → Node-ESM в
   `ConfigReader` не резолвил. Исправлено: `./vitest.config.ts`.
2. TypeScript не разрешал `.ts`-импорт → в `apps/web/tsconfig.json` добавлен
   `"allowImportingTsExtensions": true` (`noEmit` уже `true` из `@doxynix/config/nextjs`).
   `type-check`: 1 410 файлов, 0 ошибок.
3. `package.json` → `test:stryker` передавал **`vitest.stryker.config.ts`** как конфиг самого
   Stryker (отсюда `plugins[0] has the wrong type`). Исправлено на
   `stryker run stryker.config.json` — это и есть конфиг, на который ссылается `vitest.configFile`.

После этих трёх правок кампания доходит до инструментирования мутантов и падает на несовместимости
с TypeScript **7.0.2**:

```
TypeError: ts.parseConfigFileTextToJson is not a function
  at TSConfigPreprocessor.rewriteTSConfigFile (…/ts-config-preprocessor.js:46)
```

Stryker 10.1.1 вызывает JS-API TypeScript, которого в нативном TS 7 нет. Это стоп по вашему
правилу: **0 мутантов, 0 killed, 0 survived, чисел нет**. Обходы (пин TS 5.x, `disableTypeChecks:
false` в вашем `stryker.config.json`) не применял — отдельная задача.

## Долги удалений

- **e2e** — ledger: `UNVERIFIED 2026-11-22`. Для проверки нужен chromium и
  `CI=true RESEND_API_KEY=… DATABASE_URL=… bun --filter @doxynix/web test:e2e`;
  `playwright.config.ts` сам поднимает dev server.
- **concurrency** — удаление rollback-теста оставлено: откат держат
  `billing.faults.test.ts:95` («surfaces a database failure inside the transaction»: ошибка
  выходит из `$transaction`, DEAD_LETTER не пишется) и `workspace.service.test.ts:293`
  (precondition внутри `$transaction`, `delete` не вызывается). Ссылки внесены в ledger.
- **Analytics PII** — раздел «Пробелы покрытия» в `report.md` дополнен конкретным планом:
  harness в `tasks/*.task.test.ts` с моком `@trigger.dev/sdk` и `trackServerEvent`, проверка
  `pr_analysis_completed/_failed`, `source: "task_attempt"` и отсутствия error/summary/clone path/sha.

## Батч B4 — 10 правок (server/utils → shared/lib → packages/cli)

| # | тест | зелёный → сломал → красный → вернул |
| --- | --- | --- |
| 1 | `server/utils/optimizers` — `undefined` в nullish | 14 → `value === null`: `1 failed \| 13` → 14 |
| 2 | `shared/lib/date-utils` — точная дата | 41 → убрать `day`: `1 failed \| 40` → 41 |
| 3 | `shared/lib/shiki` — alias равен целевому языку | 6 → убрать `fortran`: `1 failed \| 5` → 6 |
| 4 | `shared/lib/size-format` — `1.5 MB` | 3 → `k = 1000`: `2 failed \| 1` (целевой + exact-threshold) → 3 |
| 5 | `shared/config/motion` — utility существует и содержит duration | 11 → переименовать utility: `1 failed \| 10` → 11 |
| 6 | `cli agent.repl` — `approved: true` в toolPart | 2 → `approved = false`: `1 failed \| 1` → 2 |
| 7 | `cli analytics.formatter` — точная строка `Executed Analyses │ 8` | 3 → total → 0: `1 failed \| 2` → 3 |
| 8 | `cli docs.formatter` — глиф типа документа | 2 → вернуть вход: `1 failed \| 1` → 2 |
| 9 | `cli github.command` — текст ошибки в human-режиме | 3 → убрать `p.outro`: `1 failed \| 2` → 3 |
| 10 | `cli keys.command` — секрет печатается | 3 → убрать `p.note`: `1 failed \| 2` → 3 |

В п.4 источник-мутация `k = 1000` ломает и exact-threshold тест — это записано, не выдано за
«только целевой». Остальные девять краснели ровно одним тестом.

## Дельта тестов и ledger

- Web unit: **3228 → 3228** (10 файлов переписаны на месте, новых кейсов нет).
- CLI: **288 → 289** (+1: «prints the generated secret» в `keys.command.test.ts`).
- Ledger: **35 FIXED** (2 — BY AUDITOR) · **46 CONFIRMED** · **2 REFUTED** = 83;
  DECORATION/MISPLACED: 3 REWRITTEN · 4 DELETED · 1 MOVED · 1 UNVERIFIED = 9.

## Итоговые прогоны (Фаза 3.4)

| проверка | результат |
| --- | --- |
| `@doxynix/web` unit | **346 files / 3228 tests passed** |
| `@doxynix/cli` | **42 files / 289 tests passed** |
| `@doxynix/shared` | **4 files / 16 tests passed** |
| type-check web / cli | **0 ошибок (1410 / 371 файлов)** |
| guard `toBeDefined\|toBeTruthy\|not.toThrow` | **пусто** |
| `.skip` / снапшоты | **нет** |

Не-тестовые диффы: `packages/cli/src/core/git.ts` (правка ветки из прошлой фазы) плюс три
harness-конфига по вашему заданию — `apps/web/vitest.stryker.config.ts`, `apps/web/tsconfig.json`,
`apps/web/package.json` (`test:stryker`). Продуктовый код больше не менялся.

Наблюдение по флейкам: первый полный прогон сразу после правки `tsconfig.json` дал 6 падений
router-тестов (`analysis.router`, `analysis-docs.router`), текст ошибки не сохранился; три
последующих полных прогона — 346/3228 зелёные. Похоже на инвалидацию transform-кэша после
tsconfig, а не на порядок тестов; отдельного воспроизведения нет, поэтому в ledger ничего не менял.


---

# Фаза 3.5 — type-check, Stryker inPlace

## Task 1 — type-check

Четыре ошибки закрыты по правилам AGENTS.md:

| файл | правка |
| --- | --- |
| `server/domain/ai/ai-tools.test.ts:82` | `// @ts-expect-error -- runtime guard: unknown profile must throw; the type must keep rejecting it` перед вызовом |
| `analysis/engine/core/array-utils.test.ts:31` | `// @ts-expect-error -- runtime guard: non-number limit must fall back; the type must keep rejecting it` |
| `server/utils/admin-access.test.ts:29` | `// @ts-expect-error -- must stay a type error; if \`banned\` returns, this directive becomes unused and the build fails` |
| `shared/lib/hooks/use-resizable.test.ts:16` | `class PointerEvent extends MouseEvent {} as unknown as typeof PointerEvent` (ограничение jsdom, не контракт) |

- `type-check`: **0 ошибок, 1 410 файлов**.
- `grep -rl '@ts-nocheck' apps packages --include='*.ts' --include='*.tsx' | wc -l` → **0**.
- 5 затронутых тестовых файлов: **87 passed** (4 из них — 84, как вы проверяли, плюс size-format).

## Task 2 — Stryker inPlace

Конфиг: добавлены ровно `"inPlace": true` и `"disableTypeChecks": false` (последний заменяет
строку-глоб; глобы и `coverageAnalysis` не тронуты). В `.gitignore` рядом с `.stryker-tmp/`
добавлен `apps/web/stryker-setup-*.js`.

Протокол:

| шаг | результат |
| --- | --- |
| до | `git status` — только ожидаемые файлы; `.stryker-tmp` отсутствует; `@ts-nocheck` = 0 |
| запуск | `Found 1 of 4662 file(s)` → `Instrumented 1 source file(s) with 26 mutant(s)` → `DryRunExecutor: Starting initial test run` |
| тайм-бокс | `timeout --signal=TERM 1200` → **EXIT 143** на dry-run; за 20 минут dry-run не завершился |
| после | `size-format.ts` восстановлен, `.stryker-tmp` и `stryker-setup-0/1.js` удалены, `@ts-nocheck` = 0, `git diff --stat` — те же 6 файлов, +7/−5 |

**Результат: mutants = 26 instrumented, killed = 0, survived = 0.** Ни один мутант не исполнялся:
кампания не дошла до мутаций, поэтому вердиктов «слабый ассерт / эквивалентный мутант» нет.

**20 минут не хватает.** Причина в `vitest.stryker.config.ts`: `fileParallelism: false` гоняет
346 файлов последовательно, а `perTest` добавляет сбор покрытия на каждый. Это отдельная задача
(включать параллельность/дробить прогон), конфиг Stryker я не расширял за пределы двух ключей.

Восстановление выполнено по протоколу: `git checkout -- apps/web/src/shared/lib/size-format.ts`,
`git clean -fdx apps/web/.stryker-tmp`, плюс удаление сгенерированных `stryker-setup-*.js`.
Файл побайтово совпал с копией до прогона.

## Статусы 9 DECORATION/MISPLACED

Проверено: у всех девяти есть причина; у DELETED указано, чем покрыто теперь —
`analyze-pr`/`analyze-repo`/`generate-fix` → раздел «Пробелы покрытия» (harness с моком
`trackServerEvent`), `string-utils` → дублируется `email-guard`/`path-operations`.
Суммы: 3 REWRITTEN · 4 DELETED · 1 MOVED · 1 UNVERIFIED = 9.

---

# Фаза 3.6 — Stryker (успешный прогон) и батч B5

## Stryker: 26 мутантов, 22 killed, 4 survived

Запуск с `STRYKER_TEST_FILE=src/shared/lib/size-format.test.ts` и тайм-боксом 15 минут:

```
Instrumented 1 source file(s) with 26 mutant(s)
Dry run: 3 tests in 0 seconds
All files | 84.62 % Mutation score | 22 killed | 0 timeout | 4 survived | 0 no coverage | 0 errors
Done in 8 seconds
```

**inPlace-прогон в 20 минут укладывается** — 8 секунд, потому что `STRYKER_TEST_FILE` сузил
`test.include` до одного файла. После прогона `size-format.ts` побайтово восстановлен,
`.stryker-tmp` и `stryker-setup-*.js` отсутствуют, `@ts-nocheck` = 0, `git diff --stat` не вырос.

### Выжившие мутанты

| # | мутант | вердикт |
| --- | --- | --- |
| 1 | `src/shared/lib/size-format.ts:2:7` ConditionalExpression: `bytes == null` → `false` | **эквивалентный**: `Number.isFinite(null)` и `Number.isFinite(undefined)` уже `false`, проверка на null ничего не добавляет |
| 2 | `src/shared/lib/size-format.ts:2:51` EqualityOperator: `bytes <= 0` → `bytes < 0` | **эквивалентный**: для `0` fallthrough даёт индекс 0 и тот же `"0 B"`; отрицательные по-прежнему `"0 B"` |
| 3 | `src/shared/lib/size-format.ts:7:41` StringLiteral: `"TB"` → `""` | **слабый ассерт**: `size-format.test.ts:13` не форматирует TB. Нужен `expect(formatSize(1024 ** 4)).toBe("1 TB")` |
| 4 | `src/shared/lib/size-format.ts:8:22` ArithmeticOperator: `sizes.length - 1` → `+ 1` | **слабый ассерт**: верхний clamp не исполняется; для `bytes >= 1024 ** 5` мутант даёт `"1 undefined"`. Нужен `expect(formatSize(1024 ** 5)).toBe("1024 TB")` |

Пункты 3–4 — кандидаты в следующий батч (тест `size-format.test.ts` уже FIXED, но Stryker показал,
что покрытие единиц неполное).

## Батч B5 — 10 тестов в 7 строках ledger

`server/core` и `shared/lib` CONFIRMED-строк не имеют (закрыты ранее), поэтому заход:
`packages/cli` → `packages/shared` → `shared/ui`.

| # | тест | зелёный → сломал → красный → вернул |
| --- | --- | --- |
| 1 | `cli/core/updater` — сеть не кешируется | 23 → `.catch` пишет кеш: `1 failed \| 22` → 23 |
| 2 | `cli/core/updater` — битый кеш восстанавливается | 23 → `return` в catch чтения: `1 failed \| 22` → 23 |
| 3 | `cli/staging.formatter` — точные байты `25 B` | 3 → `bytes + 1`: `1 failed \| 2` → 3 |
| 4 | `cli/ui/markdown` — нумерованный список окрашен | 11 → убрать `pc.cyan(num)`: `1 failed \| 10` → 11 |
| 5 | `cli/ui/markdown` — заголовки с маркерами | 11 → убрать `━━━` у H2: `1 failed \| 10` → 11 |
| 6 | `cli/ui/markdown` — цитата с баром | 11 → `│` → `>`: `1 failed \| 10` → 11 |
| 7 | `shared/errors` — якорные коды | 5 → удалить `FIELD_REQUIRED`: `1 failed \| 4` → 5 |
| 8 | `shared/ui/button.motion` — бюджет 160ms | 3 → `active:duration-1000`: `1 failed \| 2` → 3 |
| 9 | `shared/ui/input-otp.motion` — точный transition | 2 → добавить `,width`: `1 failed \| 1` → 2 |
| 10 | `shared/ui/sheet.motion` — длительность контента | 4 → closed 200→500: `1 failed \| 3` → 4 |

Все десять краснели ровно одним тестом (ни одного «больше одного»).

## Ledger и дельта

- **42 FIXED** (2 — BY AUDITOR) · **39 CONFIRMED** · **2 REFUTED** = 83.
- DECORATION/MISPLACED: 3 REWRITTEN · 4 DELETED · 1 MOVED · 1 UNVERIFIED = 9.
- Тесты: web **3228 → 3228**, cli **289 → 289** (усилены существующие), shared **16 → 17**
  (+1 «keeps the codes the web client and CLI branch on»). Итого +1.

---

# Фаза 3.7 — Stryker после, PII-инварианты, батч B6

## Stryker: было → стало

Добавлены `expect(formatSize(1024 ** 4)).toBe("1 TB")` и
`expect(formatSize(1024 ** 5)).toBe("1024 TB")` (новый тест, `size-format.test.ts`).

| | mutants | killed | survived | MSI | время |
| --- | ---: | ---: | ---: | ---: | ---: |
| до | 26 | 22 | 4 | 84.62% | 8 s |
| после | 26 | **24** | **2** | **92.31%** | 7 s |

Оба выживших — эквивалентные: `size-format.ts:2:7` (`bytes == null` subsumed by
`!Number.isFinite`) и `:2:51` (`<= 0` vs `< 0` для нуля даёт тот же `"0 B"`). `size-format.ts`
не менялся; файл побайтово цел, `.stryker-tmp`/setup-файлов нет, `@ts-nocheck` = 0.

## PII-инварианты аналитики

1. **Semgrep** — `.semgrep/rules/dxnx-analytics-no-pii.yaml`: `trackServerEvent` не принимает
   поля/значения `error`, `errorMessage`, `stack`, `path`, `sha`, `content`, `diff`, `owner`,
   `repoName`, `filePath`. Матч по ключу объекта или по значению-идентификатору, поэтому
   `is_unexpected: !(error instanceof Error)` и `reason: "sha_match"` не считаются утечкой
   (первая, слишком широкая версия правила давала 3 таких ложных срабатывания — исправлено).
   `bun run security:semgrep` → **exit 0, 488 rules, 1959 files, 0 findings**.
2. **Harness-тесты** (мок `@trigger.dev/sdk`, `trackServerEvent`, run задачи):
   - `analyze-repo.task.test.ts` — путь SHA-match: событие `repo_analysis_skipped`, `duration_ms`,
     точный набор ключей `analysis_id/duration_ms/reason`.
   - `analyze-pr.task.test.ts` — repo не найден: `pr_analysis_failed`, точные ключи, нет
     `errorMessage/owner/repoName`.
   - `generate-fix.task.test.ts` — repo не найден: `fix_generation_failed`, точные ключи, нет
     `errorMessage`.

   Red-proof: `current_sha: currentSha` в analyze-repo → `1 failed`; `error_message: errorMsg`
   в analyze-pr и generate-fix → по `1 failed`. Первая версия ассерта analyze-repo проверяла
   только camelCase-строку и пропускала `current_sha` — заменена на точный набор ключей.

## Батч B6 — 10 строк ledger

| # | тест | зелёный → сломал → красный → вернул |
| --- | --- | --- |
| 1 | `sidebar.motion` — точный список transition | 2 → `,left` в source: `1 failed \| 1` → 2 |
| 2 | `copy-button.motion` — бюджет 300ms | 3 → `duration-1000`: `1 failed \| 2` → 3 |
| 3 | `text-animate` — литерал 0.45 | 7 → `ENTER_DURATION = 0.5`: `1 failed \| 6` → 7 |
| 4 | `admin-review.service` — select через relation | 10 → `repoId: true` в select: `1 failed \| 9` → 10 |
| 5 | `analysis-core.router` — удалены тавтология и дубль | 3 → 1 (exact-list остаётся) |
| 6 | `analysis-repo.router` — то же | 3 → 1 |
| 7 | `analysis-pr-fixes.router` — то же | 3 → 1 |
| 8 | `analysis-docs.router` — то же + `toBeDefined` | 3 → 1 |
| 9 | `analysis.mapper` — конкретные поля вместо `toExplainBase` | 37 → `summary: []`: `1 failed \| 36` → 37 |
| 10 | `evidence-support` — имя + `toPath` резолва | 10 → `toPath: importPath`: `3 failed \| 7` → 10 |

Пункт 10 — единственный, где краснело больше одного: мутация `toPath` ломает все три теста,
которые проверяют резолв рёбер; целевой среди них есть. Пункты 5–8 — удаление тестов, которые
не могли упасть независимо (уникальность `Object.keys`, дубли exact-list, `toBeDefined`), сами
exact-list проверки сохранены.

## Ledger и дельта

- **52 FIXED** (2 — BY AUDITOR) · **29 CONFIRMED** · **2 REFUTED** = 83.
- DECORATION/MISPLACED: **6 REWRITTEN · 1 DELETED · 1 MOVED · 1 UNVERIFIED** = 9
  (три task-файла переписаны в harness-тесты, `string-utils` удалён как дубль).
- Тесты: web **3228 → 3224** (файлов 346 → 349). Дельта = +4 новых (3 harness + TB/clamp)
  − 8 удалённых тавтологий/дублей; cli **289 → 289**, shared **16 → 17**.

---

# Фаза 3.8 — покрытие spec, semgrep snake_case, B7 и финальный Stryker

## Coverage exclude

В `apps/web/vitest.config.ts` третьей строкой добавлен `"**/*.spec.ts"` рядом с `*.test.ts`/`*.test.tsx`.
Больше в конфиге ничего не менялось.

## Semgrep: snake_case и тесты правила

- Key-regex расширен: `error_?msg|error_?message|stack_?trace|temp_?clone_?path|clone_?path|current_?sha|repo_?owner|repo_?name|file_?path` и остальные варианты из задания.
- Фикстура `.semgrep/rules/dxnx-analytics-no-pii.ts`: 19 `ruleid` (camelCase и snake_case, включая `error_message`, `current_sha`, `file_path`, `stack_trace`) и 5 `ok` (aggregate, boolean, `reason: "sha_match"`, ids).
- `.semgrep/rules/` добавлен в `.semgrepignore`: фикстура намеренно содержит запрещённые паттерны и иначе давала 19 findings в общем скане.
- `bun run security:semgrep:test` → **1/1 ✓ All tests passed**.
- `bun run security:semgrep` → **exit 0, 488 rules, 1959 targets, 0 findings**. (1962 → 1959: из целей ушли три YAML-файла каталога правил.)

## Дельта тестов

`3228 − 8 + 3 + 1 = 3224`. Четвёртый добавленный тест — `size-format.test.ts`
«formats TB and clamps beyond the largest unit» (два ассерта из Stryker). В B7: +1
(`switchWorkspace` positive) − 1 (тавтология `LanguageQuerySpec`), поэтому итог остался 3224.

## Батч B7 — 10 строк ledger

| # | тест | зелёный → сломал → красный → вернул |
| --- | --- | --- |
| 1 | `captures` — удалена тавтология `toEqual([])` | 2 → 1 (type-level проверка, runtime-дубль удалён) |
| 2 | `javascript` — route.path | 1 → убрать `get` из regex: `1 failed` → 1 |
| 3 | `python` — route.path/method | 1 → `@route.method`→`@route.verb`: `1 failed` → 1 |
| 4 | `code-metric-formulas` — штрафы циклов/nesting | 9 → cyclePenalty = 0: `1 failed \| 8` → 9 |
| 5 | `staging.service` — removeFile args | 3 → удалить вызов: `1 failed \| 2` → 3 |
| 6 | `analytics.schemas` — дата остаётся строкой | 15 → `z.coerce.date`: **`2 failed \| 13`** → 15 |
| 7 | `workspace.service` — positive switch + честное имя | 15 → `return null`: `1 failed \| 14` → 15 |
| 8 | `github-app` — токен доходит до клиента | 5 → `getPublicClient("")`: `1 failed \| 4` → 5 |
| 9 | `node-explainer` — cap 8 на 12 путях | 4 → `.slice(0, 10)`: `1 failed \| 3` → 4 |
| 10 | `init` — platform-failure hook | 11 → `source: "task"`: `1 failed \| 10` → 11 |

Пункт 6 — единственный с более чем одним красным: `z.coerce.date` ломает и exact-array тест
`TrendsSchema`, который тоже сравнивает дату строкой; это записано, не выдано за целевой.

## Финальный Stryker — 4 файла

Подробный разбор каждого survived — `.test-audit/mutation-runs.md` (archived survivor groups).

| файл | mutants | killed | survived | no coverage | MSI |
| --- | ---: | ---: | ---: | ---: | ---: |
| `staging.service.ts` | 46 | 6 | 7 | 33 | 13.04% |
| `optimizers.ts` | 236 | 99 | 101 | 35 | 42.37% |
| `date-utils.ts` | 86 | 50 | 14 | 22 | 58.14% |
| `shiki.ts` | 27 | 14 | 13 | 0 | 51.85% |

Ключевые находки: `staging.service` почти не покрыт (33 no-coverage, `stageGeneratedFix` не тестируется);
skeletonizer `optimizers` не имеет теста на содержимое (проверяется только `startsWith`); `redactSecrets`
проверяется `toContain` маркеров, поэтому инверсия IP-lookbehind и однобуквенный email проходят.

## Ledger и итог

- **62 FIXED** (2 — BY AUDITOR) · **19 CONFIRMED** · **2 REFUTED** = 83.
- DECORATION/MISPLACED: 6 REWRITTEN · 1 DELETED · 1 MOVED · 1 UNVERIFIED = 9.
- Полный прогон: web **349/3224**, cli **42/289**, shared **4/17**; type-check **0 ошибок / 1413 файлов**.

---

# Фаза 3.9 — ренаме, motion в гейт, слабые ассерты, B8

## 1. Имена

`git mv` (файлы на месте, индекс пуст после `git reset`):

| было | стало |
| --- | --- |
| `analysis/node-context.schemas.test.ts` | `analysis/analysis.mapper.node-context.test.ts` |
| `shared/lib/appearance-themes.test.ts` | `shared/lib/appearance-preferences.themes.test.ts` |
| `billing/billing.faults.test.ts` | `billing/billing.events.faults.test.ts` |
| `shared/utils/get-branch-name.test.ts` | `shared/utils/index.branch-name.test.ts` |

Импорты не менялись: все они относительные и остались в том же каталоге. Переименованные файлы:
`13 passed` (web) и `3 passed` (shared).

## 2. Motion source-grep → гейт

`apps/web/scripts/check-styles.ts` расширен: 7 line-правил (transition-all, ease-in, scale-0,
duration > 300ms, `transition: "all"`, repo-map node/dead transition) и 5 file-правил
(chart mount animation, marketing chart, hover curve, node duration, exit frame pinned).

Red-proofs:
- `transition-all` в `button.tsx` → `check:styles` падает `motion-transition-all`, 1 violation;
- убрать `isAnimationActive={false}` из `repo-trends-chart.tsx` → `chart-mount-animation`;
- 120ms → 200ms в `use-map-layout.ts` → `repo-map-hover-transition`.
После каждого — `check:styles: OK`.

Три теста удалены; в ledger помечены **MOVED TO GATE**. Sentry source-grep оставлены с пометкой
**ACCEPTED** (Next требует конфиг в корне, vitest видит только `src/**`).

## 3. Слабые ассерты из survivors

| файл | до (killed/survived, MSI) | после | что исправлено |
| --- | --- | --- | --- |
| `optimizers.ts` | 99/101, 42.37% | **139/73, 59.32%** | `redactSecrets` — точный вывод (IP-lookbehind, email, JWT); skeletonizer — тело функции заменяется, подпись цела; short non-source документ не скелетонизируется |
| `date-utils.ts` | 50/14, 58.14% | **72/5, 83.72%** | дефолт `"—"`, будущие даты, years/months/days/hours/minutes, 24-часовой `formatFullDate` |
| `shiki.ts` | 14/13, 51.85% | **17/10, 62.96%** | `isKnownLang` (py ≠ text), дефолтный `typescript`, неизвестный язык |

Оставшиеся: date-utils — 5 эквивалентных (NaN-guard за `catch`, мёртвая ветка weeks); shiki — 10
эквивалентных (кэш next/cache в unit — pass-through, пустой lang нормализуется); optimizers — 73,
разобраны по группам в `mutation-runs.md` (archived survivor groups) (эквиваленты isAiTextLike/unwrap/finally и слабые
маркерные тесты truncate/IP/license).

## 4. Батч B8 — 10 строк ledger

| # | тест | зелёный → сломал → красный → вернул |
| --- | --- | --- |
| 1 | `git-metrics` — icon каждой метрики | 5 → `icon: undefined`: `1 failed \| 4` → 5 |
| 2 | `floating-card-stats` — payload в обратном порядке | 4 → `Object.keys(stats)`: **`2 failed \| 2`** → 4 |
| 3 | `node-connections` — убран мёртвый `isSelfId`, тест бьёт по pre-filter | 9 → убрать pre-filter: `1 failed \| 8` → 9 |
| 4 | `pr-details` — значения stats | 5 → `affectedNodes → 0`: `1 failed \| 4` → 5 |
| 5 | `integration/entitlements` — положительный контроль gate | 8 → always LIMIT_EXCEEDED: `1 failed \| 7` → 8 |
| 6 | `integration/tenancy` — positive `assertRepoAccess` | 7 → always NOT_FOUND: `1 failed \| 6` → 7 |
| 7 | `integration/admin-user-service` — честное имя (last-admin guard в unit) | name-only |
| 8 | `scripts/bench-lib` — точные p95/p99 | 3 → `at(50)` для p95: `1 failed \| 2` → 3 |
| 9 | `scripts/check-migrations` — полный список из ФС | 6 → каждая вторая миграция: `1 failed \| 5` → 6 |
| 10 | `api/agent/chat` — позитивная запись сообщения | 5 → убрать `chatMessage.create`: `1 failed \| 4` → 5 |

Пункт 2 — единственный с двумя красными: `Object.keys(stats)` заодно ломает unknown-key фильтр.

## Итог

- Ledger: **72 FIXED** (2 — BY AUDITOR) · **9 CONFIRMED** · **2 REFUTED** = 83.
- DECORATION/MISPLACED: 6 REWRITTEN · 1 DELETED · 1 MOVED · 1 UNVERIFIED; плюс 3 теста MOVED TO GATE,
  2 Sentry-теста ACCEPTED.
- Unit: **3224** (файлов 349 → 346): −14 motion-тестов, +14 новых (date 7, shiki 4, optimizers 2, chat 1).
  Integration: +1 (entitlements positive); tenancy — те же 7 тестов с добавленным позитивом.
- Полный прогон: web 346/3224, cli 42/289, shared 4/17; integration (3 файла) 34 passed.
- type-check: 0 ошибок / 1410 файлов (минус 3 удалённых теста).
