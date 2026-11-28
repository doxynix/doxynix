# Аудит тестов Doxynix — отчёт (Фаза 2)

Дата: 2026-11-22 · ревизия: `main`, рабочее дерево · код не изменялся.

Источник: `.test-audit/ledger.md` — 432 файла, 3448 тестов, 6724 `expect`, 1123 мока.

## 0. Как считали и чего эти цифры не значат

- Числа `тестов / expect / моков` посчитаны статически (`it|test` с модификаторами, `expect`-семейство,
  `vi.mock|vi.fn|vi.spyOn`). Они не равны «проверкам»: `expect(fn).not.toThrow()` — это один expect,
  но иногда ноль содержательных утверждений.
- Каждая строка прочитана целиком; все не-OK вердикты перепроверены мной вручную по `file:line`.
  Несколько вердиктов субагентов отклонено как ложные (см. `## 5`).
- Покрытие — **только unit-прогон**: `vitest.config.ts` исключает `src/tests/**`, поэтому ветки,
  которые добивает интеграционный набор, в отчёте выглядят непокрытыми. Это карта unit-слепых зон,
  а не «не покрыто ничем».
- `test:coverage` в offline-режиме (`CI=true`, без Doppler) падает на `new Resend(...)`:
  `RESEND_API_KEY` не задан в `setup-env.ts`. Прогон ниже сделан с `RESEND_API_KEY=re_test_placeholder`:
  **350 файлов / 3240 тестов зелёные**, 64.01% statements, 62.03% branches.

## 1. Сводка

| Область | файлов | тестов | expect | моков | OK | WEAK | DECORATION | MISPLACED |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `server/modules` (слайсы) | 176 | 1655 | 3353 | 687 | 137 | 34 | 5 | 0 |
| `server/core` + `server/domain` | 44 | 348 | 619 | 180 | 36 | 7 | 0 | 1 |
| `server/utils` | 17 | 176 | 340 | 18 | 15 | 1 | 1 | 0 |
| `shared/lib` | 35 | 291 | 482 | 23 | 31 | 4 | 0 | 0 |
| `shared/ui` + `config` + `i18n` | 17 | 75 | 106 | 0 | 10 | 7 | 0 | 0 |
| `app/entities/features/widgets` | 56 | 389 | 629 | 71 | 47 | 9 | 0 | 0 |
| integration / stripe / e2e | 36 | 215 | 615 | 19 | 25 | 9 | 2 | 0 |
| `packages/cli` | 42 | 258 | 513 | 114 | 33 | 9 | 0 | 0 |
| `packages/shared` | 4 | 16 | 22 | 5 | 3 | 1 | 0 | 0 |
| `prisma` + `scripts` | 5 | 25 | 45 | 6 | 3 | 2 | 0 | 0 |
| **Итого** | **432** | **3448** | **6724** | **1123** | **340** | **83** | **8** | **1** |

Ключевое: слабых тестов много не там, где их меньше всего (unit-утилиты), а ровно в тех местах,
где цена ошибки выше — auth, audit, billing, admin, tenancy. 83 WEAK — это не «плохой репозиторий»:
это 83 места, где зелёный CI не является доказательством.

## 2. Топ-20 по риску

Ранжировано по «цена регрессии × незаметность». Для каждого: что тест обещает, что он на самом деле
доказывает и какая регрессия пройдёт зелёной.

1. **`apps/web/src/server/core/auth/verify-api-key.test.ts:90`** — ни один из 7 тестов не проверяет
   *успешный возврат* `verifyAndUseApiKey`; проверяются только `findUnique`-select и запись `lastUsed`.
   Регрессия `return null` для валидного ключа, или возврат сессии с чужим `workspaceId/userId`, оставит
   7/7 зелёными. Это единственный gate для Bearer-ключей CLI и MCP.

2. **`apps/web/src/server/modules/audit-logs/audit.service.test.ts:29`** — `where.userId` не проверяется
   ни в одном из 5 тестов (`userId` встречается только в фикстуре). Снятие фильтра в `getActivityLogs`
   даёт кросс-пользовательскую утечку журнала аудита при полностью зелёном CI.

3. **`apps/web/src/server/modules/banned-emails/banned-email.service.test.ts:118`** — ключевой тест
   «looks up accounts by the derived hash» утверждает `where: { emailHash: expect.any(String) }`.
   Любая строка проходит: смена нормализации, соль, сам алгоритм — и сессии заблокированного адреса
   перестают отзываться, а тест зелёный.

4. **`apps/web/src/server/modules/users/admin-user.service.test.ts:291`** — «promotes a plain user»
   проверяет только `toHaveBeenCalledTimes(1)` и что `count` не звали. `data.role` не утверждается:
   запись роли `USER` вместо `ADMIN` (или `where` по чужому id) проходит.

5. **`apps/web/src/tests/integration/security-complex.test.ts:129`** — `return` внутри `catch`:
   если админский transfer владения падает с «result is not allowed to be read back», тест выходит
   *до* единственной проверки, что репозиторий действительно передан. Зелёный — при любом исходе.

6. **`apps/web/src/server/modules/api-keys/api-key.service.test.ts:361`** — тест называется
   «defaults to full access when no scope is chosen», но передаёт `scopes: ["FULL"]` явно.
   Ветка дефолта (`api-key.service.ts:255-256`) не исполняется ни этим тестом, ни покрытием
   (см. §3). Регрессия дефолта в `[]` или `["MCP"]` — CLI-ключи молча теряют права.

7. **`apps/web/src/server/modules/billing/billing.operations.test.ts:222`** — `canonicalRequestHash`
   сравнивается с вызовом самой себя на идентичном литерале. Замена канонизации на `JSON.stringify`
   без сортировки ключей сохраняет тест зелёным, ломая идемпотентность billing-операций
   (`{a,b}` и `{b,a}` дают разные ключи → дубль списания).

8. **`apps/web/src/features/repo-analytics/model/dashboard-parsers.test.ts:37`** — «client ↔ server
   hash»: обе стороны строятся *одним и тем же* хелпером из одного входа, равенство тавтологично.
   Именно этот тест должен ловить рассинхрон prefetch-ключа (silent no-prefetch / hydration mismatch),
   и именно его он поймать не может.

9. **`apps/web/src/tests/integration/property.test.ts:33`** — property-тест «Anonymous Isolation»
   гоняет `findFirst` по случайному uuid/имени на **пустой** БД (`cleanupDatabase()` в `beforeEach`).
   `repo == null` верно при любой политике, включая полностью удалённую. 50 прогонов fast-check
   не доказывают ничего; при этом файл выглядит как «у нас есть fuzzing безопасности».

10. **`apps/web/src/tests/integration/business-constraints.test.ts:167`** — «Session Token privacy»:
    bob не читает сессию alice, но никто не проверяет, что alice читает **свою**. Политика,
    запрещающая чтение сессий всем, проходит; регрессия «сессии больше не читаются» тоже.

11. **`apps/web/src/tests/integration/user-admin.test.ts:53`** — админский апдейт роли проверяется
    `resolves.toBeDefined()`. Молчаливый no-op (политика разрешила update, но `data` потерялся)
    проходит как «Admin powers».

12. **`apps/web/src/tests/integration/admin-user-service.test.ts:170`** — «refuses to demote or ban the
    last active admin»: бан отменяется потому, что актор `bob` — обычный USER (policy deny), а не
    потому, что админ последний. Guard `assertNotLastAdmin` для бана не исполняется;
    «забанить единственного админа» может стать разрешено.

13. **`packages/cli/src/core/git.test.ts:59`** — тест пинит **баг**: `HEAD` = `refs/heads/release/cli`,
    ожидание — `"cli"`. Функция теряет префикс, а тест требует, чтобы потеря сохранилась.
    У пользователей с ветками вида `release/cli`/`feature/x` ломаются имя ветки, PR-контекст и
    `getBranchName`. Это не «слабый тест», это зафиксированное неверное поведение.

14. **`apps/web/src/server/core/field-encryption/extension.test.ts:39`** — «round-trips a User email
    through the shared cipher and keyring» шифрует и проверяет только префикс `v1.aesgcm256.`.
    Расшифровка не вызывается; поломка `decryptString`, keyring или fingerprint остаётся зелёной.
    Единственный тест, названный round-trip, round-trip не делает.

15. **`apps/web/src/server/core/api-error.test.ts:74`** — «masks a non-public code's message in
    production» проверяет `error.publicMessage` (сырой SQL) и `code`, но **не** `clientMessage()`,
    который и уходит клиенту. Регрессия, возвращающая `publicMessage` в ответ, пройдёт: тест
    утверждает наличие секрета, а не его маскировку.

16. **`apps/web/src/app/api/agent/chat/route.test.ts:209`** — `chatMessage.create` встречается только
    в `not.toHaveBeenCalled()` (ветка «нет сессии»). Позитивного теста на запись сообщений нет:
    удаление персистенции истории агента не уронит ни один тест.

17. **`apps/web/src/app/api/mcp/mcp-utils.test.ts:51`** — «withhold every key-management tool»:
    массив из 4 инструментов, но утверждения только для `createApiKey`/`updateApiKey`.
    `revokeApiKey` или `listApiKeys`, попавшие в MCP-поверхность, не ловятся — а комментарий рядом
    прямо описывает риск (MCP-ключ, который может выписать себе FULL).

18. **`apps/web/src/tests/stripe/test-clocks.test.ts:84`** — `waitForEvent` ищет `billingEvent` по
    `type` без workspace/подписки: событие предыдущего теста удовлетворяет ожидание мгновенно.
    Рядом: `:134` `not.toBeNull()` пропускает `undefined`; `:291` `issue == null || severity ===
    "CRITICAL"` истинно и когда TAX_LOCATION-issue вообще нет. Stripe-набор — единственное место,
    где проверяется реальное биллинговое поведение, и его ожидания местами не привязаны к субъекту.

19. **`apps/web/src/server/modules/analysis/analysis.mapper.test.ts:743`** — ожидание собирается
    тем же `analysisMapper.toExplainBase/toStructureNodeBase`, что и результат. Маппер на 872 строки
    имеет 85 expect, но ключевая проверка «панель получает полный payload» тавтологична:
    потерянное поле исчезнет с обеих сторон сравнения.

20. **`apps/web/src/tests/integration/tenancy-isolation.test.ts:286`** — `getAnalysisContext` и
    `assertRepoAccess` проверены только отказом для чужого workspace. Позитивного контроля
    (владелец с верным workspace получает контекст) в файле нет: «всегда NOT_FOUND» проходит.

Ещё 8, которые не вошли в топ-20, но стоит держать в голове:
`entitlements.test.ts:69` (только отказы, always-blocking gate зелёный), `analysis-docs.router.test.ts:32`
(`toBeDefined` вместо равенства схем), `path-classify/score.test.ts:59` (api=90 неотличим от
runtimeSource=80), `entitlements.test.ts:160` (expired grace подменён `hasAccess:false`),
`billing.events.test.ts:283` (`"billingLedgerEntry" in dbMock` — проверка формы мока),
`github-app.service.test.ts:129` (токен не проверяется на входе в sync),
`queries/javascript.test.ts:42` и `python.test.ts:47` (имя обещает routes, проверены symbols),
`e2e/home.spec.ts` (body виден и на 500 — единственный E2E ничего не различает).

## 3. Покрытие: непокрытые ветки (unit-прогон)

Общий процент неинтересен (64% statements / 62% branches) и порога в конфиге нет. Интересны
конкретные ветки, которые unit-набор не исполняет. Ниже — самые дорогие.

### Service-модули (`*.service.ts`)

| файл | непокрытых веток | что именно не исполняется |
| --- | ---: | --- |
| `server/modules/workspaces/workspace.service.ts` | 59 | `repo == null`, `structureNode == null`, `overview == null` (L17–123), ветки участников/биллинга L219–266 |
| `server/modules/repos/github-app.service.ts` | 47 | L54–73 (нет installation / нет токена), L118–158 (пустой список, ошибки sync), L174–224 |
| `server/modules/analytics/analytics.service.ts` | 31 | **все** `?? 0` / `?? []` fallback'и L72–107: агрегат вернул null → дашборд молча показывает 0 |
| `server/modules/analysis/services/fixes.service.ts` | 30 | `repo == null`, `fix == null`, `AppError`-ветки L49–105, staged-ветки L259–349 |
| `server/modules/analysis/services/workspace-search.service.ts` | 25 | ранние выходы `score === 0` (L45/66/86/108/131), null-структура L36 |
| `server/modules/analysis/services/analysis-lifecycle.service.ts` | 22 | `cachedSha`, `PENDING`, `jobId != null`, tenant-mismatch L387, невалидные метрики L430 |
| `server/modules/users/admin-user.service.ts` | 21 | L122, L248, L297–349 — ошибки/пустые выборки при смене роли и бане |
| `server/modules/analysis/services/doc-sync.service.ts` | 18 | каждый `generatedX != null` (L30–46), пустой `filePaths`, `installation == null` |
| `server/modules/repos/repo.service.ts` | 11 | L107–143, L241 — fallback'и и пустые страницы |
| `server/modules/users/user.service.ts` | 11 | L56–167 — ветки отсутствующего пользователя/сессии |
| `server/modules/api-keys/api-key.service.ts` | 7 | **L255-256 — дефолт scopes**; `payload == null` L87/191; `count === 0` L238/269 |

### `shared/lib`

| файл | непокрытых веток | что именно не исполняется |
| --- | ---: | --- |
| `hooks/use-auto-scroll.ts` | 26 | весь хук: `container == null` (L6/34/47/60), throttle-таймеры L52–76, ветки первого ребёнка L101–103. Файл имеет **1 тест** (`use-auto-scroll.test.ts`, 14 строк) |
| `mermaid-render.ts` | 25 | custom theme, `themeVariables`, `darkMode`, все `??`-дефолты L47–70 |
| `hooks/use-shiki-highlight.ts` | 23 | `!enabled || code === ""`, отмена, все состояния L36–94 |
| `image-compression.ts` | 19 | fallback без `createImageBitmap`/`OffscreenCanvas`, `!ctx`, `bitmap.close` L21–76, L143–145 |
| `appearance-preferences.ts` | 15 | L85–101 (запись/ошибки storage), L169–269 (схемы/подписки) |
| `scroll.ts` | 14 | L22–42, L64–66 — границы scroll-контейнера |
| `hooks/use-resize-observer.ts` | 8 | cleanup и отсутствующий ResizeObserver |
| `hooks/use-click-outside.ts`, `use-copy-to-clipboard.ts`, `use-typewriter.ts` | по 7 | ранние выходы и cleanup |
| `date-utils.ts` | 6 | L36–48: ветки years/weeks/hours в relative-формате |
| `workspace-cookie.ts` | 6 | отсутствующая/битая cookie |

Что с этим делать: это не список «написать тесты на всё». Приоритет — ветки, где fallback маскирует
ошибку: `analytics.service` (`?? 0` → дашборд врёт нулями), `api-key.service:255` (дефолт прав),
`use-auto-scroll` (хук без единого поведенческого теста при 26 ветках), `image-compression`
(браузерные fallback'и).

### Пробелы покрытия (не WEAK)

Это не ложная уверенность: тест честно проверяет свою ветку, но соседняя не исполняется ничем.

- `shared/lib/file-saver.ts` — покрыта только SSR-ветка (`window === undefined`). Браузерная
  (`Blob` → `anchor.download/click`, `revokeObjectURL`) не исполняется; удаление `anchor.click()`
  пройдёт зелёным.
- Analytics-инварианты Trigger-задач — **закрыты** (semgrep-правило + harness-тесты, см. ниже).
- E2E: `home.spec.ts` переписан на `status === 200` + реальный h1, но **не исполнялся**. Для
  проверки: установленный chromium и `CI=true RESEND_API_KEY=… DATABASE_URL=… bun --filter
  @doxynix/web test:e2e`; `playwright.config.ts` сам поднимает dev server (`webServer`), база — та же
  `dxnx_web_test`.
- `server/core/field-encryption` — реальная проводка Prisma-расширения (`enhance` + БД) не покрыта
  ни unit, ни integration. `field-encryption.surface.test.ts` (бывший `.integration`) проверяет
  только чистые `rewrite`/`cipher`; тест расширения на реальной схеме отсутствует.

Закрыто в 3.6:

- PII-инварианты аналитики: `.semgrep/rules/dxnx-analytics-no-pii.yaml` запрещает поля
  `error/errorMessage/stack/path/sha/content/diff/owner/repoName/filePath` в `trackServerEvent`
  (`bun run security:semgrep` — 0 findings) плюс три harness-теста
  `tasks/{analyze-repo,analyze-pr,generate-fix}.task.test.ts`: имя события, `duration_ms`, точный
  набор ключей и отсутствие error/owner/repoName в payload.

## 4. Инфраструктурные находки

- **Stryker мутирует пустоту.** `stryker.config.json` содержит `src/server/services/**/*.ts`, но
  каталога `src/server/services` не существует: все сервисы лежат в `src/server/modules/**/<slice>.service.ts`.
  Значит `test:stryker` покрывает только `server/utils` и `shared/lib`, а 176 файлов слайсов
  (1655 тестов) не мутируются вообще. Это объясняет, почему выжившие мутанты в сервисах никем не видны.
- **`CI=true` ломает unit-прогон.** `setup-env.ts` не задаёт `RESEND_API_KEY`, а `src/server/core/auth/index.ts:48`
  создаёт `new Resend(...)` на import. Без Doppler 8 файлов не импортируются. Это же делает
  `bun run test` в CI-подобном окружении неполным.
- **Единственный E2E проверяет `body`.** `home.spec.ts` проходит на странице 500 и на пустом layout.
- **Интеграционный `field-encryption.integration.test.ts` не интеграционный**: нет ни `prisma`, ни
  `enhance`, ни расширения — только `rewrite`/`cipher`. Реальная проводка шифрования к схеме
  не проверяется нигде на этом уровне.
- **`concurrency.test.ts`** проверяет atomic increment и rollback самого Postgres/Prisma через сырой
  клиент — это не поведение продукта.

## 5. Отклонённые вердикты (чтобы не тащить их в Фазу 3)

Проверка вручную отменила несколько «находок» субагентов: `notification-cache.test.ts:26`
(items в тестах непустые, `.every` не вакуумен), `appearance-preferences.test.ts:203`
(`expect(fn).not.toThrow()` действительно вызывает функцию), `billing.reconciliation.test.ts:724`
(отсутствие метода в моке приводит к TypeError — запись в Stripe ловится), `admin-user-service.test.ts:93`
(`banExpires: null` явно утверждается), `animated-circular-progress-bar.motion.test.ts:22`
(длительность идёт через `--transition-length`, пин 400ms ловит изменение),
`public-header-wrapper.motion.test.ts` (точное выражение `reduceMotion ? 0 : "-100%"` запинено),
`audit.formatter.test.ts:7` (happy-path корректен; отсутствие пустого списка — долг, не слабость).

## 6. Предложение на Фазу 3 (нужно ваше «ок»)

Правило: одна правка = один тест (+ исходник, если тест вскрыл баг), и обязательный протокол
`сломал поведение → тест покраснел → вернул`. Ослаблять утверждения нельзя, `.skip` и снапшоты — нет.

Очередь (по убыванию риска, максимум 10 за заход):

| # | тест | что чиним |
| --- | --- | --- |
| 1 | `core/auth/verify-api-key.test.ts` | позитив: валидный ключ → точный объект сессии/пользователя |
| 2 | `audit-logs/audit.service.test.ts` | `where.userId` в `getActivityLogs` |
| 3 | `banned-emails/banned-email.service.test.ts` | `emailHash` = `getRawHash("spam@example.com")`, а не `any(String)` |
| 4 | `users/admin-user.service.test.ts` | `data.role`/`where.id` в `setRole` |
| 5 | `api-keys/api-key.service.test.ts` | настоящий вызов без `scopes` → дефолт `[FULL]` (+ ветка `api-key.service.ts:255`) |
| 6 | `billing.operations.test.ts` | хеш от `{a,b}` против `{b,a}`, а не от идентичного литерала |
| 7 | `features/repo-analytics/.../dashboard-parsers.test.ts` | server-вход собрать вручную (не тем же хелпером), сверить ключ |
| 8 | `security-complex.test.ts` | убрать `return` из `catch`, утвердить передачу владения |
| 9 | `integration/property.test.ts` | сид одной строки перед fuzz (или заменить на детерминированные кейсы) |
| 10 | `packages/cli/core/git.test.ts` + `git.ts` | ожидать `release/cli`; это баг продукта, тест его закрепил |

После `ок` начну с №1–3 (auth/audit/banned-email) и покажу по каждому красный прогон до фикса.
Мутации Stryker — по 1–2 файлам за прогон (`src/shared/lib/...` и `src/server/utils/...`), только
после первых правок, чтобы был эффект.

### Статус: список 1–10 утверждён и выполнен

Все десять пунктов применены в рабочем дереве (без коммита). Пошаговые доказательства
«зелёный → сломал → красный → вернул → зелёный», итоговые прогоны и список проверок —
в `phase3.md`. Кратко: `@doxynix/web` unit 346 files / 3228 tests, integration 3 files / 8 tests,
`@doxynix/cli` 42 files / 288 tests, `@doxynix/shared` 4 files / 16 tests, type-check web — 0 ошибок.

Фаза 3.2–3.8: закрыты A1–A4, 8 в `server/modules`, B2, B4, B5, B6, B7 и все 9
DECORATION/MISPLACED (6 rewrite, 1 delete, 1 move, 1 unverified-прогон).
Итог ledger: **62 FIXED** (в т.ч. 2 — BY AUDITOR) · **19 CONFIRMED** · **2 REFUTED**.
Stryker: конфиг доведён до рабочего состояния, прогон `size-format.ts` — **26 мутантов,
24 killed, 2 survived (MSI 92.31%), 7 секунд**; оба выживших — эквивалентные
(`bytes == null` и `<= 0` для нуля). Финальные 4 файла (`staging.service`, `optimizers`,
`date-utils`, `shiki`): **395 мутантов, 169 killed, 135 survived, 90 no coverage**; разбор
каждого выжившего — ``.test-audit/mutation-runs.md` (archived survivor groups)`.


