# Снимки репозиториев

Дата снимка — 2026-12-05 (время каждого — `taken_at` в `files.json`): основные снимки — 16:11–16:16 UTC, варианты `head/` — 16:55–16:59 UTC, варианты `tags/<тег>/` — 17:01 UTC. Снимки сделаны один раз скриптом `tools/snapshot.py` через `gh api`, только GET-запросами, и больше не обновляются: это неизменяемые входные данные, на которых сверяются реализации правил `core.md` (редакция 6), раздел 2. Повторный запуск существующий снимок не трогает; переснять можно только с `--force`, и тогда `expected.json` и стабы пересобираются заново.

Набор — `repos.txt`: 24 публичных репозитория vanity и 11 репозиториев тапа без дублей, всего 29. Приватных репозиториев в наборе нет; скрипт отказывается снимать репозиторий с `private: true`.

## Три вида снимка

Снимок — одно из трёх состояний полей релиза (раздел 2.1), и у каждого репозитория их в наборе два или три:

| Каталог | Состояние | Откуда файлы | Имя блока в `stubs/core/` |
| --- | --- | --- | --- |
| `<owner>__<name>/` | основной снимок: тег с релизом GitHub у 18 репозиториев; версии нет — у 11, у которых релизов нет | тег последнего стабильного релиза; без релизов — ветка по умолчанию | `<owner>__<name>` |
| `<owner>__<name>/head/` | версии нет: `release.json` — `null` | ветка по умолчанию; её коммит — `ref_sha` в `files.json` | `<owner>__<name>--head` |
| `<owner>__<name>/tags/<тег>/` | снимок на названном теге; в наборе — тег без релиза GitHub у четырёх репозиториев | названный тег | `<owner>__<name>--<тег>` |

Вариант `head/` есть у всех 29 репозиториев, вариант на теге — у octolab/pkg (`v0.12.2`), octolab/cli (`v0.6.4`), octolab/config (`v0.0.5`) и octolab/protocol (`v0.1.0`). Каждый вариант — полный снимок со своим `repo.json`: `python3 tools/core.py <каталог варианта>` работает с ним как с основным. Ответ API о репозитории у вариантов снят заново и у всех 29 совпал с основным снимком байт в байт, поэтому поля разделов 2.2–2.4 у блоков одного репозитория одинаковы.

README на ветке по умолчанию отличается от README на теге релиза у шести репозиториев: octolab/try, octomation/go-module, octomation/go-service, octopot/forma, octopot/guard, octopot/passport; на `title` и `description` это не повлияло. У octolab/protocol заголовок на теге `v0.1.0` другой, чем на ветке: `title` — `toolkit/protocol` против `protocol 🛰`.

## Что лежит в каталоге снимка

| Файл | Что это |
| --- | --- |
| `repo.json` | подмножество ответа `GET /repos/{owner}/{repo}`: `id`, `full_name`, `description`, `homepage`, `topics`, `is_template`, `archived`, `fork`, `parent.full_name`, `license.spdx_id`, `default_branch`, `private` |
| `release.json` | релиз: `tag_name`, `name`, `published_at`, `prerelease`, `sha` — коммит тега после разыменования, `tag_object` — `annotated` или `lightweight`, `selection` — как релиз выбран. Версии нет — `null`. У тега без релиза GitHub `name`, `published_at` и `prerelease` равны `null`, а `tag_name` и `sha` заполнены |
| `tags.json` | имена тегов репозитория, первая страница API (до 100): нужна, чтобы видеть теги без релиза и теги без `v`. Только у основного снимка |
| `README.md` | файл `README.md` из корня на ссылке снимка. Байты как в репозитории |
| `files.json` | `ref` и `ref_kind` — с какой ссылки читались файлы (`tag` или `default_branch`), у варианта `head/` ещё `ref_sha`; `taken_at`; наличие и вес `README.md`, `docs/public/thumb.png`, `docs/public/og.png`, `docs/public/icon.svg`; для PNG — ширина и высота |
| `thumb.png`, `og.png`, `icon.svg` | сами файлы, если они есть на этой ссылке |
| `expected.json` | не часть снимка: ожидаемое ядро (`core`) и перечень предупреждений и ошибок формы (`diagnostics`), которые из снимка строит `tools/build.py` |

## Как выбран релиз основного снимка

Из опубликованных релизов (черновики не в счёт) берётся стабильный с самым поздним `published_at`. Если стабильных нет, а пред-релизы есть — берётся самый поздний пред-релиз, в `release.json` у него `"prerelease": true`. В `selection.github_latest` записан тег, который отдаёт `GET /repos/{owner}/{repo}/releases/latest`: у всех 17 проектов со стабильным релизом он совпал с выбранным.

## Что в наборе

| Что | Сколько | Репозитории |
| --- | --- | --- |
| Стабильный релиз | 17 | остальные |
| Только пред-релиз | 1 | octomation/go-service (`v1.0.0-rc1`) |
| Релизов нет, теги есть | 4 | octolab/pkg (59 тегов, последний `v0.12.2`), octolab/cli (28, `v0.6.4`), octolab/protocol (24, `v0.1.0`), octolab/config (5, `v0.0.5`) |
| Нет ни релизов, ни тегов | 7 | octolab/breakit, octolab/parallel, octolab/propaganda, octomation/go-tool, octomation/tuna, octopot/fiddle, octopot/telemost |
| Тег релиза без `v` | 4 | octopot/forma (`2.2.3`), octopot/guard (`1.3.2`), octopot/passport (`1.1.0`), octolab/try (`4.0.2`) |
| Тег релиза лёгкий, не аннотированный | 6 | octolab/testit, octolab/try, octopot/forma, octopot/guard, octopot/passport, octopot/tablo |
| Название релиза вида `<tag> — <слоган>.` | 6 | lifeosm/harness, octomation/maintainer, octomation/pulse, octopot/indexit, octopot/sushi, tact-app/reminders |
| `docs/public/thumb.png` | 1 | lifeosm/harness (1200×630) |
| `docs/public/og.png` | 5 | octomation/maintainer, octomation/pulse, octopot/indexit, octopot/sushi (1733×908); tact-app/reminders (1200×630) |
| `docs/public/icon.svg` | 5 | lifeosm/harness, octomation/maintainer, octomation/pulse, octopot/indexit, octopot/sushi |
| Форк | 3 | kamilsk/godownloader, kamilsk/go-tools, kamilsk/golangci-lint; ветка по умолчанию у всех — `extended` |
| Шаблон (`is_template`) | 3 | octomation/go-module, octomation/go-service, octomation/go-tool |

У 11 репозиториев без релиза основной снимок снят с ветки по умолчанию, а ядро несёт `null` в `tag`, `sha`, `published_at`, `slogan` и `links.release`. У четырёх из них есть теги версий: их ядро на последнем теге — отдельный вариант `tags/<тег>/` в состоянии «тег без релиза».
