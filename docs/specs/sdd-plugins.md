# Специфікація: SDD-плагіни маркетплейсу

| | |
|---|---|
| Статус | Реалізовано, версія 1.0.0, ще без тегів |
| Дата | 2026-12-22 |
| Джерело | агенти, хуки, skills і `specs/workflow-retro` з репозиторію продукту DevDigest |

## 1. Мета

Перенести конвеєр spec-driven development із репозиторію одного продукту в маркетплейс, щоб ним могла користуватися будь-яка команда і в будь-якому проєкті. Спільні частини (skills, дослідник, архітектурний рецензент) винесено в окремі плагіни, які можна перевикористовувати.

## 2. Плагіни і граф залежностей

```text
sdd-engineering 1.0.0
├── architecture-review ^1.0.0
│   └── engineering-paved-path ^1.0.0
├── engineering-paved-path ^1.0.0
└── research-tools ^1.0.0
```

| Плагін | Склад | Роль |
|---|---|---|
| `engineering-paved-path` | skills `react-best-practices`, `react-code-organization`, `next-best-practices`, `fastify-best-practices`, `onion-architecture`, `react-testing-library`, `security` | dependency |
| `research-tools` | агент `researcher` (лише читання та web) | dependency |
| `architecture-review` | агент `architecture-reviewer` (лише читання), попередньо завантажує два архітектурні skills | dependency |
| `sdd-engineering` | агенти `spec-creator`, `implementation-planner`, `implementer`, `plan-verifier`; skills `run-plan`, `workflow-retro`; хук-guard; evals | основний конвеєр |

Діапазони `^1.0.0` визначаються за тегами `<plugin>--v<version>`. Порядок тегів: `engineering-paved-path`, потім `research-tools` і `architecture-review`, потім `sdd-engineering`.

## 3. Ухвалені рішення

1. **`architecture-review` залежить від `engineering-paved-path`.** Рецензент завантажує `onion-architecture` і `react-code-organization` через namespace.
2. **Агент `run-plan` перейменовано на `implementer`.** Назва `run-plan` тепер належить skill-у, який керує конвеєром: implementer, потім паралельно architecture-reviewer і plan-verifier.
3. **Guard-хуки.** Агенти з плагіна не підтримують `hooks` у frontmatter. Тому один хук плагіна (`PreToolUse`) обирає межу запису за полем `agent_type`. Виклики основної сесії та інших агентів він не зачіпає.
4. **Прибрано прив'язку до продукту.** Назви пакетів, шляхи, правила продукту й посилання на його документи замінено явними вхідними даними та правилами з `CLAUDE.md` самого проєкту. Розкладка спек: `[<package>/]specs/<feature>/{spec,plan,verification}.md`.
5. **Мова спек.** Узгоджується з користувачем, а заголовки розділів залишаються англійською, щоб planner і verifier їх знаходили.
6. **`workflow-retro`** реалізовано з нуля за SPEC-03 продукту. Скрипти шукаються через `${CLAUDE_SKILL_DIR}`, звіти пишуться в `docs/workflow-retros/` проєкту.

## 4. Не переносимо

- Продуктові спеки, секрети, кеш.
- Інструкції, специфічні для продукту.
- Агенти `test-writer` і `doc-writer`: кандидати на `sdd-engineering` 1.1.0.
- Skills `zod`, `typescript-expert`, `drizzle-orm-patterns`, `postgresql-table-design`, `mermaid-diagram`: кандидати на `engineering-paved-path` 1.1.0.

## 5. Перевірено на локальному встановленні (`--plugin-dir`)

- Хук отримує `agent_type` у вигляді `sdd-engineering:implementer`. Guard реагує лише на такі імена з namespace, тож локальні агенти проєкту з тими самими короткими назвами він не зачіпає. Запис `specs/demo/spec.md` агентом `implementer` справді відхилено.
- `skills:` у frontmatter агента з іменами `engineering-paved-path:<skill>` працює: `architecture-reviewer` отримує обидва skills попередньо завантаженими.

## 6. Відкрите

- У `next-best-practices` (vercel-labs/next-skills) в upstream-репозиторії не вказано ліцензії. Перед поширенням поза командою це треба уточнити.
