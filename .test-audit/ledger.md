# Аудит тестов Doxynix — ledger

Дата: 2026-11-22. Ревизия: `main` (рабочее дерево, без правок кода).
Инвентаризация: 432 файла, 3448 тестов, 6724 утверждения.

Формат: `путь | тестов | expect | моки | вердикт | статус | причина`.
`моки` = `vi.mock` + `vi.fn` + `vi.spyOn`. Вердикты: **OK** / **WEAK** / **DECORATION** / **MISPLACED**.

Правила вердикта:
- **WEAK** — хотя бы один тест не может упасть по причине, заявленной в его имени; указан `file:line` и регрессия, которую он пропускает.
- **DECORATION** — файл проверяет проводку/моки/текст исходника, не исполняя поведение, либо не имеет дискриминирующего утверждения.
- **MISPLACED** — тест не того уровня (unit мокает БД ради policy; integration проверяет чистую функцию; интеграционный файл без БД).

Итог: **340 OK · 83 WEAK · 8 DECORATION · 1 MISPLACED**.

Статусы проверки (Task B): **FIXED 80** (в т.ч. 2 — FIXED BY AUDITOR) · **CONFIRMED 0** · **UNVERIFIED 1** (stripe test-clocks) · **REFUTED 2**.
DECORATION/MISPLACED (9): **REWRITTEN 6 · DELETED 1 · MOVED 1 · UNVERIFIED 1** (см. `phase3.md`, блоки B3/B6).
`REFUTED` — вердикт WEAK был неверен: тест валиден для своего утверждения, а найденный разрыв —
пробел покрытия/дублирование, а не ложная уверенность. `FIXED` — тест усилен 2026-11-22
(доказательства в `phase3.md`), вердикт в строке описывает состояние до правки.


Сумма по ledger: 3448 тестов, 6724 expect, 1123 моков.


## apps/web/prisma

_2 файлов · 10 тестов · 25 expect · 6 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/prisma/enum-generator.test.ts` | 5 | 18 | 6 | OK | — | Сортировка enum, точные литералы z.enum и const, ошибка без output, 4 сценария |
| `apps/web/prisma/field-encryption-generator.test.ts` | 5 | 7 | 0 | OK | — | hash-метаданные на исходном поле, relations, отсев моделей — точными объектами |

## apps/web/scripts

_2 файлов · 12 тестов · 14 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/scripts/check-migrations.test.ts` | 6 | 8 | 0 | WEAK | FIXED 2026-11-22 | :36-38 только непустота и сортировка: чтение половины каталогов миграций не поймано |
| `apps/web/scripts/test-db-name.test.ts` | 6 | 6 | 0 | OK | — | 6 граничных имён и суффиксов проверены литералами |

## apps/web/scripts/benchmarks

_1 файлов · 3 тестов · 6 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/scripts/benchmarks/bench-lib.test.ts` | 3 | 6 | 0 | WEAK | FIXED 2026-11-22 | :17-18 p95/p99 сравниваются только с медианой: p95, равный p50, останется зелёным |

## apps/web/src

_3 файлов · 12 тестов · 19 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/instrumentation-client.test.ts` | 4 | 9 | 0 | WEAK | FIXED 2026-11-22 | :22 перенос Sentry.init в idle-callback не ловится: обе проверки останутся зелёными |
| `apps/web/src/sentry.edge.config.test.ts` | 4 | 5 | 0 | OK | ACCEPTED | source-grep осознан: Next требует config в корне, vitest видит только src/** |
| `apps/web/src/sentry.server.config.test.ts` | 4 | 5 | 0 | OK | ACCEPTED | source-grep осознан: Next требует config в корне, vitest видит только src/** |

## app/_components

_1 файлов · 13 тестов · 16 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/app/_components/realtime-payloads.test.ts` | 13 | 16 | 0 | OK | — | Позитив и негатив по каждому событию, ключи сверены с конфигом |

## app/_components/realtime

_1 файлов · 3 тестов · 4 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/app/_components/realtime/analysis-progress.test.ts` | 3 | 4 | 0 | OK | — | Меняет только совпавшую активность, вторая и undefined проверены |

## app/_components/realtime/handlers

_1 файлов · 5 тестов · 15 expect · 4 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/app/_components/realtime/handlers/analysis.test.ts` | 5 | 15 | 4 | WEAK | FIXED 2026-11-22 | :74-76 updater из setQueriesData не вызывается: no-op патч прогресса пройдёт |

## app/api/agent/chat

_1 файлов · 4 тестов · 14 expect · 36 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/app/api/agent/chat/route.test.ts` | 4 | 14 | 36 | WEAK | FIXED 2026-11-22 | :209 chatMessage.create только в отрицании: удаление записи сообщений остаётся зелёным |

## app/api/mcp

_1 файлов · 4 тестов · 8 expect · 2 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/app/api/mcp/mcp-utils.test.ts` | 4 | 8 | 2 | WEAK | FIXED BY AUDITOR 2026-11-22 | :51-55 проверены лишь create/update: утечка revokeApiKey через MCP не ловится |

## app/api/proxy

_2 файлов · 18 тестов · 27 expect · 11 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/app/api/proxy/proxy-request.schema.test.ts` | 8 | 9 | 0 | OK | — | 8 кейсов: тело, заголовки, url, method; body сохраняется как есть |
| `apps/web/src/app/api/proxy/route.test.ts` | 10 | 18 | 11 | OK | — | SSRF-матрица IP, конверты 403/502, фильтрация заголовков литералами |

## app/api/realtime/auth

_1 файлов · 4 тестов · 8 expect · 8 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/app/api/realtime/auth/route.test.ts` | 4 | 8 | 8 | OK | — | Точный capability-JSON для авторизованного и анонима, конверт 500 |

## entities/api-key/model

_1 файлов · 3 тестов · 4 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/entities/api-key/model/api-keys.utils.test.ts` | 3 | 4 | 0 | OK | — | Точная строка маски для prefix, null и undefined |

## entities/notification/model

_1 файлов · 5 тестов · 5 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/entities/notification/model/notification-filters.utils.test.ts` | 5 | 5 | 0 | OK | — | Маппинг полей, ?? против \|\|, точные объекты на выходе |

## entities/repo/model

_7 файлов · 65 тестов · 111 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/entities/repo/model/editor-extensions.test.ts` | 2 | 2 | 0 | OK | — | Реальный парсер JS: валидный пусто, битый непусто |
| `apps/web/src/entities/repo/model/get-health-color.test.ts` | 6 | 12 | 0 | OK | — | Границы 49/50/79/80 и точные классы/переменные |
| `apps/web/src/entities/repo/model/git-metrics.test.ts` | 5 | 14 | 0 | WEAK | FIXED 2026-11-22 | :35 имя обещает icon, но icon не утверждается ни для одной метрики |
| `apps/web/src/entities/repo/model/repo-setup-utils.test.ts` | 26 | 33 | 0 | OK | — | Дерево, сортировка, выбор папок, дедуп — конкретными значениями |
| `apps/web/src/entities/repo/model/repo-workspace-navigation.test.ts` | 10 | 29 | 0 | OK | — | Точные href и параметры, двойное кодирование имени |
| `apps/web/src/entities/repo/model/stat-delta.test.ts` | 4 | 7 | 0 | OK | — | null/0/знак/reverseColor с точными классами |
| `apps/web/src/entities/repo/model/todo-markers.test.ts` | 12 | 14 | 0 | OK | — | Смещения, границы слов, классы и сброс lastIndex |

## features/agent/model

_2 файлов · 26 тестов · 39 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/agent/model/history-window.test.ts` | 15 | 19 | 0 | OK | — | prepend/индексы/дедуп с конкретными id и числами |
| `apps/web/src/features/agent/model/tool-context.test.ts` | 11 | 20 | 0 | OK | — | Лейблы, prettify и контексты по типам инструментов |

## features/agent/ui

_2 файлов · 6 тестов · 9 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/agent/ui/agent-stack-trace.test.ts` | 2 | 3 | 0 | OK | — | Стек с at против plain-ошибки и пустой строки |
| `apps/web/src/features/agent/ui/agent.motion.test.ts` | 4 | 6 | 0 | OK | — | Исходник: запрет bottom-твинов, наличие style и reduced-motion ветки |

## features/auth/model

_2 файлов · 6 тестов · 6 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/auth/model/magic-link.test.ts` | 3 | 3 | 0 | OK | — | Валидный email, мусор, 255 символов при лимите 254 |
| `apps/web/src/features/auth/model/two-factor-code.test.ts` | 3 | 3 | 0 | OK | — | 6 для TOTP, 11 для backup-кода пиннится литералом |

## features/high-five/model

_1 файлов · 6 тестов · 6 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/high-five/model/high-five-filters.test.ts` | 6 | 6 | 0 | OK | — | Регистронезависимый фильтр авторов и пакетов, точные группы |

## features/manage-subscription/model

_1 файлов · 12 тестов · 45 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/manage-subscription/model/usage-forecast.test.ts` | 12 | 45 | 0 | OK | — | Окно 30 дней, severity, chartRows и hitDay конкретными числами |

## features/notifications/model

_1 файлов · 5 тестов · 5 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/notifications/model/notification-cache.test.ts` | 5 | 5 | 0 | OK | — | patch счётчиков/списка/фида точными значениями; items в тестах непустые |

## features/notifications/ui

_1 файлов · 1 тестов · 4 expect · 5 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/notifications/ui/notifications-header.test.ts` | 1 | 4 | 5 | OK | — | Клик reset и payload по всем парсерам, limit исключён |

## features/repo-analytics/model

_1 файлов · 4 тестов · 8 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo-analytics/model/dashboard-parsers.test.ts` | 4 | 8 | 0 | WEAK | FIXED 2026-11-22 | :37-40 client и server строятся одним и тем же хелпером: hash-равенство тавтологично |

## features/repo-analytics/ui

_1 файлов · 2 тестов · 3 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo-analytics/ui/charts.motion.test.ts` | 2 | 3 | 0 | OK | MOVED TO GATE 2026-11-22 | правила перенесены в apps/web/scripts/check-styles.ts (check:styles), тест удалён |

## features/repo-code-viewer/model

_1 файлов · 5 тестов · 7 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo-code-viewer/model/repo-code-view.test.ts` | 5 | 7 | 0 | OK | — | Все ветки панели аудита и isBusy проверены конкретными булевыми значениями |

## features/repo-docs-viewer/model

_1 файлов · 4 тестов · 4 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo-docs-viewer/model/floating-card-stats.test.ts` | 4 | 4 | 0 | WEAK | FIXED 2026-11-22 | :25 payload-порядок совпадает с объявленным и алфавитным: сортировка вместо declared order пройдёт |

## features/repo-docs-viewer/ui

_1 файлов · 3 тестов · 6 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo-docs-viewer/ui/repo-docs-content.motion.test.ts` | 3 | 6 | 0 | OK | — | Проверяет конкретные классы анимации; удаление или смена бюджета роняет тест |

## features/repo-map/model

_7 файлов · 60 тестов · 100 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo-map/model/match-repo-map-nodes.test.ts` | 9 | 11 | 0 | OK | — | Точные множества совпадений, AND-логика, нормализация id и label |
| `apps/web/src/features/repo-map/model/node-connections.test.ts` | 9 | 9 | 0 | WEAK | FIXED 2026-11-22 | :35 id совпадает с path, поэтому удаление проверки isSelfId не меняет результат |
| `apps/web/src/features/repo-map/model/repo-map-hover.test.ts` | 11 | 20 | 0 | OK | — | Проверяет opacity, animated и комбинацию hover+filter конкретными значениями |
| `apps/web/src/features/repo-map/model/repo-map.motion.test.ts` | 3 | 5 | 0 | OK | MOVED TO GATE 2026-11-22 | правила перенесены в apps/web/scripts/check-styles.ts (check:styles), тест удалён |
| `apps/web/src/features/repo-map/model/use-map-layout.test.ts` | 14 | 24 | 0 | OK | — | Числовые размеры, clamp'ы, стили рёбер и позиции узлов проверены точно |
| `apps/web/src/features/repo-map/model/use-parent-groups.test.ts` | 10 | 16 | 0 | OK | — | Группировка, вложенные id, itemCount и parentId проверены конкретными значениями |
| `apps/web/src/features/repo-map/model/use-repo-map-hotkeys.test.ts` | 4 | 15 | 0 | OK | — | Последовательности и отказы резолвера проверены точными значениями |

## features/repo-pulls/model

_1 файлов · 5 тестов · 6 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo-pulls/model/pr-details.test.ts` | 5 | 6 | 0 | WEAK | FIXED 2026-11-22 | :74 значения nodes/findings/fixes/issues не проверяются: обнулённые счётчики зелёные |

## features/repo-setup/model

_4 файлов · 36 тестов · 52 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo-setup/model/analysis-display.test.ts` | 9 | 15 | 0 | OK | — | Статусы, приоритет отказа и прогресс проверены точными значениями |
| `apps/web/src/features/repo-setup/model/analysis-payload.test.ts` | 3 | 3 | 0 | OK | — | Отбор только выбранных файлов и fallback проверены массивами |
| `apps/web/src/features/repo-setup/model/realtime-parsers.test.ts` | 7 | 17 | 0 | OK | — | Валидные и битые входы проверены конкретными результатами |
| `apps/web/src/features/repo-setup/model/terminal-logs.test.ts` | 17 | 17 | 0 | OK | — | Парсинг, счётчики, фильтры и подсветка проверены точными структурами |

## features/repo/model

_1 файлов · 4 тестов · 10 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo/model/file-diff.test.ts` | 4 | 10 | 0 | OK | — | Полные строки diff с номерами строк и хунком проверены точно |

## features/repo/ui

_1 файлов · 1 тестов · 4 expect · 3 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/repo/ui/repo-filters.test.ts` | 1 | 4 | 3 | OK | — | payload reset сверяется с реальным repoParsers, все значения проверяются на null |

## features/settings/model/profile

_1 файлов · 16 тестов · 16 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/features/settings/model/profile/avatar-utils.test.ts` | 16 | 16 | 0 | OK | — | Санитизация имён и маппинг реальных Vercel-ошибок проверены точными ключами |

## server/core

_11 файлов · 96 тестов · 174 expect · 39 моков · WEAK 4, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/api-error.test.ts` | 27 | 69 | 2 | WEAK | FIXED 2026-11-22 | :74 «masks a non-public message» не вызывает clientMessage(): утечка SQL-текста пройдёт |
| `apps/web/src/server/core/audit-filters.test.ts` | 8 | 11 | 0 | OK | — | Bookkeeping-фильтр и coalescing проверены таблицей конкретных случаев |
| `apps/web/src/server/core/audit-operations.test.ts` | 5 | 7 | 0 | WEAK | FIXED 2026-11-22 | :33 пинованы 3 из 9 соответствий: createMany→CREATE останется зелёным |
| `apps/web/src/server/core/db.background.test.ts` | 3 | 6 | 6 | OK | — | Проверяет передачу задачи в after() и обе ветки фолбэка конкретным состоянием |
| `apps/web/src/server/core/db.pool.test.ts` | 4 | 4 | 0 | WEAK | FIXED BY AUDITOR 2026-11-22 | :45 единственное утверждение not.toBeUndefined: снимок пула из {} пройдёт |
| `apps/web/src/server/core/db.transaction.test.ts` | 5 | 12 | 4 | OK | — | Проверяет inline-режим, один $transaction и SQL блокировки с значениями |
| `apps/web/src/server/core/entitlements.test.ts` | 18 | 22 | 2 | WEAK | FIXED 2026-11-22 | :160 «expired grace» задан вручную hasAccess:false; analysisGate вообще не читает graceEndsAt |
| `apps/web/src/server/core/posthog-events.test.ts` | 6 | 6 | 4 | OK | — | Проверяет проброс свойств и distinctId на границе capture |
| `apps/web/src/server/core/posthog-server.test.ts` | 9 | 13 | 4 | OK | — | Флаги включения, параметры клиента и пересоздание после shutdown проверяются |
| `apps/web/src/server/core/realtime.test.ts` | 4 | 11 | 6 | OK | — | Batch-запрос, оба фолбэка и skip проверяются полными payload'ами |
| `apps/web/src/server/core/redis.test.ts` | 7 | 13 | 11 | OK | — | Асимметрия read/write/delete на реальных ошибках и pipeline-батч |

## server/core/ai

_3 файлов · 16 тестов · 32 expect · 11 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/ai/ai-constants.test.ts` | 10 | 16 | 11 | OK | — | Fallback-и на null/partial/malformed/throw и remote-конфиг проверены результатом |
| `apps/web/src/server/core/ai/docs-chat.prompt.test.ts` | 4 | 6 | 0 | OK | — | Проверяет конкретные строки списка страниц и формат цитирования |
| `apps/web/src/server/core/ai/schema-mismatch.test.ts` | 2 | 10 | 0 | OK | — | Положительные сигнатуры и негативные контрпримеры проверены |

## server/core/auth

_5 файлов · 32 тестов · 59 expect · 18 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/auth/api-key-scopes.test.ts` | 6 | 12 | 0 | OK | — | Все комбинации скоупов, включая FULL и legacy-пустой массив, проверены |
| `apps/web/src/server/core/auth/email.test.ts` | 4 | 8 | 0 | OK | — | Реальный рендер письма на en/ru с проверкой отсутствия чужого языка |
| `apps/web/src/server/core/auth/hooks.test.ts` | 8 | 12 | 9 | OK | — | Хуки проверены результатом data, апдейтами и отказом для забаненного email |
| `apps/web/src/server/core/auth/resolve-session.test.ts` | 7 | 11 | 4 | OK | — | Возвращаемый userId и запрет fallback к cookie проверены по веткам |
| `apps/web/src/server/core/auth/verify-api-key.test.ts` | 7 | 16 | 5 | WEAK | FIXED 2026-11-22 | :90 успешный возврат ключа не проверяется: return null для валидного ключа оставит 7/7 зелёными |

## server/core/billing

_2 файлов · 13 тестов · 24 expect · 13 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/billing/seat-preview.test.ts` | 5 | 8 | 4 | OK | — | Цены, needsCharge, periodEnd и отсутствие вызова Stripe проверены результатом |
| `apps/web/src/server/core/billing/seat-sync.test.ts` | 8 | 16 | 9 | OK | — | Итоговые quantity/synced и параметры Stripe-апдейта проверены по сценариям |

## server/core/field-encryption

_8 файлов · 72 тестов · 114 expect · 5 моков · WEAK 1, DECORATION 0, MISPLACED 1_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/field-encryption/cipher.test.ts` | 9 | 20 | 0 | OK | — | Пиннит совместимость с фикстурой, round-trip, tamper и отказ looksEncrypted на plain |
| `apps/web/src/server/core/field-encryption/config.no-salt.test.ts` | 4 | 4 | 1 | OK | — | Литеральный sha256 без соли ловит возврат бага «value+undefined» |
| `apps/web/src/server/core/field-encryption/config.test.ts` | 7 | 14 | 1 | OK | — | Литеральный дайджест с солью + согласие с getRawHash/getNormalizedHash |
| `apps/web/src/server/core/field-encryption/extension.test.ts` | 5 | 5 | 1 | WEAK | FIXED 2026-11-22 | :39 «round-trip» только проверяет префикс шифротекста: поломка decryptString зелёная |
| `apps/web/src/server/core/field-encryption/field-encryption.surface.test.ts` | 6 | 11 | 1 | MISPLACED | MOVED 2026-11-22 | перенесён на unit-уровень: не трогает БД/ZenStack, имя integration было ложным; реальная проводка extension — пробел покрытия |
| `apps/web/src/server/core/field-encryption/keyring.test.ts` | 6 | 7 | 0 | OK | — | Фикстура библиотеки, отказ на битых ключах и неизвестном fingerprint |
| `apps/web/src/server/core/field-encryption/rewrite.test.ts` | 31 | 48 | 1 | OK | — | Плотная матрица операторов, реляций, клонирования и ошибок с конкретными where-объектами |
| `apps/web/src/server/core/field-encryption/traverse.test.ts` | 4 | 5 | 0 | OK | — | Проверяет порядок обхода, состояние модели и защиту от циклов счётчиком |

## server/core/git

_2 файлов · 14 тестов · 19 expect · 11 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/git/clone.test.ts` | 5 | 5 | 11 | OK | — | Маскировка токена проверяется точным текстом ошибки, auth-заголовок — аргументом процесса |
| `apps/web/src/server/core/git/parse-url.test.ts` | 9 | 14 | 0 | OK | — | Полные объекты для трёх форматов URL плюс порт и ошибки ввода |

## server/core/github

_3 файлов · 14 тестов · 25 expect · 42 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/github/github-access-token.test.ts` | 3 | 5 | 6 | OK | — | Проверяет значение токена и число чтений внутри/вне request store |
| `apps/web/src/server/core/github/github-api.test.ts` | 8 | 13 | 23 | OK | — | Bus factor, маппинг и фолбэк токена проверяются значениями результата |
| `apps/web/src/server/core/github/github-content.test.ts` | 3 | 7 | 13 | OK | — | Скоуп workspace через точный where и отказ NOT_FOUND без вызова GitHub |

## server/core/history

_1 файлов · 10 тестов · 23 expect · 5 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/history/retention.test.ts` | 10 | 23 | 5 | OK | — | Баты, кап 100k, границы cutoff и сводки с конкретными числами |

## server/core/path-classify

_1 файлов · 13 тестов · 18 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/path-classify/score.test.ts` | 13 | 18 | 0 | WEAK | FIXED 2026-11-22 | :59 папка api даёт 90, но тест ждёт 80 и не отличает api от runtimeSource |

## server/core/tree-sitter

_3 файлов · 10 тестов · 19 expect · 2 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/tree-sitter/grammars.test.ts` | 2 | 4 | 0 | OK | — | Матрица расширений: путь wasm существует и парсинг без ошибок |
| `apps/web/src/server/core/tree-sitter/parse-source.test.ts` | 3 | 5 | 0 | OK | — | Границы лимита, UTF-8 байты и null за пределом |
| `apps/web/src/server/core/tree-sitter/query-cache.test.ts` | 5 | 10 | 2 | OK | — | Кэш, эвикция невалидного запроса и удаление хэндлов считаются |

## server/core/trpc

_1 файлов · 20 тестов · 31 expect · 11 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/trpc/init.test.ts` | 20 | 31 | 11 | OK | — | Маскирование в PROD, ремап Prisma-кодов, баны и scope-матрица проверяются значениями |

## server/core/usage

_3 файлов · 26 тестов · 55 expect · 4 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/core/usage/price.test.ts` | 11 | 15 | 0 | OK | — | Тарифы по датам, округление центов и неизвестная модель |
| `apps/web/src/server/core/usage/usage.mapper.test.ts` | 5 | 7 | 0 | OK | — | Разбивка cached/fresh токенов точными объектами и суммой |
| `apps/web/src/server/core/usage/usage.test.ts` | 10 | 33 | 4 | OK | — | Fake-DB с идемпотентностью, SQL-текст GREATEST и итоги роллапа |

## server/domain/ai

_1 файлов · 12 тестов · 26 expect · 19 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/domain/ai/ai-tools.test.ts` | 12 | 26 | 19 | OK | — | Состав профилей, схемы и результаты инструментов проверяются конкретикой |

## server/modules/agent

_4 файлов · 26 тестов · 58 expect · 14 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/agent/agent-storage.test.ts` | 7 | 20 | 7 | OK | — | Лимит размера, MIME-whitelist, вызов put и graceful-отказ с логом |
| `apps/web/src/server/modules/agent/agent.mapper.test.ts` | 3 | 5 | 0 | OK | — | Проекция ровно четырёх полей и пустые parts на битом JSON |
| `apps/web/src/server/modules/agent/agent.service.test.ts` | 12 | 21 | 2 | OK | — | Пагинация, пробный ряд и user-scope проверяются точными аргументами запросов |
| `apps/web/src/server/modules/agent/agent.tools.test.ts` | 4 | 12 | 5 | OK | — | Собирает страницы по курсорам и сверяет точный результат, включая промах без revoke |

## server/modules/analysis

_15 файлов · 192 тестов · 329 expect · 39 моков · WEAK 6, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/admin-review.schemas.test.ts` | 5 | 6 | 0 | OK | — | Дефолт limit, нормализация полей и отказ на инвертированный диапазон дат |
| `apps/web/src/server/modules/analysis/admin-review.service.test.ts` | 10 | 20 | 3 | WEAK | FIXED 2026-11-22 | :124 «не пробрасывает @omit» проверяет литерал фикстуры, а не select сервиса |
| `apps/web/src/server/modules/analysis/analysis-core.router.test.ts` | 3 | 3 | 0 | WEAK | FIXED 2026-11-22 | :21 уникальность Object.keys тавтологична, :26 дублирует :17 |
| `apps/web/src/server/modules/analysis/analysis-docs.router.test.ts` | 3 | 4 | 0 | WEAK | FIXED 2026-11-22 | :32 «общая input-схема» доказывается только toBeDefined |
| `apps/web/src/server/modules/analysis/analysis-latest.schemas.test.ts` | 11 | 13 | 0 | OK | — | Сверяет select со схемой и проверяет отказ на утёкшие поля |
| `apps/web/src/server/modules/analysis/analysis-pr-fixes.router.test.ts` | 3 | 3 | 0 | WEAK | FIXED 2026-11-22 | :28 уникальность Object.keys не может упасть, :33-38 дублирует :25 |
| `apps/web/src/server/modules/analysis/analysis-repo.router.test.ts` | 3 | 3 | 0 | WEAK | FIXED 2026-11-22 | :23 тавтология уникальности ключей, :31 поглощён точным сравнением :20 |
| `apps/web/src/server/modules/analysis/analysis.context.test.ts` | 10 | 18 | 5 | OK | — | null-ветки и проекция NodeContext проверены значениями и счётчиками |
| `apps/web/src/server/modules/analysis/analysis.mapper.test.ts` | 37 | 85 | 15 | WEAK | FIXED 2026-11-22 | :743 ожидание получено тем же toExplainBase: потеря поля в маппере невидима |
| `apps/web/src/server/modules/analysis/analysis.repository.test.ts` | 31 | 59 | 5 | OK | — | Форма запросов, курсоры, take+1 и коды ошибок на фейковой БД |
| `apps/web/src/server/modules/analysis/analysis.router.test.ts` | 5 | 7 | 0 | OK | — | Точный список 38 процедур и членов tRPC для типизированного клиента |
| `apps/web/src/server/modules/analysis/analysis.schemas.test.ts` | 32 | 36 | 0 | OK | — | Схемы проверены валидными фикстурами и точечными отказами полей |
| `apps/web/src/server/modules/analysis/analysis.utils.test.ts` | 20 | 38 | 11 | OK | — | Скоринг, дедуп, статусы и markdown сверены конкретными строками |
| `apps/web/src/server/modules/analysis/fixes.mapper.test.ts` | 14 | 26 | 0 | OK | — | Точные объекты и allowlist ключей ловят утечку полей |
| `apps/web/src/server/modules/analysis/analysis.mapper.node-context.test.ts` | 5 | 8 | 0 | OK | — | Схема проверяется на реальном выводе билдеров, поломка breadcrumb обязана упасть |

## server/modules/analysis/ai

_5 файлов · 56 тестов · 153 expect · 25 моков · WEAK 3, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/ai/llm-limiter.test.ts` | 13 | 25 | 14 | OK | — | Клэмп веса, 15 попыток, backoff и fail-open проверены таймерами и логами |
| `apps/web/src/server/modules/analysis/ai/prompts-refactored.test.ts` | 28 | 98 | 0 | WEAK | FIXED 2026-11-22 | :164 не проверяет findings, :306 не проверяет дефолтную подсказку фиксера |
| `apps/web/src/server/modules/analysis/ai/safety-context.test.ts` | 7 | 17 | 0 | WEAK | FIXED 2026-11-22 | :28 .not.toContain("\n") на пути без переводов строки — проверка вакуумна |
| `apps/web/src/server/modules/analysis/ai/tokenizer.test.ts` | 4 | 6 | 0 | WEAK | FIXED 2026-11-22 | :25 любое положительное число проходит: константа 1 вместо формулы остаётся зелёной |
| `apps/web/src/server/modules/analysis/ai/writer-orchestrator.test.ts` | 4 | 7 | 11 | OK | — | Разбирает payload и проверяет отсутствие edges/sections и неизменность входа |

## server/modules/analysis/engine/core

_19 файлов · 129 тестов · 263 expect · 0 моков · WEAK 2, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/engine/core/ai-result-normalize.test.ts` | 8 | 38 | 0 | OK | — | Нормализация, дефолты, клэмп и fallback проверены полными объектами |
| `apps/web/src/server/modules/analysis/engine/core/analysis-result.schemas.test.ts` | 10 | 11 | 0 | OK | — | Валидные и невалидные payload'ы различаются по конкретным полям |
| `apps/web/src/server/modules/analysis/engine/core/array-utils.test.ts` | 5 | 7 | 0 | OK | — | Дедуп, лимиты и невалидный лимит проверены точными массивами |
| `apps/web/src/server/modules/analysis/engine/core/call-graph.test.ts` | 8 | 9 | 0 | OK | — | Извлечение и резолв вызовов на реальном парсере конкретными рёбрами |
| `apps/web/src/server/modules/analysis/engine/core/common.test.ts` | 6 | 8 | 0 | OK | — | Плотность комментариев сверена с точными процентами |
| `apps/web/src/server/modules/analysis/engine/core/entrypoints.test.ts` | 2 | 4 | 0 | OK | — | Реальные точки входа отделены от конфигов, exact-match на api-файле |
| `apps/web/src/server/modules/analysis/engine/core/evidence-collector.test.ts` | 13 | 32 | 0 | OK | — | Missing-signals throw, config refs и счётчики проверены значениями |
| `apps/web/src/server/modules/analysis/engine/core/evidence-derived.test.ts` | 11 | 12 | 0 | OK | — | Конкретные confidence, score 48 и сортировки зафиксированы точно |
| `apps/web/src/server/modules/analysis/engine/core/evidence-support.test.ts` | 10 | 30 | 0 | WEAK | FIXED 2026-11-22 | :164 имя про приоритет importDetails, но importDetails не передаётся и не проверяется |
| `apps/web/src/server/modules/analysis/engine/core/evidence.test.ts` | 2 | 15 | 0 | OK | — | Полная сборка evidence сверена по модулям, циклам, маршрутам и hotspots |
| `apps/web/src/server/modules/analysis/engine/core/fact-collector.test.ts` | 13 | 19 | 0 | OK | — | Каждый манифест даёт точный факт с confidence и категорией |
| `apps/web/src/server/modules/analysis/engine/core/framework-catalog.test.ts` | 11 | 12 | 0 | OK | — | Границы токенов, дедуп источников и fallback проверены наборами |
| `apps/web/src/server/modules/analysis/engine/core/graph.test.ts` | 4 | 12 | 0 | OK | — | Резолв импортов и цикл a→b→c проверены точными результатами |
| `apps/web/src/server/modules/analysis/engine/core/math-utils.test.ts` | 6 | 10 | 0 | OK | — | Перцентили, клэмп индекса и несортированный вход сверены числами |
| `apps/web/src/server/modules/analysis/engine/core/metrics.schemas.test.ts` | 9 | 17 | 0 | WEAK | REFUTED — дубль соседнего теста, но падает вместе с ним при дрейфе схемы; дублирование ≠ слабость | :135-137 дословно повторяет :124-126 без нового поведения |
| `apps/web/src/server/modules/analysis/engine/core/project-map-repair.test.ts` | 3 | 5 | 0 | OK | — | Точный overview, стабильные объекты решений, реальный fallback primary-языка |
| `apps/web/src/server/modules/analysis/engine/core/project-policy.test.ts` | 4 | 10 | 0 | OK | — | Конкретные true/false, .env.example реально отсекается спецкейсом |
| `apps/web/src/server/modules/analysis/engine/core/structure.test.ts` | 3 | 8 | 0 | OK | — | Проверяет ребро графа с weight и оба края оценки модулярности |
| `apps/web/src/server/modules/analysis/engine/core/symbol-index.test.ts` | 1 | 4 | 0 | OK | — | Индексирует символы и отличает неэкспортированный от экспортированного |

## server/modules/analysis/engine/extractors

_9 файлов · 109 тестов · 244 expect · 17 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/engine/extractors/language-signals.test.ts` | 4 | 7 | 7 | OK | — | Моки адаптеров на границе, проверены порядок fallback и configRefs |
| `apps/web/src/server/modules/analysis/engine/extractors/openapi-inventory.test.ts` | 2 | 5 | 0 | OK | — | Точные пути, число операций и отсев не-спеки/огромного файла |
| `apps/web/src/server/modules/analysis/engine/extractors/query-signals.test.ts` | 13 | 35 | 0 | OK | — | Сигнатуры, экспорты, сложность по функциям, контейнеры — значениями |
| `apps/web/src/server/modules/analysis/engine/extractors/regex-signal-specs.test.ts` | 33 | 80 | 0 | OK | — | Спецификации и регексы проверены на реальных строках и группах |
| `apps/web/src/server/modules/analysis/engine/extractors/regex-signals.test.ts` | 26 | 47 | 0 | OK | — | Точные импорты, счётчики, роуты с line/method/path по языкам |
| `apps/web/src/server/modules/analysis/engine/extractors/security-signals.test.ts` | 2 | 3 | 0 | OK | — | eval в строке/комментарии не считается, реальный вызов даёт line 3 |
| `apps/web/src/server/modules/analysis/engine/extractors/tree-sitter-signals.test.ts` | 19 | 48 | 6 | OK | — | Реальный wasm-парсинг, имена/строки, атрибуция фреймворка, кэш парсеров |
| `apps/web/src/server/modules/analysis/engine/extractors/ts-static-hints.test.ts` | 2 | 3 | 0 | OK | — | explicit-any вне комментариев и many-params на границе |
| `apps/web/src/server/modules/analysis/engine/extractors/typescript-signals.test.ts` | 8 | 16 | 4 | OK | — | Проверены производные apiSurface и entrypointRefs, моки — входные парсеры |

## server/modules/analysis/engine/extractors/queries

_11 файлов · 31 тестов · 68 expect · 0 моков · WEAK 3, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/c-family.test.ts` | 4 | 9 | 0 | OK | — | Реальный парсинг: имена main/User, include и компиляция всех секций |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/captures.test.ts` | 2 | 4 | 0 | WEAK | FIXED 2026-11-22 | :41 toEqual([]) на только что созданном литерале не может покраснеть |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/csharp.test.ts` | 3 | 6 | 0 | OK | — | Точные имена, атрибут-роут /users, компиляция секций |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/go.test.ts` | 1 | 3 | 0 | OK | — | Точный список символов и импортов после снятия кавычек |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/java.test.ts` | 3 | 6 | 0 | OK | — | Точные имена, java.util.List и путь из @GetMapping |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/javascript.test.ts` | 1 | 2 | 0 | WEAK | FIXED 2026-11-22 | :42 имя обещает routes, но проверены только symbols: поломка JS-роутов невидима |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/php.test.ts` | 3 | 7 | 0 | OK | — | Символы, Foo\Bar, Route::get и normalizeRouteMethod |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/python.test.ts` | 1 | 3 | 0 | WEAK | FIXED 2026-11-22 | :47 имя обещает routes, но pythonQuerySpec.routes не проверяется вообще |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/remaining.test.ts` | 9 | 20 | 0 | OK | — | Восемь языков с точными списками имён и импортов плюс компиляция |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/rust.test.ts` | 3 | 6 | 0 | OK | — | Точные имена, std::fmt, путь из #[get] |
| `apps/web/src/server/modules/analysis/engine/extractors/queries/typescript.test.ts` | 1 | 2 | 0 | OK | — | Один, но точный список из шести имён символов |

## server/modules/analysis/engine/metrics

_6 файлов · 45 тестов · 76 expect · 23 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/engine/metrics/code-counter.test.ts` | 18 | 26 | 0 | OK | — | Много краевых TODO-кейсов и точные счётчики строк |
| `apps/web/src/server/modules/analysis/engine/metrics/code-metric-formulas.test.ts` | 9 | 19 | 0 | WEAK | FIXED 2026-11-22 | :27-30 только диапазон 0..100: удаление штрафов за циклы/nesting остаётся зелёным |
| `apps/web/src/server/modules/analysis/engine/metrics/code-metric-scan.test.ts` | 4 | 12 | 0 | OK | — | Точные суммы, покрытие парсеров, отсев config-путей, per-function сложность |
| `apps/web/src/server/modules/analysis/engine/metrics/common-metrics.test.ts` | 6 | 6 | 12 | OK | — | git на границе; роли, churn-скоры и пары co-change значениями |
| `apps/web/src/server/modules/analysis/engine/metrics/complexity.test.ts` | 6 | 10 | 0 | OK | — | Крайние 0/100 и монотонность по давности, дублированию, bus-factor |
| `apps/web/src/server/modules/analysis/engine/metrics/duplication-metrics.test.ts` | 2 | 3 | 11 | OK | — | jscpd замокан на границе, но 12 строк/40% считаются из его вывода |

## server/modules/analysis/engine/pipeline

_4 файлов · 7 тестов · 15 expect · 0 моков · WEAK 1, DECORATION 1, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/engine/pipeline/artifacts.test.ts` | 1 | 3 | 0 | DECORATION | REWRITTEN 2026-11-22 | точные facts и ownership-находка (score 100/CRITICAL) вместо length >= 0 |
| `apps/web/src/server/modules/analysis/engine/pipeline/documentation-input.test.ts` | 1 | 1 | 0 | OK | — | Один точный upstream-caller, тестовый файл корректно отфильтрован |
| `apps/web/src/server/modules/analysis/engine/pipeline/report-helpers.test.ts` | 4 | 8 | 0 | WEAK | FIXED 2026-11-22 | :62-68 проверена только ветка entrypoints: fallback на modules не исполняется |
| `apps/web/src/server/modules/analysis/engine/pipeline/risk-model.test.ts` | 1 | 3 | 0 | OK | — | Наличие finding'а signal=hotspot дискриминирует; overallRisk >= 0 — шум |

## server/modules/analysis/logic

_38 файлов · 394 тестов · 827 expect · 38 моков · WEAK 5, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/logic/analysis-context-memo.test.ts` | 3 | 9 | 2 | OK | — | Идентичность билдера и размер 32 с вытеснением FIFO проверены |
| `apps/web/src/server/modules/analysis/logic/analysis-scoring.test.ts` | 16 | 28 | 0 | OK | — | Конкретные баллы и точный маппинг vulnerabilities с lineHint |
| `apps/web/src/server/modules/analysis/logic/architect-digest.test.ts` | 5 | 13 | 0 | WEAK | FIXED 2026-11-22 | :260 findings переданы пустым массивом: cap 30 для findings не проверяется |
| `apps/web/src/server/modules/analysis/logic/brief.test.ts` | 6 | 15 | 0 | OK | — | Точные действия, обрезка childLabels до 8 и приоритет analysisRef |
| `apps/web/src/server/modules/analysis/logic/comment-poster.test.ts` | 4 | 10 | 0 | OK | — | Точные фрагменты markdown и классификация кода |
| `apps/web/src/server/modules/analysis/logic/diff-node-mapper.test.ts` | 2 | 2 | 0 | OK | — | Точные имя, тип и строка для двух объявлений |
| `apps/web/src/server/modules/analysis/logic/differential-analyzer.test.ts` | 19 | 50 | 16 | OK | — | Точные findings, строки, riskScore; лог-тест декоративен |
| `apps/web/src/server/modules/analysis/logic/doc-priority.test.ts` | 7 | 22 | 0 | OK | — | Точные веса, снапшот и обработка пустых строк |
| `apps/web/src/server/modules/analysis/logic/doc-section-matcher.test.ts` | 15 | 20 | 0 | WEAK | FIXED 2026-11-22 | :165 per-doc cap 4 маскируется общим 8: удаление капа оставляет toHaveLength(8) |
| `apps/web/src/server/modules/analysis/logic/document-file-preview.test.ts` | 12 | 25 | 4 | WEAK | FIXED 2026-11-22 | :77 имя обещает outputSchema, но вызов без неё остаётся зелёным |
| `apps/web/src/server/modules/analysis/logic/document-surgical-edit.test.ts` | 5 | 7 | 0 | OK | — | Точные строки при CRLF, сдвиге отступа и промахе |
| `apps/web/src/server/modules/analysis/logic/edge-builder.test.ts` | 9 | 11 | 0 | OK | — | Точные relation/source/target/weight и обрезка до 24 |
| `apps/web/src/server/modules/analysis/logic/fix-generator.test.ts` | 3 | 3 | 0 | OK | — | Точный результат search/replace, включая отступы и промах |
| `apps/web/src/server/modules/analysis/logic/git-diff-parser.test.ts` | 3 | 9 | 0 | OK | — | Точные content и lineAfter на двух хунках |
| `apps/web/src/server/modules/analysis/logic/graph-navigator.test.ts` | 13 | 46 | 4 | OK | — | Точные overview/edges/фильтры и null-кейсы |
| `apps/web/src/server/modules/analysis/logic/impact-file-mapper.test.ts` | 19 | 28 | 0 | OK | — | Точные nodeId/zone/targetView для ренеймов и вложенных групп |
| `apps/web/src/server/modules/analysis/logic/inspect.test.ts` | 4 | 21 | 0 | OK | — | Точные подсказки и пути; reviewPriority проверен как any(String) |
| `apps/web/src/server/modules/analysis/logic/mapper-skeleton.test.ts` | 5 | 19 | 0 | OK | — | Точные роли файлов и содержимое скелета из JSON |
| `apps/web/src/server/modules/analysis/logic/node-explainer.test.ts` | 4 | 16 | 0 | WEAK | FIXED 2026-11-22 | :109 «limits sourcePaths to 8» проверяется на одном пути: cap не исполняется |
| `apps/web/src/server/modules/analysis/logic/node-inspection.test.ts` | 9 | 21 | 0 | WEAK | FIXED 2026-11-22 | :56 cap 6 проверяется на двух кандидатах: удаление лимита остаётся зелёным |
| `apps/web/src/server/modules/analysis/logic/patch-healer.test.ts` | 27 | 38 | 0 | OK | — | Точные строки, порог Jaccard и партиционирование findings |
| `apps/web/src/server/modules/analysis/logic/payload-serialization.test.ts` | 15 | 40 | 0 | OK | — | Точные обрезки 8/12/16 и удаление edges |
| `apps/web/src/server/modules/analysis/logic/payload.test.ts` | 18 | 30 | 6 | OK | — | Точные null, дедуп и статусы |
| `apps/web/src/server/modules/analysis/logic/pr-body.test.ts` | 8 | 10 | 0 | OK | — | Точные строки слияния, идемпотентность, обратный маркер |
| `apps/web/src/server/modules/analysis/logic/project-result-overview.test.ts` | 7 | 11 | 0 | OK | — | Точный JSON, лимит 4096 и fallback на nested scores |
| `apps/web/src/server/modules/analysis/logic/prompt-builder.test.ts` | 25 | 37 | 0 | OK | — | Точные секции, порядок, экранирование и сброс |
| `apps/web/src/server/modules/analysis/logic/prompt-rules.test.ts` | 20 | 49 | 0 | OK | — | Точные тексты правил и подстановки |
| `apps/web/src/server/modules/analysis/logic/quick-file-audit.test.ts` | 9 | 22 | 4 | OK | — | Fallback'и по типам файлов и отсутствие вызова модели |
| `apps/web/src/server/modules/analysis/logic/repo-file-action-preview.test.ts` | 9 | 32 | 2 | OK | — | Точные title/summary; формат-мок только для композиции |
| `apps/web/src/server/modules/analysis/logic/repo-file-action-state.test.ts` | 6 | 12 | 0 | OK | — | Точные consistency/notes на всех ветках |
| `apps/web/src/server/modules/analysis/logic/repo-file-scanner.test.ts` | 2 | 7 | 0 | OK | — | Реальный tmpdir: бинарник отброшен, cleanup удаляет |
| `apps/web/src/server/modules/analysis/logic/section-graph-linker.test.ts` | 8 | 10 | 0 | OK | — | Точные границы секций и graphNodeIds |
| `apps/web/src/server/modules/analysis/logic/semantics.test.ts` | 23 | 34 | 0 | OK | — | Точные штрафы, баррели, группы; rank только сравнение |
| `apps/web/src/server/modules/analysis/logic/signals.test.ts` | 3 | 13 | 0 | OK | — | Каждый сигнал сверяется точными значениями, отсев чужих путей и кап 4 проверены |
| `apps/web/src/server/modules/analysis/logic/structure-context.test.ts` | 9 | 29 | 0 | OK | — | Цепочки, скоупы и агрегаты сверяются полными массивами, границы root покрыты |
| `apps/web/src/server/modules/analysis/logic/structure-shared.test.ts` | 8 | 19 | 0 | OK | — | Чистые функции, точные строки и объекты, включая null для чужих веток |
| `apps/web/src/server/modules/analysis/logic/surgical-edit.test.ts` | 21 | 43 | 0 | OK | — | exact/indent/fuzzy/none различаются по kind и содержимому, Jaccard посчитан явно |
| `apps/web/src/server/modules/analysis/logic/workspace-payload.test.ts` | 13 | 16 | 0 | OK | — | Сентинелы доказывают перенос каждого поля, пустые кейсы дают конкретные значения |

## server/modules/analysis/services

_11 файлов · 87 тестов · 185 expect · 129 моков · WEAK 2, DECORATION 1, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/services/analysis-lifecycle.save-results.test.ts` | 2 | 6 | 26 | OK | — | Порядок realtime-батча и текст уведомления проверены, мок только на границе |
| `apps/web/src/server/modules/analysis/services/analysis-lifecycle.service.test.ts` | 14 | 26 | 22 | OK | — | Возврат квоты, отсутствие трека при отказе и keyset-пагинация проверены поведением |
| `apps/web/src/server/modules/analysis/services/docs.service.test.ts` | 16 | 34 | 6 | OK | — | Селекты, привязка к анализу и отсутствие утечки hashed/analysisId ловятся |
| `apps/web/src/server/modules/analysis/services/document-materialization.test.ts` | 3 | 7 | 0 | OK | — | Канонические пути и нормализация литералами, ошибка без sourcePath проверена |
| `apps/web/src/server/modules/analysis/services/fixes.service.test.ts` | 6 | 12 | 12 | OK | — | Результат создания, обнуление FK и пагинация проверены значениями |
| `apps/web/src/server/modules/analysis/services/markdown-to-html.test.ts` | 6 | 13 | 0 | OK | — | Реальный рендер: XSS, алерты, стили и фолбэк языков проверены по HTML |
| `apps/web/src/server/modules/analysis/services/pr-comments.service.test.ts` | 15 | 41 | 19 | OK | — | HTML-страница, ключи кэша с воркспейсом и cursor-пагинация дают значения |
| `apps/web/src/server/modules/analysis/services/pr-impact.service.test.ts` | 12 | 24 | 21 | WEAK | FIXED 2026-11-22 | :109 имя, не ассерт — переименован в «from the analysis payload»; второй источник (repo snapshot) теперь запинен |
| `apps/web/src/server/modules/analysis/services/staging.service.test.ts` | 3 | 5 | 6 | WEAK | FIXED 2026-11-22 | :43 removeFile не проверяется: «файл снят» может не происходить, тест зелёный |
| `apps/web/src/server/modules/analysis/services/workspace-search.service.test.ts` | 5 | 8 | 2 | OK | — | SQL-параметры и отказ роутера по BAD_REQUEST проверены с positive control |
| `apps/web/src/server/modules/analysis/services/workspace.service.test.ts` | 5 | 9 | 15 | DECORATION | REWRITTEN 2026-11-22 | снят мок buildWorkspacePayload: payload проверяется на реальном билдере |

## server/modules/analysis/tasks

_4 файлов · 24 тестов · 46 expect · 24 моков · WEAK 1, DECORATION 3, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analysis/tasks/analyze-pr.task.test.ts` | 5 | 9 | 0 | DECORATION | REWRITTEN 2026-11-22 | source-grep заменён harness-тестом: мок @trigger.dev/sdk + trackServerEvent, проверены имя события, duration_ms и отсутствие PII |
| `apps/web/src/server/modules/analysis/tasks/analyze-repo.task.test.ts` | 4 | 9 | 0 | DECORATION | REWRITTEN 2026-11-22 | source-grep заменён harness-тестом: мок @trigger.dev/sdk + trackServerEvent, проверены имя события, duration_ms и отсутствие PII |
| `apps/web/src/server/modules/analysis/tasks/generate-fix.task.test.ts` | 4 | 9 | 0 | DECORATION | REWRITTEN 2026-11-22 | source-grep заменён harness-тестом: мок @trigger.dev/sdk + trackServerEvent, проверены имя события, duration_ms и отсутствие PII |
| `apps/web/src/server/modules/analysis/tasks/init.test.ts` | 11 | 19 | 24 | WEAK | FIXED 2026-11-22 | :141 «distinguishes failures» проверяет лишь литерал source: "platform" |

## server/modules/analytics

_3 файлов · 32 тестов · 41 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/analytics/analytics.mapper.test.ts` | 8 | 10 | 0 | OK | — | UTC-метки, null→0 и точные DTO на конкретных датах |
| `apps/web/src/server/modules/analytics/analytics.schemas.test.ts` | 15 | 18 | 0 | WEAK | FIXED 2026-11-22 | :88 имя про z.coerce.date, но Trends.date — z.string; проверена только длина |
| `apps/web/src/server/modules/analytics/analytics.service.test.ts` | 9 | 13 | 0 | OK | — | Параметры $queryRaw (workspaceId первым) и окно проверены с записывающей БД |

## server/modules/api-keys

_2 файлов · 29 тестов · 63 expect · 14 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/api-keys/api-key.schemas.test.ts` | 2 | 2 | 0 | OK | — | Дефолт и верхняя граница заданы точными значениями |
| `apps/web/src/server/modules/api-keys/api-key.service.test.ts` | 27 | 61 | 14 | WEAK | FIXED 2026-11-22 | :361 «no scope chosen» передаёт scopes:["FULL"] — дефолт не покрыт |

## server/modules/audit-logs

_5 файлов · 39 тестов · 50 expect · 4 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/audit-logs/admin-audit.schemas.test.ts` | 5 | 8 | 0 | OK | — | Дефолт лимита, отброс page и where-фильтры дают конкретику |
| `apps/web/src/server/modules/audit-logs/admin-audit.service.test.ts` | 4 | 7 | 1 | OK | — | Полный where с датами и probe-row курсор сверяются точными объектами |
| `apps/web/src/server/modules/audit-logs/audit-logs.schemas.test.ts` | 4 | 4 | 0 | OK | — | Равенство ключей DTO и схемы плюс round-trip ловят дрейф контракта |
| `apps/web/src/server/modules/audit-logs/audit.mapper.test.ts` | 21 | 22 | 2 | OK | — | Таблица операций, targetName и UA-ветки покрыты конкретными ожиданиями |
| `apps/web/src/server/modules/audit-logs/audit.service.test.ts` | 5 | 9 | 1 | WEAK | FIXED 2026-11-22 | :29 where.userId не проверяется ни в одном тесте: чтение чужих логов пройдёт |

## server/modules/banned-emails

_2 файлов · 16 тестов · 26 expect · 8 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/banned-emails/banned-email.schemas.test.ts` | 5 | 8 | 0 | OK | — | Enum, email и фильтр причины проверены положительными и отрицательными кейсами |
| `apps/web/src/server/modules/banned-emails/banned-email.service.test.ts` | 11 | 18 | 8 | WEAK | FIXED 2026-11-22 | :118 emailHash ожидается expect.any(String): неверный хеш не отловится |

## server/modules/billing

_17 файлов · 204 тестов · 488 expect · 213 моков · WEAK 3, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/billing/billing.admin.test.ts` | 14 | 30 | 17 | WEAK | FIXED 2026-11-22 | :344 грепы по исходнику; новая процедура на publicProcedure пройдёт |
| `apps/web/src/server/modules/billing/billing.catalog.test.ts` | 6 | 9 | 0 | OK | — | Чистые функции: точные коды ошибок и положительный контроль на каждый отказ |
| `apps/web/src/server/modules/billing/billing.checkout.test.ts` | 10 | 34 | 6 | OK | — | Результат, строка сессии, replay и конфликт хеша проверены значениями |
| `apps/web/src/server/modules/billing/billing.events.test.ts` | 19 | 63 | 34 | WEAK | FIXED 2026-11-22 | :283 `"billingLedgerEntry" in dbMock` проверяет форму мока, а не отсутствие записи в леджер |
| `apps/web/src/server/modules/billing/billing.events.faults.test.ts` | 2 | 4 | 13 | OK | — | Три класса ошибок Stripe доходят до вызывающего без dead-letter |
| `apps/web/src/server/modules/billing/billing.fixtures.test.ts` | 7 | 14 | 8 | OK | — | Подписи, хеш, дедупликация и 500 при отказе очереди на записанных payload |
| `apps/web/src/server/modules/billing/billing.invoices.test.ts` | 8 | 16 | 12 | OK | — | Границы grace, единственная активация и ключи леджера сверены датами |
| `apps/web/src/server/modules/billing/billing.ledger.test.ts` | 4 | 7 | 1 | OK | — | Естественный ключ, дедупликация replay и раздельные статусы проверены значениями |
| `apps/web/src/server/modules/billing/billing.operations.test.ts` | 12 | 26 | 26 | WEAK | FIXED 2026-11-22 | :222 хеш сравнивается с идентичным литералом: замена сортировки ключей на JSON.stringify пройдёт |
| `apps/web/src/server/modules/billing/billing.plan-changes.test.ts` | 11 | 22 | 12 | OK | — | Proration, существующий item, отказы и replay подтверждены аргументами Stripe |
| `apps/web/src/server/modules/billing/billing.portal.test.ts` | 12 | 24 | 13 | OK | — | Конфигурации, allowlist и ownerProcedure проверены; два теста — греп исходника |
| `apps/web/src/server/modules/billing/billing.reconciliation.test.ts` | 25 | 76 | 33 | OK | — | Дрейф, takeover, пропавшая подписка и коррекция леджера дают точные суммы |
| `apps/web/src/server/modules/billing/billing.risk.test.ts` | 13 | 24 | 11 | OK | — | Суммы refund/dispute проверены BigInt-значениями, включая свёртку спора |
| `apps/web/src/server/modules/billing/billing.state.test.ts` | 7 | 10 | 0 | OK | — | Таблица переходов и причины REVIEW проверены точными состояниями |
| `apps/web/src/server/modules/billing/billing.subscriptions.test.ts` | 31 | 72 | 10 | OK | — | Слот isCurrent, activatedAt, лимиты PRO/HOBBY и issues проверены payload'ами |
| `apps/web/src/server/modules/billing/billing.tax.test.ts` | 9 | 16 | 9 | OK | — | Preflight, дедупликация issue и нулевой налог проверены ключами |
| `apps/web/src/server/modules/billing/billing.webhook.test.ts` | 14 | 41 | 8 | OK | — | Подпись, livemode, дедупликация и hash-mismatch проверены статусом ответа |

## server/modules/notifications

_3 файлов · 39 тестов · 73 expect · 5 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/notifications/notification.mapper.test.ts` | 7 | 13 | 0 | OK | — | Allowlist полей сверен с NotificationSchema, внутренние колонки не утекают |
| `apps/web/src/server/modules/notifications/notification.schemas.test.ts` | 4 | 7 | 0 | OK | — | Парность repo-фильтров и инвертированный диапазон дают точный success |
| `apps/web/src/server/modules/notifications/notifications.service.test.ts` | 28 | 53 | 5 | OK | — | Keyset, guard'ы isRead/userId и counts проверены точными where и meta |

## server/modules/repos

_4 файлов · 81 тестов · 140 expect · 23 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/repos/github-app.service.test.ts` | 5 | 8 | 16 | WEAK | FIXED 2026-11-22 | :129 «hands it to the sync» считает только getValidToken: чужой/пустой токен в sync пройдёт |
| `apps/web/src/server/modules/repos/github-setup-redirect.test.ts` | 5 | 6 | 0 | OK | — | Четыре ветки редиректа сверены точными строками |
| `apps/web/src/server/modules/repos/repo.mapper.test.ts` | 14 | 40 | 2 | OK | — | Оценки, null-ветки, allowlist ключей и slim-схема сверены точно |
| `apps/web/src/server/modules/repos/repo.service.test.ts` | 57 | 86 | 5 | OK | — | Builder, keyset-обход и сквозная пагинация проверены значениями |

## server/modules/users

_9 файлов · 87 тестов · 151 expect · 45 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/users/admin-user.schemas.test.ts` | 12 | 20 | 0 | OK | — | Условный code, trim, uuid и дефолты проверены точными путями ошибок |
| `apps/web/src/server/modules/users/admin-user.service.test.ts` | 24 | 35 | 8 | WEAK | FIXED 2026-11-22 | :291 setRole проверяет только toHaveBeenCalledTimes(1): запись неверной роли пройдёт |
| `apps/web/src/server/modules/users/appearance.service.test.ts` | 5 | 7 | 2 | OK | — | Нормализация повреждённых полей и merge патча проверены значениями |
| `apps/web/src/server/modules/users/onboarding.logic.test.ts` | 4 | 4 | 0 | OK | — | Четыре комбинации intent/installation дают точный шаг |
| `apps/web/src/server/modules/users/onboarding.service.test.ts` | 6 | 10 | 7 | OK | — | Идемпотентность, событие skipped и запись полей проверены аргументами update |
| `apps/web/src/server/modules/users/owned-subscription.test.ts` | 5 | 9 | 7 | OK | — | Отказ владельцу подписки с allow-контролем и предикат where с role/source |
| `apps/web/src/server/modules/users/user.mapper.test.ts` | 10 | 16 | 0 | OK | — | Отсутствие token/emailHash/key проверено allowlist'ом и поиском значений |
| `apps/web/src/server/modules/users/user.schemas.test.ts` | 2 | 2 | 0 | OK | — | Дефолт limit и приём cursor сверены строго |
| `apps/web/src/server/modules/users/user.service.test.ts` | 19 | 48 | 21 | OK | — | Конкурентные чтения, экспоненциальный backoff и scoping сессий проверены |

## server/modules/webhooks

_2 файлов · 9 тестов · 19 expect · 17 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/webhooks/issue-comment-webhook-handler.test.ts` | 6 | 15 | 15 | OK | — | Ревалидация по уникальным analysisId и mention-payload проверены списками |
| `apps/web/src/server/modules/webhooks/review-comment-webhook-handler.test.ts` | 3 | 4 | 2 | OK | — | Reply строится полным объектом, отсутствие mention ничего не читает |

## server/modules/workspaces

_3 файлов · 19 тестов · 38 expect · 49 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/modules/workspaces/workspace.router.test.ts` | 2 | 4 | 0 | OK | — | греп по исходникам: отсутствие мутации и целевой href проверены отрицанием |
| `apps/web/src/server/modules/workspaces/workspace.schemas.test.ts` | 3 | 7 | 0 | OK | — | дефолт limit, uuid-курсор, обязательные счётчики с конкретными значениями |
| `apps/web/src/server/modules/workspaces/workspace.service.test.ts` | 14 | 27 | 49 | WEAK | FIXED 2026-11-22 | :190 «bills the extra seat» повторяет ассерты обычного add; :419 switchWorkspace покрыт только отказом |

## server/utils

_17 файлов · 176 тестов · 340 expect · 18 моков · WEAK 1, DECORATION 1, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/server/utils/admin-access.test.ts` | 15 | 25 | 0 | OK | — | коды и тексты ошибок, границы бана, TOTP — всё дискриминирующе |
| `apps/web/src/server/utils/call.usage.test.ts` | 2 | 2 | 0 | OK | — | две точные суммы, ловят сломанный кап |
| `apps/web/src/server/utils/email-guard.test.ts` | 8 | 26 | 0 | OK | — | нормализация и маска конкретными строками |
| `apps/web/src/server/utils/handle-error.test.ts` | 18 | 36 | 4 | OK | — | коды и сообщения P2002/P2010/P2034 и octokit-статусы проверены точно |
| `apps/web/src/server/utils/hash.test.ts` | 15 | 33 | 1 | OK | — | тамперинг, длины и совместимость с field-encryption проверены значениями |
| `apps/web/src/server/utils/language-metadata.test.ts` | 3 | 7 | 1 | OK | — | цвет по имени/расширению и fallback #cccccc конкретны |
| `apps/web/src/server/utils/optimizers.test.ts` | 14 | 24 | 0 | WEAK | FIXED 2026-11-22 | :77 unwrapAiText(null) вызван дважды: ветка undefined не проверяется |
| `apps/web/src/server/utils/pagination.test.ts` | 21 | 32 | 0 | OK | — | границы даты, keyset-проба и tiebreaker с точными ожиданиями |
| `apps/web/src/server/utils/path-operations.test.ts` | 10 | 21 | 0 | OK | — | dotfiles, нормализация, лимиты — конкретные массивы |
| `apps/web/src/server/utils/request-context.test.ts` | 17 | 30 | 0 | OK | — | анонимизация IP, приоритет geo/заголовков, изоляция AsyncLocalStorage |
| `apps/web/src/server/utils/request-memo.test.ts` | 7 | 11 | 7 | OK | — | кэш и отказ мемоизируются, счётчики вызовов различают ключи |
| `apps/web/src/server/utils/safe-json.test.ts` | 4 | 5 | 0 | OK | — | BigInt, цикл и null дают точные объекты |
| `apps/web/src/server/utils/sanitize-payload.test.ts` | 22 | 52 | 1 | OK | — | редактирование на смещениях, порядок redact→slice, границы 1024/8192 |
| `apps/web/src/server/utils/search.test.ts` | 5 | 8 | 0 | OK | — | токенизация и NFC/NFD-матчинг дают конкретные результаты |
| `apps/web/src/server/utils/string-utils.test.ts` | 2 | 5 | 0 | DECORATION | DELETED 2026-11-22 | все кейсы дублируются email-guard.test.ts и path-operations.test.ts |
| `apps/web/src/server/utils/ua-parser.test.ts` | 2 | 4 | 0 | OK | — | System для null и Chrome/macOS для реального UA |
| `apps/web/src/server/utils/with-api-handler.test.ts` | 11 | 19 | 4 | OK | — | статусы, JSON-конверт, requestId и re-throw Next-редиректа проверены |

## shared/config

_5 файлов · 26 тестов · 47 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/shared/config/motion-consumers.test.ts` | 1 | 1 | 0 | OK | — | скан src на легаси-кривые, нарушение даёт список файлов |
| `apps/web/src/shared/config/motion.test.ts` | 11 | 27 | 0 | WEAK | FIXED 2026-11-22 | :54 при переименовании @utility transition-standard slice(-1) даёт "" и проверка box-shadow проходит вхолостую |
| `apps/web/src/shared/config/sentry-replay.test.ts` | 2 | 3 | 0 | OK | — | три флага маскирования зафиксированы значениями |
| `apps/web/src/shared/config/short-links.test.ts` | 2 | 2 | 0 | OK | — | каждый help-путь имеет redirect, дубли source исключены |
| `apps/web/src/shared/config/shortcuts.test.ts` | 10 | 14 | 0 | OK | — | формат, парсинг последовательностей и уникальность биндингов конкретны |

## shared/i18n

_2 файлов · 19 тестов · 21 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/shared/i18n/resolve-request-locale.test.ts` | 12 | 13 | 0 | OK | — | q-значения, регистр и wildcard проверены |
| `apps/web/src/shared/i18n/use-error-message.test.ts` | 7 | 8 | 0 | OK | — | полнота ключей через сравнение с MessageCode, два формата конверта |

## shared/lib

_31 файлов · 238 тестов · 382 expect · 12 моков · WEAK 4, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/shared/lib/appearance-preferences.test.ts` | 22 | 40 | 0 | OK | — | DOM-атрибуты, storage и bootstrap проверены значениями |
| `apps/web/src/shared/lib/appearance-preferences.themes.test.ts` | 2 | 2 | 0 | OK | — | сверка с реальным type из shiki и полным списком bundled-тем |
| `apps/web/src/shared/lib/avatar-utils.test.ts` | 10 | 16 | 0 | OK | — | размеры px и подмена хоста, включая utfs.io.evil.com |
| `apps/web/src/shared/lib/client-shiki.test.ts` | 9 | 13 | 0 | OK | — | null для неизвестного языка, алиасы, темы — наблюдаемый HTML |
| `apps/web/src/shared/lib/cn.test.ts` | 1 | 4 | 0 | OK | — | конфликт tailwind: p-4 остаётся, p-2 и bg-muted уходят |
| `apps/web/src/shared/lib/comment-to-finding.test.ts` | 3 | 3 | 0 | OK | — | маппинг полей и нормализация типа точным объектом |
| `apps/web/src/shared/lib/cookies.test.ts` | 11 | 14 | 0 | OK | — | позиция в cookie-строке, regex-символы, Secure по протоколу, SSR |
| `apps/web/src/shared/lib/date-utils.test.ts` | 8 | 13 | 0 | WEAK | FIXED 2026-11-22 | :92 toContain("2") выполняется за счёт года 2026: потеря дня в formatShortDate не ловится |
| `apps/web/src/shared/lib/default-name.test.ts` | 9 | 13 | 0 | OK | — | Точные значения, граница 50 и согласованность сентинела |
| `apps/web/src/shared/lib/docs-integrity.test.ts` | 4 | 8 | 0 | OK | — | Реальные mdx/meta.json, конкретные слаги и ссылки |
| `apps/web/src/shared/lib/docs-metadata.test.ts` | 4 | 6 | 0 | OK | — | Литеральные URL и сверка canonical/OG |
| `apps/web/src/shared/lib/file-saver.test.ts` | 1 | 1 | 0 | WEAK | REFUTED — тест валиден для SSR-ветки; отсутствие браузерного теста — пробел покрытия, не слабость | :7 только SSR-ветка: удаление anchor.click/download из браузерной ветки не ловится |
| `apps/web/src/shared/lib/get-initials.test.ts` | 12 | 16 | 0 | OK | — | Конкретные строки для локалей, RTL, CJK, эмодзи и фолбэков |
| `apps/web/src/shared/lib/github-url.test.ts` | 4 | 4 | 0 | OK | — | Точные массивы true/false для валидных, мусорных и ssh-входов |
| `apps/web/src/shared/lib/image-compression.test.ts` | 11 | 15 | 3 | OK | — | Размеры, качества, число вызовов и итоговый blob.size проверены |
| `apps/web/src/shared/lib/mermaid-preprocess.test.ts` | 6 | 10 | 0 | OK | — | Точные click-строки, passthrough и ветка non-flowchart |
| `apps/web/src/shared/lib/metadata.test.ts` | 7 | 20 | 2 | OK | — | next-intl замокан на границе, ожидания — полные объекты метаданных |
| `apps/web/src/shared/lib/navigation-utils.test.ts` | 13 | 17 | 0 | OK | — | Точные булевы на границах сегментов, алиасов и локалей |
| `apps/web/src/shared/lib/number-utils.test.ts` | 1 | 7 | 0 | OK | — | NaN, дробное и оба переполнения дают конкретные значения клампа |
| `apps/web/src/shared/lib/onboarding-intent.test.ts` | 12 | 16 | 0 | OK | — | Точные enum, пути и href, включая отсутствующий intent |
| `apps/web/src/shared/lib/pagination.test.ts` | 10 | 10 | 0 | OK | — | Полные массивы элементов для всех веток ellipsis и краёв |
| `apps/web/src/shared/lib/posthog-client.test.ts` | 9 | 10 | 5 | OK | — | capture вызывается с точными props; circular props не роняют обработчик |
| `apps/web/src/shared/lib/proxy-routing.test.ts` | 25 | 48 | 0 | OK | — | Полные объекты redirect/rewrite/envelope с точными значениями |
| `apps/web/src/shared/lib/public-routes.test.ts` | 3 | 6 | 0 | OK | — | Уникальность, форма путей, legal-страницы и диапазон priority |
| `apps/web/src/shared/lib/safe-redirect.test.ts` | 5 | 9 | 0 | OK | — | Набор опасных входов и точный фолбэк /dashboard |
| `apps/web/src/shared/lib/scroll.test.ts` | 6 | 9 | 0 | OK | — | Точные позиции и isFinished на середине, границе и переполнении |
| `apps/web/src/shared/lib/shiki.test.ts` | 6 | 10 | 2 | WEAK | FIXED 2026-11-22 | :29 py/golang проверяются по toContain("shiki"): text-фолбэк даёт ту же подстроку |
| `apps/web/src/shared/lib/sitemap.utils.test.ts` | 7 | 7 | 0 | OK | — | Семь точных URL: локали, слэши, пустой путь, base с trailing slash |
| `apps/web/src/shared/lib/size-format.test.ts` | 3 | 10 | 0 | WEAK | FIXED 2026-11-22 | :16 /MB\|KB/ принимает обе единицы: неверная единица для 1.5e6 остаётся зелёной |
| `apps/web/src/shared/lib/theme-transition.test.ts` | 6 | 14 | 0 | OK | — | Точные clip-path строки и геометрия полигонов |
| `apps/web/src/shared/lib/url-state.test.ts` | 8 | 11 | 0 | OK | — | Дефолты, пустые строки, paging-ключи, false и 0 — точные булевы |

## shared/lib/hooks

_4 файлов · 53 тестов · 100 expect · 11 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/shared/lib/hooks/use-auto-scroll.test.ts` | 1 | 5 | 0 | OK | — | Граница 15px проверена с обеих сторон |
| `apps/web/src/shared/lib/hooks/use-resizable.test.ts` | 41 | 75 | 11 | OK | — | Реальное поведение через хук/DOM: ширина, клампы, storage, body-стили, viewport |
| `apps/web/src/shared/lib/hooks/use-spin-delay.test.ts` | 6 | 12 | 0 | OK | — | Fake timers и точные переходы false→true→false |
| `apps/web/src/shared/lib/hooks/use-typewriter.test.ts` | 5 | 8 | 0 | OK | — | Точные длины для тегов, сущностей, цепочек и висячих конструкций |

## shared/ui

_1 файлов · 2 тестов · 2 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/shared/ui/motion-policy.test.ts` | 2 | 2 | 0 | OK | MOVED TO GATE 2026-11-22 | правила перенесены в apps/web/scripts/check-styles.ts (check:styles), тест удалён |

## shared/ui/core

_6 файлов · 17 тестов · 22 expect · 0 моков · WEAK 4, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/shared/ui/core/animated-circular-progress-bar.motion.test.ts` | 3 | 4 | 0 | OK | — | Все три длительности заданы через --transition-length, пин 400ms ловит изменение |
| `apps/web/src/shared/ui/core/button.motion.test.ts` | 3 | 3 | 0 | WEAK | FIXED 2026-11-22 | :19 regex матчит duration-300..900, но не duration-1000: секундная анимация проходит |
| `apps/web/src/shared/ui/core/input-otp.motion.test.ts` | 2 | 2 | 0 | WEAK | FIXED 2026-11-22 | :14 подстрока допускает transition-[border-color,box-shadow,width] |
| `apps/web/src/shared/ui/core/sheet.motion.test.ts` | 4 | 6 | 0 | WEAK | FIXED 2026-11-22 | :16 duration-200 есть и у оверлея (sheet.tsx:63): смена длительности контента не ловится |
| `apps/web/src/shared/ui/core/sidebar.motion.test.ts` | 2 | 4 | 0 | WEAK | FIXED 2026-11-22 | :14 подстрока допускает transition-[width,translate,left], т.е. возврат анимации left |
| `apps/web/src/shared/ui/core/tooltip.motion.test.ts` | 3 | 3 | 0 | OK | — | Три точных пина (transform-origin, отсутствие zoom-in-0, delay 300) |

## shared/ui/kit

_1 файлов · 3 тестов · 3 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/shared/ui/kit/copy-button.motion.test.ts` | 3 | 3 | 0 | WEAK | FIXED 2026-11-22 | :18 regex не матчит duration-1000: бюджет 300ms не защищён от секундных анимаций |

## shared/ui/visuals

_2 файлов · 8 тестов · 11 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/shared/ui/visuals/marquee.motion.test.ts` | 1 | 2 | 0 | OK | — | узкая проверка animation-direction:reverse ловит откат фикса |
| `apps/web/src/shared/ui/visuals/text-animate.variants.test.ts` | 7 | 9 | 0 | WEAK | FIXED 2026-11-22 | :16 ожидание собрано из ENTER_DURATION того же модуля: неверная константа останется зелёной |

## tests/e2e

_1 файлов · 1 тестов · 0 expect · 0 моков · WEAK 0, DECORATION 1, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/tests/e2e/home.spec.ts` | 1 | 0 | 0 | DECORATION | UNVERIFIED 2026-11-22 | переписан на status 200 + реальный h1, но не запускался: нужен dev server и браузер Playwright |

## tests/integration

_34 файлов · 206 тестов · 599 expect · 19 моков · WEAK 8, DECORATION 1, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/tests/integration/account-row-lock.test.ts` | 4 | 6 | 0 | OK | — | реальный Postgres, NOWAIT делает блокировку наблюдаемой, есть незалоченный контроль |
| `apps/web/src/tests/integration/admin-audit.test.ts` | 8 | 19 | 1 | OK | — | сид сырым prisma, чтение через policy-клиент, пагинация сверена по id |
| `apps/web/src/tests/integration/admin-review.test.ts` | 7 | 20 | 0 | OK | — | админ против владельца как positive control, фильтры и курсор по значениям |
| `apps/web/src/tests/integration/admin-user-service.test.ts` | 19 | 40 | 2 | WEAK | FIXED 2026-11-22 | :170 «ban the last admin» отрицается политикой для bob, а не last-admin guard |
| `apps/web/src/tests/integration/analysis-pr-impact.test.ts` | 11 | 24 | 0 | OK | — | позитивы владельца, изоляция репозитория и курсор проверены значениями |
| `apps/web/src/tests/integration/analytics-trends.test.ts` | 4 | 9 | 0 | OK | — | сверка зон, DISTINCT ON и workspace-скоупа конкретными числами |
| `apps/web/src/tests/integration/api-key-pagination.test.ts` | 3 | 11 | 0 | OK | — | точные наборы живых и архивных ключей плюс курсор и чужой workspace |
| `apps/web/src/tests/integration/audit-pagination.test.ts` | 1 | 2 | 0 | OK | — | 25 одинаковых createdAt обходятся без дублей и потерь |
| `apps/web/src/tests/integration/banned-email.test.ts` | 17 | 32 | 1 | WEAK | FIXED 2026-11-22 | :50 remove на случайном id даёт P2025→BAD_REQUEST: политика не доказана |
| `apps/web/src/tests/integration/billing-checkout-race.test.ts` | 2 | 10 | 4 | OK | — | Настоящая гонка: один Stripe-вызов, одна строка, второй запрос отвергнут |
| `apps/web/src/tests/integration/billing-grace.test.ts` | 1 | 4 | 0 | OK | — | ACTIVE→GRACE→просрочка проверены accessState и hasAccess |
| `apps/web/src/tests/integration/billing-idempotency.test.ts` | 4 | 13 | 4 | OK | — | Ключ идемпотентности, replay без Stripe, конкурентный seat-change |
| `apps/web/src/tests/integration/billing-ledger.test.ts` | 7 | 23 | 0 | OK | — | Натуральный ключ, коррекция и запрет UPDATE/DELETE при существующей строке |
| `apps/web/src/tests/integration/billing-purge.test.ts` | 3 | 7 | 0 | OK | — | Пурж старого payload, повторный прогон и окно хранения проверены |
| `apps/web/src/tests/integration/billing-schema.test.ts` | 9 | 36 | 0 | OK | — | Схема в Postgres, рядом с запретами есть позитивы владельца и админа |
| `apps/web/src/tests/integration/billing-sweep.test.ts` | 2 | 19 | 2 | OK | — | Точные idempotencyKey и статусы, гонка updated_at проверена |
| `apps/web/src/tests/integration/billing-webhooks.test.ts` | 3 | 10 | 4 | OK | — | Реальная подпись, одна строка на две доставки, порядок событий |
| `apps/web/src/tests/integration/business-constraints.test.ts` | 4 | 10 | 0 | WEAK | FIXED 2026-11-22 | :167 сессию не читает даже владелец: всегда-запрещающая политика пройдёт |
| `apps/web/src/tests/integration/capped-count.test.ts` | 3 | 6 | 0 | OK | — | Сверка с точным count и насыщение на пределе проверены |
| `apps/web/src/tests/integration/concurrency.test.ts` | 4 | 6 | 0 | DECORATION | REWRITTEN 2026-11-22 | удалены atomic/rollback Postgres-тесты; откат держат billing.faults.test.ts:95 и workspace.service.test.ts:293 (precondition внутри $transaction) |
| `apps/web/src/tests/integration/dashboard-stats.test.ts` | 9 | 25 | 0 | OK | — | Оракул, бакеты, скоуп и тай-брейк сверены значениями |
| `apps/web/src/tests/integration/docs-per-type.test.ts` | 8 | 13 | 0 | OK | — | Сырой SQL-слой: порядок, лимит на тип и изоляция workspace |
| `apps/web/src/tests/integration/entitlements.test.ts` | 7 | 13 | 0 | WEAK | FIXED 2026-11-22 | :69/:146 только отказы: всегда блокирующий analysisGate останется зелёным |
| `apps/web/src/tests/integration/index-usage.test.ts` | 4 | 8 | 0 | OK | — | EXPLAIN на 20k строк подтверждает использование индекса |
| `apps/web/src/tests/integration/property.test.ts` | 3 | 3 | 1 | WEAK | FIXED 2026-11-22 | :33 анонимная изоляция на пустой БД: repo == null при любой политике |
| `apps/web/src/tests/integration/repos.test.ts` | 6 | 17 | 0 | OK | — | Позитивы владельца, запреты для чужих, агрегаты и сортировка |
| `apps/web/src/tests/integration/security-complex.test.ts` | 3 | 10 | 0 | WEAK | FIXED 2026-11-22 | :129 return в catch обходит проверку, что админ передал владение |
| `apps/web/src/tests/integration/security-fields.test.ts` | 3 | 12 | 0 | OK | — | @omit, масс-ассайнмент и soft-delete с позитивом на свою запись |
| `apps/web/src/tests/integration/tenancy-isolation.test.ts` | 7 | 46 | 0 | WEAK | FIXED 2026-11-22 | :286 getAnalysisContext/assertRepoAccess проверены только отказом без позитива |
| `apps/web/src/tests/integration/user-accounts-retry.test.ts` | 4 | 20 | 0 | OK | — | Повтор P2034, коды TRPCError и итоговое содержимое account проверены |
| `apps/web/src/tests/integration/user-accounts.test.ts` | 10 | 38 | 0 | OK | — | Политики, коды TRPCError и состояние БД после отказа проверены явно |
| `apps/web/src/tests/integration/user-admin.test.ts` | 5 | 16 | 0 | WEAK | FIXED 2026-11-22 | :53 админский update проверяется toBeDefined вместо роли: no-op пройдёт |
| `apps/web/src/tests/integration/workspaces-schema.test.ts` | 7 | 21 | 0 | OK | — | DDL-инварианты, уникальность и дефолты тарифов проверены значениями |
| `apps/web/src/tests/integration/workspaces.test.ts` | 14 | 50 | 0 | OK | — | Роутер, тексты FORBIDDEN/UPGRADE_REQUIRED и состояние БД проверены |

## tests/stripe

_1 файлов · 8 тестов · 16 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/tests/stripe/test-clocks.test.ts` | 8 | 16 | 0 | WEAK | UNVERIFIED | :84 waitForEvent без workspace/подписки; :134 not.toBeNull пропускает undefined; :291 issue==null проходит. Усилено 2026-11-22, но не исполнялось: нужен `STRIPE_API_KEY` (+`STRIPE_PRICE_PRO_MONTHLY_USD`) из Doppler-конфига `stripe_sandbox`, disposable БД и запущенное приложение с вебхуком Stripe → `bun --filter @doxynix/web test:stripe src/tests/stripe/test-clocks.test.ts` |

## widgets/dashboard/model

_3 файлов · 33 тестов · 43 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/widgets/dashboard/model/date-range.test.ts` | 18 | 18 | 0 | OK | — | Клэмпы, своп границ и null/undefined фиксируются точными датами |
| `apps/web/src/widgets/dashboard/model/get-started-steps.test.ts` | 6 | 6 | 0 | OK | — | Состояния шагов сравниваются массивами id/state по каждой ветке |
| `apps/web/src/widgets/dashboard/model/get-stats.test.ts` | 9 | 19 | 0 | OK | — | id, метки, значения, классы и локаль проверяются значениями |

## widgets/hotkey-manager/model

_2 файлов · 16 тестов · 23 expect · 2 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/widgets/hotkey-manager/model/use-actions-hotkeys.test.ts` | 7 | 7 | 0 | OK | — | Префикс, второй ключ и команда проверяются точными объектами |
| `apps/web/src/widgets/hotkey-manager/model/use-navigation-hotkeys.test.ts` | 9 | 16 | 2 | OK | — | Маршруты сверяются с конфигом меню плюс явные пути и null |

## widgets/public-header/ui

_1 файлов · 2 тестов · 2 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `apps/web/src/widgets/public-header/ui/public-header-wrapper.motion.test.ts` | 2 | 2 | 0 | OK | — | Пинит точное выражение reduceMotion ? 0 : "-100%" и наличие хука |

## packages/cli/src/commands/agent

_3 файлов · 9 тестов · 30 expect · 32 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/agent/agent.formatter.test.ts` | 3 | 8 | 0 | OK | — | Извлечение текста, роли и repo-контекст проверяются строками |
| `packages/cli/src/commands/agent/agent.repl.test.ts` | 2 | 6 | 18 | WEAK | FIXED 2026-11-22 | :116 approved:true в ответе агенту не проверяется: отказ при подтверждении пройдёт |
| `packages/cli/src/commands/agent/agent.service.test.ts` | 4 | 16 | 14 | OK | — | Аргументы запросов, порядок страниц и отсутствие «undefined» в stdout |

## packages/cli/src/commands/analytics

_2 файлов · 20 тестов · 44 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/analytics/analytics.formatter.test.ts` | 3 | 10 | 0 | WEAK | FIXED 2026-11-22 | :23 toContain("8") выполняется за счёт security 81: total=0 останется зелёным |
| `packages/cli/src/commands/analytics/analytics.input.test.ts` | 17 | 34 | 0 | OK | — | Границы дат, тексты ошибок флагов и клэмпы проверяются значениями |

## packages/cli/src/commands/analyze

_3 файлов · 18 тестов · 50 expect · 7 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/analyze/analyze.command.test.ts` | 1 | 3 | 5 | OK | — | JSON-конверт, exitCode 1 и отсутствие вызова сервиса |
| `packages/cli/src/commands/analyze/analyze.formatter.test.ts` | 15 | 36 | 0 | OK | — | Пустые состояния, дефолтные focusAreas и метрики проверяются конкретикой |
| `packages/cli/src/commands/analyze/analyze.service.test.ts` | 2 | 11 | 2 | OK | — | Пагинация, аргументы страниц и признак усечения проверены точно |

## packages/cli/src/commands/audit

_1 файлов · 1 тестов · 3 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/audit/audit.formatter.test.ts` | 1 | 3 | 0 | OK | — | Happy-path с полным объектом; пустой список не покрыт — долг, не слабость |

## packages/cli/src/commands/auth

_1 файлов · 1 тестов · 4 expect · 1 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/auth/auth.formatter.test.ts` | 1 | 4 | 1 | OK | — | Карточка профиля: заголовок, имя и роль проверяются в выводе |

## packages/cli/src/commands/docs

_2 файлов · 4 тестов · 12 expect · 9 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/docs/docs.command.test.ts` | 2 | 6 | 9 | OK | — | Набор DocType, точные аргументы сервиса и отказ на WIKI |
| `packages/cli/src/commands/docs/docs.formatter.test.ts` | 2 | 6 | 0 | WEAK | FIXED 2026-11-22 | :7 toContain("README") проходит и при возврате входа без маппинга |

## packages/cli/src/commands/github

_2 файлов · 5 тестов · 15 expect · 4 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/github/github.command.test.ts` | 2 | 6 | 4 | WEAK | FIXED 2026-11-22 | :56 фиксирует только exitCode 0: молчаливый no-op по невалидному slug пройдёт |
| `packages/cli/src/commands/github/github.formatter.test.ts` | 3 | 9 | 0 | OK | — | sanitizePath и строки таблиц проверяются конкретными значениями |

## packages/cli/src/commands/keys

_2 файлов · 6 тестов · 12 expect · 5 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/keys/keys.command.test.ts` | 2 | 3 | 5 | WEAK | FIXED 2026-11-22 | :28 проверен только вызов сервиса: регрессия, где ключ не печатается, пройдёт |
| `packages/cli/src/commands/keys/keys.formatter.test.ts` | 4 | 9 | 0 | OK | — | Полный и укороченный UUID, Active/Revoked и Never проверяются |

## packages/cli/src/commands/notifications

_1 файлов · 5 тестов · 13 expect · 1 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/notifications/notifications.formatter.test.ts` | 5 | 13 | 1 | OK | — | Бейджи типов, пустые состояния и подсказка -a проверяются |

## packages/cli/src/commands/pr

_3 файлов · 21 тестов · 56 expect · 3 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/pr/pr.findings.test.ts` | 12 | 17 | 0 | OK | — | Схемные ошибки с путями, парсинг line и fileContents проверяются |
| `packages/cli/src/commands/pr/pr.formatter.test.ts` | 5 | 18 | 0 | OK | — | #42, 88/100, stripHtml и статусы проверяются конкретными строками |
| `packages/cli/src/commands/pr/pr.service.test.ts` | 4 | 21 | 3 | OK | — | Пагинация, порядок страниц и усечение проверяются точно |

## packages/cli/src/commands/profile

_1 файлов · 4 тестов · 10 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/profile/profile.formatter.test.ts` | 4 | 10 | 0 | OK | — | Короткий id сессии, Unknown Device и провайдеры проверяются |

## packages/cli/src/commands/repos

_1 файлов · 3 тестов · 9 expect · 1 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/repos/repos.formatter.test.ts` | 3 | 9 | 1 | OK | — | Таблица, детальная карточка и фолбэк аватара проверяются |

## packages/cli/src/commands/staging

_1 файлов · 3 тестов · 8 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/staging/staging.formatter.test.ts` | 3 | 8 | 0 | WEAK | FIXED 2026-11-22 | :14 toContain("B") не фиксирует «38 B»: колонка байт может врать |

## packages/cli/src/commands/system

_1 файлов · 2 тестов · 3 expect · 0 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/commands/system/system.formatter.test.ts` | 2 | 3 | 0 | OK | — | Проверяет оба исхода конкретными фрагментами |

## packages/cli/src/core

_12 файлов · 93 тестов · 139 expect · 34 моков · WEAK 2, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/core/bin-name.test.ts` | 4 | 4 | 0 | OK | — | Четыре разных argv с точными значениями, включая fallback и путь пакета |
| `packages/cli/src/core/config.test.ts` | 8 | 10 | 0 | OK | — | Реальные файлы во временном XDG, приоритеты токенов и точные URL |
| `packages/cli/src/core/errors.test.ts` | 18 | 31 | 4 | OK | — | Эмуляция exit, коды, точные JSON-конверты и тексты |
| `packages/cli/src/core/fixes.test.ts` | 2 | 4 | 2 | OK | — | Результат списка плюс аргументы курсора/лимита; пагинация проверена |
| `packages/cli/src/core/flags.test.ts` | 2 | 5 | 0 | OK | — | Реальный commander, точный порядок флагов и разбор -y --force |
| `packages/cli/src/core/fs.test.ts` | 8 | 10 | 0 | OK | — | Настоящая ФС: содержимое, reason missing/directory, вложенные каталоги |
| `packages/cli/src/core/git.test.ts` | 5 | 5 | 0 | WEAK | FIXED 2026-11-22 | :59 закрепляет потерю префикса: release/cli читается как cli |
| `packages/cli/src/core/options.test.ts` | 5 | 5 | 0 | OK | — | Округление, кламп, отказ и fallback — по конкретным числам |
| `packages/cli/src/core/prompts.test.ts` | 10 | 17 | 7 | OK | — | TTY-ветки, отмена, non-interactive и точный текст |
| `packages/cli/src/core/repo.test.ts` | 13 | 23 | 7 | OK | — | Парсинг цели и ветки: search/limit 25, null, проброс reject |
| `packages/cli/src/core/updater.test.ts` | 16 | 23 | 14 | WEAK | FIXED 2026-11-22 | :172 «without caching» не проверяет кеш; :210 только not.toThrow вместо восстановления |
| `packages/cli/src/core/validation.test.ts` | 2 | 2 | 0 | OK | — | Валидное значение и точное сообщение zod для невалидного |

## packages/cli/src/ui

_6 файлов · 63 тестов · 105 expect · 17 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/cli/src/ui/formatters.test.ts` | 22 | 24 | 0 | OK | — | Ширины, ANSI, HTML-сущности, пороги оценок и точные срезы truncate |
| `packages/cli/src/ui/layout.test.ts` | 15 | 32 | 0 | OK | — | Выравнивание по display-width, точный renderSection |
| `packages/cli/src/ui/markdown.test.ts` | 11 | 17 | 0 | WEAK | FIXED 2026-11-22 | :36/:50/:56 ожидаемые подстроки уже есть во входе: стиль списка/заголовка/цитаты не проверяется |
| `packages/cli/src/ui/output.test.ts` | 6 | 13 | 6 | OK | — | Точные строки записи, JSON-конверт и exitCode, реальная копия MESSAGES |
| `packages/cli/src/ui/spinner.test.ts` | 3 | 8 | 11 | OK | — | silent-ветка, update текста и точный текст строки падения |
| `packages/cli/src/ui/table.test.ts` | 6 | 11 | 0 | OK | — | Инварианты ширины, идемпотентность toString и точные глифы |

## packages/shared/src/errors

_1 файлов · 4 тестов · 4 expect · 0 моков · WEAK 1, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/shared/src/errors/index.test.ts` | 4 | 4 | 0 | WEAK | FIXED 2026-11-22 | :7 цикл по собственным ключам: удаление кода из MessageCode не уронит тест |

## packages/shared/src/utils

_3 файлов · 12 тестов · 18 expect · 5 моков · WEAK 0, DECORATION 0, MISPLACED 0_

| путь | тестов | expect | моки | вердикт | причина |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `packages/shared/src/utils/api-keys.test.ts` | 4 | 5 | 0 | OK | — | Границы grace-окна, revoked и expiresAt на конкретных датах |
| `packages/shared/src/utils/cursor-pages.test.ts` | 5 | 10 | 2 | OK | — | Обход курсора, лимит страниц и точная свёртка метаданных |
| `packages/shared/src/utils/index.branch-name.test.ts` | 3 | 3 | 3 | OK | — | Фейковые таймеры и соль дают точную строку ветки |
