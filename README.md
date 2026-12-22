# devdigest-ai: маркетплейс плагінів Claude Code

Приватний каталог плагінів Claude Code команди DevDigest. Тут лежать skills, агенти, хуки та MCP-конфігурації, якими ми користуємося спільно.

**[Сайт каталогу](https://cmrd-senya.github.io/devdigest-ai-marketplace/)**: пошук плагінів, skills, агентів, хуків і MCP-серверів.

## Встановлення

### 1. Доступ до приватного репозиторію

Claude Code клонує маркетплейс через ваш власний `git` у неінтерактивному режимі, тому доступ до GitHub має працювати без жодного запиту пароля. Підійде будь-який із варіантів:

- **SSH**: ключ, доданий у GitHub і завантажений в `ssh-agent`, без запиту passphrase.
- **HTTPS через gh**: `gh auth login`, потім `gh auth setup-git`. Додатково варто виставити `export CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`, щоб Claude Code не пробував SSH першим.

Однієї лише змінної `GITHUB_TOKEN` недостатньо, фонові оновлення з нею не працюють.

### 2. Підключити маркетплейс і встановити плагін

У сесії Claude Code:

```text
/plugin marketplace add cmrd-senya/devdigest-ai-marketplace
/plugin install <plugin>@devdigest-ai
```

Те саме з терміналу:

```bash
claude plugin marketplace add cmrd-senya/devdigest-ai-marketplace
claude plugin install <plugin>@devdigest-ai
```

### 3. Увімкнути автооновлення

Для сторонніх маркетплейсів автооновлення за замовчуванням вимкнене. Увімкніть його в `/plugin` → **Marketplaces** → `devdigest-ai`. Без цього оновлюйте вручну:

```bash
claude plugin marketplace update devdigest-ai
claude plugin update <plugin>@devdigest-ai
```

### Підключення до проєкту для всієї команди

```bash
claude plugin marketplace add cmrd-senya/devdigest-ai-marketplace --scope project
claude plugin install <plugin>@devdigest-ai --scope project
```

Команди запишуть маркетплейс і плагін у `.claude/settings.json` проєкту, і цей файл треба закомітити. Колега, який довіряє теці проєкту, отримає маркетплейс автоматично. Плагін кожен колега все одно встановлює один раз сам, тією самою командою `install`.

## Плагіни

| Плагін | Опис |
|---|---|
| [`architecture-review`](plugins/architecture-review) | Агент `architecture-reviewer`: перевіряє зміну на відповідність записаним архітектурним правилам проєкту, лише читання |
| [`engineering-paved-path`](plugins/engineering-paved-path) | Спільні skills: React, Next.js, Fastify, onion-архітектура, тести, безпека |
| [`marketplace-tools`](plugins/marketplace-tools) | Створює новий плагін у цьому репозиторії за нашими правилами |
| [`research-tools`](plugins/research-tools) | Агент `researcher`: відповідає на дослідницьке питання звітом із доказами, лише читання |
| [`sdd-engineering`](plugins/sdd-engineering) | Spec-driven development: агенти `spec-creator`, `implementation-planner`, `implementer`, `plan-verifier`, skills `run-plan` і `workflow-retro` |

Граф залежностей: `sdd-engineering` → `architecture-review`, `engineering-paved-path`, `research-tools` (`^1.0.0`); `architecture-review` → `engineering-paved-path` (`^1.0.0`). Детальніше в [docs/specs/sdd-plugins.md](docs/specs/sdd-plugins.md).

## Структура репозиторію

```text
.claude-plugin/marketplace.json   каталог плагінів
plugins/<name>/                   код компонентів кожного плагіна
docs/                             правила: структура, безпека, релізи
scripts/check-plugins.sh          перевірки, які запускає CI
site/                             сайт каталогу, не є плагіном
.github/workflows/validate.yml    CI на кожен pull request
.github/workflows/site.yml        збірка й публікація сайту
```

## Документація

- [CONTRIBUTING.md](CONTRIBUTING.md): як додати або змінити плагін
- [docs/PLUGIN-GUIDELINES.md](docs/PLUGIN-GUIDELINES.md): структура плагіна, вимоги до маніфесту й залежностей
- [docs/SECURITY.md](docs/SECURITY.md): permissions, політика секретів, перевірка скриптів
- [docs/RELEASES.md](docs/RELEASES.md): SemVer, теги, оновлення й відкат
