# Аудит CI/CD: докази

Усі скріншоти лежать у `docs/audits/lab4/img/`. Вимоги (CI-xx, M-x, CD-xx, A-x) описані в `docs/specs/lab4/spec.md`.

## 1. CI реально падає на порушеннях (CI-01…CI-05)

Для кожного порушення створено окрему гілку й PR, який не мерджився.

| # | Порушення | Гілка | PR | Коміт | Червоні джоби | Зелені джоби | Merge |
|---|---|---|---|---|---|---|---|
| 1 | Поганий формат| `audit/format` | #7 | `546af5a` | `format` (22 с) | `build`, `commit-lint`, `lint`, `test` | заблоковано |
| 2 | Невизначена функція| `audit/lint` | #8 | `ff710fb` | `lint` (15 с) | `build`, `commit-lint`, `format`, `test` | заблоковано |
| 3 | Синтаксична помилка | `audit/build` | #10 | `76059b1` | `build` (18 с), `format` (19 с), `lint` (15 с) | `commit-lint`, `test` | заблоковано |
| 4 | Повідомлення коміту `fixed stuff` | `audit/commit` | #11 | `e6f1c3d` | `commit-lint` (16 с) | `build`, `format`, `lint`, `test` | заблоковано |
| 5 | Зламаний юніт-тест | `audit/test` | #12 | `b8496c1` | `test` (34 с) | `build`, `commit-lint`, `format`, `lint` | заблоковано |

## 2. Політика мерджа (M-1…M-4)

| Вимога | Що перевірено | Результат | Доказ |
|---|---|---|---|
| M-1 | `git push origin main` напряму | відхилено | `img/directed-push-rejected.png` |
| M-2 | PR #7, #8, #10, #11, #12 із червоним CI (розділ 1): кнопка Merge недоступна | заблоковано | `img/format-broken.png`, `img/lint-broken.png`, `img/build-broken.png`, `img/commit-name-broken.png`, `img/test-broken.png` |
| M-3 | PR, гілка якого відстає від `main` (PR #TODO-M3): GitHub вимагає «Update branch» | merge недоступний до оновлення гілки | TODO-M3: скриншот |

## 3. CD: коміт у `main` розгортається на staging (CD-01…CD-04)

**Staging:** `https://task-tracker-staging-culw.onrender.com/`

| Вимога | Що перевірено | Результат |
|---|---|---|
| CD-01 | Мердж PR #17 у `main` запускає workflow CD | коміт `12a2813` у `main` |
| CD-02 | `build-image` збирає образ і публікує в GHCR з тегом SHA | `ghcr.io/nnaaastyyyaaa/task-tracker:TODO-CD` (повний SHA коміту `12a2813` і номер прогону CD) |
| CD-03 | `deploy-staging` викликає deploy hook Render з цим образом | крок `Trigger deploy of this exact image` зелений (TODO-CD) |
| CD-04 | CD опитує `GET /version`, доки SHA не збігся | `curl https://task-tracker-staging-culw.onrender.com/version` повертає `12a2813…`; `/health` повертає `OK` |

## 4. Blue-green: нова версія не отримує трафік, доки не готова

**Сценарій.** У `docker-entrypoint.sh` додано `exit 1` на початку, тож контейнер нової версії гарантовано не стартує. CI на цій зміні зелений, бо він не запускає entrypoint (PR #15, `img/bg-pr-green.png`). Цю прогалину закрито пізніше джобом `image` у CI, який збирає образ і запускає його (розділ 6).

| Етап | Що перевірено | Результат | Доказ |
|---|---|---|---|
| До змін | `/version` повертає SHA `15b11015874b0a0a622d220351149f6034372c06` | працює | |
| Під час невдалого деплою | Render Events/Logs: деплой `59c014f197ef28575c3c29109e08317636bcb8be` не стартував, попередній деплой лишається Live | новий деплой не став Live | TODO-BG: скриншот Render Events |
| Під час невдалого деплою | `/version` і `/health` відповідають | `/version` повертає **стару** SHA `15b1101…`, `/health` `OK` | |
| CD | Крок очікування завершується помилкою (прогін 47398305422) | `staging did not reach 59c014f197ef28575c3c29109e08317636bcb8be in time` | `img/bg-cd-failed.png` |
| Після відкату | PR #16 (`fix: restore container start...`), CD зелений (прогін 47410489193), `/version` повертає SHA коміту відкату | `/version` → `TODO-BG: SHA коміту відкату` | TODO-BG: скриншот прогону |

**Висновок:** поки нова версія не пройшла старт і health check, трафік обслуговувала стара; помилка деплою зупинила CD і не вплинула на доступність staging.

## 5. Окремі кроки міграцій на staging (A-1, розділ 4 spec)

Скрипти запущено з комп'ютера розробника через зовнішню адресу БД Render з `sslmode=require` (див. `docs/adr/07-migration-strategy.md`). Адресу БД не показано на скріншотах.

| Крок | Команда | Результат |
|---|---|---|
| Оновлення даних | `npm run db:backfill` | `done, inserted TODO-SCRIPTS` |
| Індекси, 1-й запуск | `npm run db:indexes` | `Task_project_id_assignee_id_idx: ok (TODO-SCRIPTS ms)` |
| Індекси, 2-й запуск | `npm run db:indexes` | `ok`, без помилок (ідемпотентність) |

Доказ: `img/scripts-staging.png`. CI до БД доступу не мав: усі три команди виконано поза GitHub Actions.

**Обмеження.** Ті самі дані й індекс уже є в міграції `20261014192146_align_with_spec` (`INSERT INTO "ProjectMember" … FROM "Project"`, `UPDATE "Task" … assignee_id`, `CREATE INDEX "Task_project_id_assignee_id_idx"`), яка на staging виконалась раніше під час старту контейнера. Тому на staging скрипти нічого нового не зробили, а лише показали, що вони ідемпотентні й запускаються поза CI. Застосовану міграцію не можна змінити (Prisma перевіряє контрольну суму), тож дублювання лишається. Перше справжнє застосування схеми «індекс скриптом, міграція з `IF NOT EXISTS`» — індекс `Task_project_id_created_at_id_idx` у лабораторній 5.

## 6. Запуск образу в CI (після рев'ю)

Зламаний entrypoint (розділ 4) пройшов CI зеленим, бо жоден джоб не збирав і не запускав образ. Додано джоб `image` (`.github/workflows/ci.yml`): він збирає образ з `GIT_SHA` поточного коміту, запускає контейнер проти тимчасового Postgres (entrypoint виконує `prisma migrate deploy`, потім сервер) і чекає до 90 с, доки `/health` відповість, а `/version` поверне той самий SHA. Якщо контейнер завершився або не став здоровим, джоб падає й друкує `docker logs`.

| Перевірка | PR | Результат | Доказ |
|---|---|---|---|
| Джоб `image` додано до обов'язкових перевірок правила гілки `main` | — | TODO-IMG | скриншот налаштувань правила |
| PR з `exit 1` на початку `docker-entrypoint.sh` | #TODO-IMG | джоб `image` червоний, merge заблоковано | TODO-IMG: скриншот |

