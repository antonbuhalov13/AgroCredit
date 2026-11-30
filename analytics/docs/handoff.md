# План передачи аналитической части AgroCredit

Обновлено 30.11.2026. В `main` подтверждены первые десять коммитов аналитики. Итоговая раскладка от корня репозитория — `frontend/` для Антона, `backend/` для Егора, `analytics/` для Богдана. Вложенная папка `analytics/analytics/` сохраняет рабочие относительные пути к `sql/`, `data/` и `scripts/`.

## Порядок загрузки

1. Открыть **Code** в корне репозитория, выбрать `main` и сверить дерево файлов. При совпадении любого целевого пути с чужим файлом или более свежей версией сверить содержимое с владельцем.
2. Выбрать **Add file → Upload files**. Из пронумерованной локальной папки перетащить вложенную папку `analytics`. В GitHub должны отобразиться только пути текущего коммита.
3. Вставить **Commit message** и **Extended description** из соответствующего раздела. Оставить **Commit directly to the main branch**, затем нажать **Commit changes**.
4. Открыть коммит, проверить ветку и точный список изменённых файлов. Сообщить короткий хеш. Следующая загрузка начинается после подтверждения текущей. Для статуса 🟡 сначала выполнить указанные проверки и согласование.

🔴 Только локально остаются настройки подключения, `.env`, пароли, токены, `node_modules`, веса моделей, базы, журналы, служебные файлы и архивы. Общую схему, пакет backend и интерфейс публикуют их владельцы. Файлы справочников и наборов, уже переданные коммитами 1–2, повторно не загружаются.

| № | Назначение | Файлов | Статус |
|---|---|---:|---|
| 1 | Справочники AgroCredit | 3 | Передан в `main` · `8ca40f8` |
| 2 | Контрольные и демонстрационные наборы | 8 | Передан в `main` · `4116a34` |
| 3 | Сводная SQL-аналитика | 4 | Передан в `main` · `c25f255` |
| 4 | Месячная динамика и распределения | 6 | Передан в `main` · `bcc8357` |
| 5 | Аналитический сервис и фильтрация | 3 | Передан в `main` · `12b82eb` |
| 6 | Проверки отчётов и округления | 15 | Передан в `main` · `35fb47f` |
| 7 | Синтетический набор 5000 заявок | 3 | Передан в `main` · `61d48dc` |
| 8 | Программная основа пояснений | 4 | Передан в `main` · `e02548f` |
| 9 | Подключение Ollama | 1 | Передан в `main` · `b6b3876` |
| 10 | Гибридные пояснения v2 | 8 | Передан в `main` · `391e3bb` |
| 11 | Документация и инструкции интеграции | 4 | Этот комплект |

## 1. Справочники AgroCredit

Передан в `main` · `8ca40f8`. 

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [data/professions.csv](../data/professions.csv) | `analytics/data/professions.csv` |
| [data/company_industries.csv](../data/company_industries.csv) | `analytics/data/company_industries.csv` |
| [data/reference-values.json](../data/reference-values.json) | `analytics/data/reference-values.json` |

**Commit message**

```text
feat(data): добавить справочники AgroCredit
```

## 2. Контрольные и демонстрационные наборы

Передан в `main` · `4116a34`. Коммит 1.

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [data/control_applications.csv](../data/control_applications.csv) | `analytics/data/control_applications.csv` |
| [data/control-expected.json](../data/control-expected.json) | `analytics/data/control-expected.json` |
| [data/demo_applications.csv](../data/demo_applications.csv) | `analytics/data/demo_applications.csv` |
| [data/invalid_applications.csv](../data/invalid_applications.csv) | `analytics/data/invalid_applications.csv` |
| [data/invalid-expected.json](../data/invalid-expected.json) | `analytics/data/invalid-expected.json` |
| [data/summary-rounding-cases.json](../data/summary-rounding-cases.json) | `analytics/data/summary-rounding-cases.json` |
| [scripts/generate-demo-data.mjs](../scripts/generate-demo-data.mjs) | `analytics/scripts/generate-demo-data.mjs` |
| [scripts/check-data.mjs](../scripts/check-data.mjs) | `analytics/scripts/check-data.mjs` |

**Commit message**

```text
feat(data): добавить тестовые наборы заявок
```

## 3. Сводная SQL-аналитика

Передан в `main` · `c25f255`. Коммиты 1–2 содержат справочники и контрольные данные.

Папка для переноса — «Коммит 3».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [sql/company-count.sql](../sql/company-count.sql) | `analytics/sql/company-count.sql` |
| [sql/company-summary.sql](../sql/company-summary.sql) | `analytics/sql/company-summary.sql` |
| [sql/individual-counts.sql](../sql/individual-counts.sql) | `analytics/sql/individual-counts.sql` |
| [sql/individual-summary.sql](../sql/individual-summary.sql) | `analytics/sql/individual-summary.sql` |

**Commit message**

```text
feat(sql): добавить сводную аналитику
```

**Extended description**

```text
- Добавлены подсчёты заявок физлиц и компаний с учётом аграрной классификации.
- Добавлены средние и медианные суммы, средние сроки, показатели дохода и выручки.
- Добавлены аграрная доля физлиц и расчёт отношения суммы к доходу без деления на ноль.
```

В пробной структуре прошли 37 сценариев подсчёта и 28 сценариев сводки (153 сравнения) в SQLite. Два пограничных случая относятся к PostgreSQL и отдельно в этой задаче не запускались.

## 4. Месячная динамика и распределения

Передан в `main` · `bcc8357`. Коммит 3 задаёт те же правила отбора и счётчики для проверки.

Папка для переноса — «Коммит 4».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [sql/company-distributions.sql](../sql/company-distributions.sql) | `analytics/sql/company-distributions.sql` |
| [sql/company-monthly-structure.sql](../sql/company-monthly-structure.sql) | `analytics/sql/company-monthly-structure.sql` |
| [sql/company-monthly.sql](../sql/company-monthly.sql) | `analytics/sql/company-monthly.sql` |
| [sql/individual-distributions.sql](../sql/individual-distributions.sql) | `analytics/sql/individual-distributions.sql` |
| [sql/individual-monthly-structure.sql](../sql/individual-monthly-structure.sql) | `analytics/sql/individual-monthly-structure.sql` |
| [sql/individual-monthly.sql](../sql/individual-monthly.sql) | `analytics/sql/individual-monthly.sql` |

**Commit message**

```text
feat(sql): добавить помесячный анализ заявок
```

**Extended description**

```text
- Добавлено распределение заявок по регионам, кредитным продуктам и целям. Для каждой категории рассчитаны количество и доля заявок.
- Добавлена статистика по месяцам для физлиц и компаний, чтобы сравнивать показатели и видеть изменения долей.
- Месяцы без заявок сохранены в отчёте. Если несколько целей встречаются одинаково часто и делят первое место, показаны все.
```

В пробной структуре прошли 22 сценария распределений и 28 локальных сценариев динамики. Два пограничных случая PostgreSQL в этот прогон не входили.

## 5. Аналитический сервис и фильтрация

Передан в `main` · `12b82eb`. Справочники из 1, все SQL из 3–4. HTTP-маршрут и пул предоставляет Егор.

Папка для переноса — «Коммит 5».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [analytics/filters.mjs](../analytics/filters.mjs) | `analytics/analytics/filters.mjs` |
| [analytics/service.mjs](../analytics/service.mjs) | `analytics/analytics/service.mjs` |
| [scripts/lib/read-csv.mjs](../scripts/lib/read-csv.mjs) | `analytics/scripts/lib/read-csv.mjs` |

**Commit message**

```text
feat(analytics): добавить отчёт по фильтрам
```

**Extended description**

```text
- Добавлена проверка фильтров по типу клиента, датам, региону, профессии и сфере деятельности.
- Сводка, распределения и статистика по месяцам собраны в один отчёт для выбранных фильтров.
- Добавлены понятные сообщения об ошибках для неверных фильтров и сбоев расчёта.
```

На тестовом пуле проверены 25 полных ответов, 22 отклонения и семь сценариев сбоя.

## 6. Проверки отчётов и округления

Передан в `main` · `35fb47f`. Используются справочники, контрольные данные, SQL и сервис из коммитов 1–5. Для запуска проверки в PostgreSQL нужны зависимости backend и отдельная тестовая БД с 14 контрольными заявками.

В общей раскладке проверка конкурентного импорта находится в `backend/scripts/check-concurrent-import.mjs`.

Папка для переноса — «Коммит 6».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [scripts/check-basic-counts.mjs](../scripts/check-basic-counts.mjs) | `analytics/scripts/check-basic-counts.mjs` |
| [scripts/check-distributions.mjs](../scripts/check-distributions.mjs) | `analytics/scripts/check-distributions.mjs` |
| [scripts/check-integration-postgres.mjs](../scripts/check-integration-postgres.mjs) | `analytics/scripts/check-integration-postgres.mjs` |
| [scripts/check-integration.mjs](../scripts/check-integration.mjs) | `analytics/scripts/check-integration.mjs` |
| [scripts/check-monthly.mjs](../scripts/check-monthly.mjs) | `analytics/scripts/check-monthly.mjs` |
| [scripts/check-summary-metrics.mjs](../scripts/check-summary-metrics.mjs) | `analytics/scripts/check-summary-metrics.mjs` |
| [scripts/lib/analytics-fixture.mjs](../scripts/lib/analytics-fixture.mjs) | `analytics/scripts/lib/analytics-fixture.mjs` |
| [scripts/lib/monthly-cases.mjs](../scripts/lib/monthly-cases.mjs) | `analytics/scripts/lib/monthly-cases.mjs` |
| [scripts/lib/sqlite-calendar.mjs](../scripts/lib/sqlite-calendar.mjs) | `analytics/scripts/lib/sqlite-calendar.mjs` |
| [scripts/lib/test-database.mjs](../scripts/lib/test-database.mjs) | `analytics/scripts/lib/test-database.mjs` |
| [scripts/make-analytics-examples.mjs](../scripts/make-analytics-examples.mjs) | `analytics/scripts/make-analytics-examples.mjs` |
| [scripts/make-postgres-counts-check.mjs](../scripts/make-postgres-counts-check.mjs) | `analytics/scripts/make-postgres-counts-check.mjs` |
| [scripts/make-postgres-monthly-check.mjs](../scripts/make-postgres-monthly-check.mjs) | `analytics/scripts/make-postgres-monthly-check.mjs` |
| [scripts/make-postgres-summary-check.mjs](../scripts/make-postgres-summary-check.mjs) | `analytics/scripts/make-postgres-summary-check.mjs` |
| [scripts/lib/backend-paths.cjs](../scripts/lib/backend-paths.cjs) | `analytics/scripts/lib/backend-paths.cjs` |

**Commit message**

```text
test(analytics): добавить сверку отчётов
```

**Extended description**

```text
- Добавлены проверки сводки, распределений и статистики по месяцам. Результаты сравниваются с контрольными расчётами.
- Добавлены проверки неверных фильтров и обработки ошибок.
- Добавлены отдельная сверка отчётов на PostgreSQL и подготовка сценариев для проверки округления.
```

Все 15 файлов сверены и прошли проверку синтаксиса. В пробной раскладке пройдены проверки подсчёта, сводки, распределений, динамики и сервиса. Проверены генераторы и загрузка `pg` из соседнего backend. PostgreSQL в этом прогоне не запускался.

## 7. Синтетический набор 5000 заявок

Передан в `main` · `61d48dc`. Для запуска скриптов используются справочники из коммита 1, помощник из 6 и серверные модули Егора. Для проверки реального импорта нужен тестовый backend с отдельной демонстрационной БД.

Папка для переноса — «Коммит 7».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [data/demo_applications_5000.csv](../data/demo_applications_5000.csv) | `analytics/data/demo_applications_5000.csv` |
| [scripts/generate-large-demo.cjs](../scripts/generate-large-demo.cjs) | `analytics/scripts/generate-large-demo.cjs` |
| [scripts/check-large-demo.cjs](../scripts/check-large-demo.cjs) | `analytics/scripts/check-large-demo.cjs` |

**Commit message**

```text
feat(data): добавить набор из 5000 заявок
```

**Extended description**

```text
- Добавлены 5000 синтетических заявок физлиц и компаний для демонстрации аналитики.
- Включены все допустимые сочетания кредитных продуктов и целей, в том числе цель «Другое» с пояснением.
- Добавлены генератор и скрипт проверки. Генератор воспроизводит тот же CSV, а серверный валидатор принял все 5000 заявок.
```

Побайтное воспроизведение CSV и приём всех 5000 заявок подтверждены в пробной раскладке с локальной копией модулей Егора. Синтаксис обоих скриптов проверен. Для этого прогона использован режим без подключения к PostgreSQL.

## 8. Программная основа пояснений

Передан в `main` · `e02548f`. Правила опираются на уже разрешённые факты. Движок, который использует их для формирования ответа, входит в коммит 10.

Папка для переноса — «Коммит 8».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [analytics/explanation-signals.mjs](../analytics/explanation-signals.mjs) | `analytics/analytics/explanation-signals.mjs` |
| [analytics/explanation-observation.mjs](../analytics/explanation-observation.mjs) | `analytics/analytics/explanation-observation.mjs` |
| [scripts/lib/explanation-cases.mjs](../scripts/lib/explanation-cases.mjs) | `analytics/scripts/lib/explanation-cases.mjs` |
| [scripts/lib/explanation-significance-cases.mjs](../scripts/lib/explanation-significance-cases.mjs) | `analytics/scripts/lib/explanation-significance-cases.mjs` |

**Commit message**

```text
feat(analytics): добавить правила пояснений
```

**Extended description**

```text
- Добавлены правила, которые отмечают заметные изменения показателей и самые частые цели кредита.
- Добавлена проверка, что дополнительное наблюдение опирается на разрешённый факт и не повторяет основную сводку.
- Добавлены примеры на синтетических данных для проверки этих правил.
```

Все четыре файла совпадают с рабочими версиями и прошли проверку синтаксиса. В рабочей сборке прошли 12 из 12 тестов значимости и отдельного наблюдения, без запуска Ollama или PostgreSQL.

## 9. Подключение Ollama

Передан в `main` · `b6b3876`. Файл использует правила из коммита 8. Движок подключает провайдера из коммита 10. Ollama запускается локально для гибридного режима.

Папка для переноса — «Коммит 9».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [analytics/ollama-provider.mjs](../analytics/ollama-provider.mjs) | `analytics/analytics/ollama-provider.mjs` |

**Commit message**

```text
feat(ai): добавить подключение к Ollama
```

**Extended description**

```text
- Добавлено подключение к Ollama на том же компьютере.
- Запрос к модели ограничен кодами и подписями разрешённых фактов. Исходные заявки и значения показателей остаются в сервисе аналитики.
- Задан формат ответа JSON. Добавлена обработка недопустимого ответа, сбоя и отмены запроса.
```

Файл совпадает с рабочей копией и прошёл проверку синтаксиса. Девять из девяти проверок с локальным тестовым HTTP-сервером прошли без запуска модели.

## 10. Гибридные пояснения v2

Передан в `main` · `391e3bb`. Используются правила из коммита 8 и подключение к Ollama из коммита 9. Демонстрационный скрипт использует сервис, помощник и данные из коммитов 5–7. Сайт подключают Егор и Антон.

Папка для переноса — «Коммит 10».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [analytics/explanation.mjs](../analytics/explanation.mjs) | `analytics/analytics/explanation.mjs` |
| [scripts/check-explanation.test.mjs](../scripts/check-explanation.test.mjs) | `analytics/scripts/check-explanation.test.mjs` |
| [scripts/check-explanation-significance.test.mjs](../scripts/check-explanation-significance.test.mjs) | `analytics/scripts/check-explanation-significance.test.mjs` |
| [scripts/check-explanation-hybrid.test.mjs](../scripts/check-explanation-hybrid.test.mjs) | `analytics/scripts/check-explanation-hybrid.test.mjs` |
| [scripts/check-explanation-observation.test.mjs](../scripts/check-explanation-observation.test.mjs) | `analytics/scripts/check-explanation-observation.test.mjs` |
| [scripts/check-ollama-provider.test.mjs](../scripts/check-ollama-provider.test.mjs) | `analytics/scripts/check-ollama-provider.test.mjs` |
| [scripts/check-demo-explanations.mjs](../scripts/check-demo-explanations.mjs) | `analytics/scripts/check-demo-explanations.mjs` |
| [scripts/benchmark-local-ai.mjs](../scripts/benchmark-local-ai.mjs) | `analytics/scripts/benchmark-local-ai.mjs` |

**Commit message**

```text
feat(analytics): добавить пояснения к отчёту
```

**Extended description**

```text
- Добавлена текстовая сводка из проверенных показателей отчёта.
- Модель может выбрать одно дополнительное наблюдение из разрешённых вариантов. Числа и текст подставляются из расчётов.
- При сбое или недопустимом ответе используется шаблон. В результате указано, как выбрано наблюдение.
- Добавлены автоматические проверки и скрипты для демонстрации и оценки модели.
```

Все восемь файлов сверены, синтаксис проверен. В пробной раскладке прошли 75 автоматических тестов, ошибок нет. Один тест с живой моделью пропущен.

## 11. Документация и инструкции интеграции

Документация этого комплекта. Коммиты 1–10 подтверждены. Подключение маршрута пояснений и интерфейса остаётся задачей Егора и Антона.

Папка для переноса — «Коммит 11».

| Файл в репозитории | Путь от корня GitHub |
|---|---|
| [docs/handoff.md](../docs/handoff.md) | `analytics/docs/handoff.md` |
| [docs/integration.md](../docs/integration.md) | `analytics/docs/integration.md` |
| [docs/local-ai.md](../docs/local-ai.md) | `analytics/docs/local-ai.md` |
| [docs/final-review.md](../docs/final-review.md) | `analytics/docs/final-review.md` |

**Commit message**

```text
docs(analytics): описать подключение аналитики
```

**Extended description**

```text
- Описаны структура аналитики, запуск проверок и подключение отчёта к серверу и сайту.
- Описано, как подключить пояснения, показать их источник и использовать шаблон при сбое модели.
- Собраны результаты проверок, примеры для демонстрации и список файлов аналитической части.
```

Проверены относительные ссылки внутри комплекта. Документация разделяет проверенные модули и задачи командной интеграции.

## Командная интеграция

- **Егор.** Сохранить `analytics-0.1-draft`, подключить кэш снимков, `snapshot_id`, отдельный маршрут v2 и два CSV. Пути модулей и схема пустой тестовой БД перечислены в [integration.md](integration.md).
- **Антон.** Подключить сайт в API-режиме, отобразить сводку и отдельное наблюдение с подписью источника. Проверить `null`, закрытый срез, смену фильтров и недоступность модели. Контракт и локальный запуск описаны в [local-ai.md](local-ai.md). Исторические результаты и демонстрационные срезы находятся в [final-review.md](final-review.md).
- Пути сверены по локальной копии командного репозитория. Итоговую сквозную проверку команда проведёт после подключения маршрута пояснений и интерфейса.

