# Аудит CI: докази, що CI блокує порушення


| # | Порушення | Гілка | PR | Коміт | Червоні джоби | Зелені джоби | Merge |
|---|---|---|---|---|---|---|---|
| 1 | Поганий формат (`src/app.js`) | `audit/format` | #7 | `546af5a` | `format` (22 с) | `build`, `commit-lint`, `lint`, `test` | заблоковано |
| 2 | Невизначена функція (`src/app.js`) | `audit/lint` | #8 | `ff710fb` | `lint` (15 с) | `build`, `commit-lint`, `format`, `test` | заблоковано |
| 3 | Синтаксична помилка (`src/server.js`) | `audit/build` | #10 | `76059b1` | `build` (18 с), `format` (19 с), `lint` (15 с) | `commit-lint`, `test` | заблоковано |
| 4 | Повідомлення коміту `fixed stuff` | `audit/commit` | #11 | `e6f1c3d` | `commit-lint` (16 с) | `build`, `format`, `lint`, `test` | заблоковано |
| 5 | Зламаний юніт-тест (`tests/unit/parseId.test.js`) | `audit/test` | #12 | `b8496c1` | `test` (34 с) | `build`, `commit-lint`, `format`, `lint` | заблоковано |