# Правила для плагінів

Більшість правил автоматично перевіряють `scripts/check-plugins.sh` і `claude plugin validate --strict` у CI. Офіційна документація: [Create a marketplace](https://code.claude.com/docs/en/plugins/create-marketplace.md), [marketplace reference](https://code.claude.com/docs/en/plugins/marketplace-reference.md), [manifest reference](https://code.claude.com/docs/en/plugins/manifest-reference.md).

## Структура

```text
plugins/<name>/
├── .claude-plugin/
│   └── plugin.json         ← тільки маніфест, більше нічого
├── skills/<skill>/SKILL.md
├── agents/<agent>.md
├── hooks/hooks.json
├── scripts/                ← скрипти для хуків і MCP
├── .mcp.json
├── README.md               ← обов'язково
└── CHANGELOG.md            ← обов'язково
```

- Компоненти лежать у **корені плагіна**, а не всередині `.claude-plugin/`.
- Додавайте тільки ті теки, які реально використовуються.
- Нові команди оформлюйте як **skills**. Тека `commands/` застаріла.
- `CLAUDE.md` у корені плагіна не завантажується. Інструкції для Claude кладіть у skill.
- Не створюйте теку `bin/` на верхньому рівні плагіна: синхронізація організації через claude.ai такі плагіни відхиляє. Виконувані файли кладіть у `scripts/`.
- Один плагін вирішує одну задачу. Великий набір різнорідних інструментів краще розбити на кілька плагінів.

## Назви

- Тільки kebab-case: малі латинські літери, цифри, `-`.
- Не можна починати назву з `claude-`, `anthropic-`, `anthropics-`, `cc-plugin-`. Слова `claude` і `anthropic` у назві викликають попередження, а `--strict` у CI перетворює його на помилку.
- `name` у `plugin.json`, `name` у записі каталогу і назва теки мають **збігатися**. Розбіжність призводить до помилки `Plugin not found in marketplace`.
- Назва фактично постійна: від неї залежать `enabledPlugins` у користувачів. Щоб змінити те, що бачать люди, використовуйте `displayName`. Якщо перейменування неминуче, додайте старе ім'я в `renames` у `marketplace.json` (`"old-name": "new-name"`). Записи в `renames` тільки додаються, старі не змінюються.
- Видалення плагіна: прибрати запис і теку та додати `"old-name": null` у `renames`.

## Маніфест `plugin.json`

```json
{
  "name": "<name>",
  "version": "0.1.0",
  "description": "Що робить плагін і коли ним користуватися",
  "author": { "name": "<author>" },
  "repository": "https://github.com/cmrd-senya/devdigest-ai-marketplace",
  "keywords": []
}
```

- `version` обов'язкова, у форматі SemVer, і живе **тільки тут**. Детальніше в [RELEASES.md](RELEASES.md).
- Шляхи до компонентів починаються з `./` і не виходять за межі теки плагіна.
- Невідомі ключі Claude Code мовчки ігнорує, тож опечатка просто не спрацює. Помітити її допоможе `validate --strict`.

## Запис у каталозі `marketplace.json`

```json
{
  "name": "<name>",
  "source": "./plugins/<name>",
  "description": "Не менше 10 символів",
  "category": "development",
  "tags": []
}
```

- `source` завжди `./plugins/<name>`. Шлях рахується від кореня репозиторію.
- `version` у запис **не додаємо**.
- Масив `plugins` відсортований за `name`.
- Компоненти (`skills`, `hooks` тощо) у записі не дублюємо, все описується в `plugin.json`. Залишаємо `strict` за замовчуванням, тобто `true`.

## Шляхи та файли

Встановлений плагін копіюється в `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`. З цього випливає:

- **Файли поза текою плагіна недоступні.** Шляхи на кшталт `../shared` не працюють, а симлінки за межі плагіна відкидаються.
- Посилатися на файли плагіна треба через `${CLAUDE_PLUGIN_ROOT}`, **завжди в лапках**: шляхи з пробілами інакше ламають хуки.
  ```json
  { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/format.sh\"" }
  ```
- `${CLAUDE_PLUGIN_ROOT}` змінюється з кожною версією, тому в нього **нічого не записуємо**. Стан, кеші й `node_modules` зберігаються в `${CLAUDE_PLUGIN_DATA}`, ця тека переживає оновлення.
- Ніяких абсолютних шляхів (`/home/...`, `~/...`).
- Не використовуємо Git LFS (при встановленні приходять лише pointer-файли) і git submodules усередині плагінів.
- Скрипти мають бути виконуваними (`chmod +x`) і проходити `shellcheck`.

## Залежності

- **Node.js**: потрібні `package.json` і **`package-lock.json`** (або `bun.lock`). Claude Code сам встановлює залежності в копію плагіна, але:
  - lockfile від yarn і pnpm ігнорується;
  - `install`-скрипти не запускаються;
  - дозволені тільки пакети з реєстру;
  - на встановлення є ліміт часу.
- **Інші рантайми** (Python, Ruby тощо) Claude Code не встановлює. Залежності треба:
  - або описати в README плагіна як вимогу до машини;
  - або ставити при першому запуску в `${CLAUDE_PLUGIN_DATA}`, з перевіркою, що вони вже є.
- Мінімальну версію Claude Code, якщо вона потрібна, вказуємо в записі каталогу: `"engines": { "claude-code": ">=2.1.300" }`.
- Залежність від іншого плагіна оголошується в `plugin.json` полем `"dependencies": ["other-plugin"]`.

## Секрети й налаштування

Див. [SECURITY.md](SECURITY.md#секрети). Коротко: усе, що налаштовує користувач, оголошується в `userConfig`, секрети позначаються `"sensitive": true`, і нічого з цього не комітиться.

## README плагіна

У README плагіна мають бути:

- що робить плагін і для кого він;
- команда встановлення: `/plugin install <name>@devdigest-ai`;
- список skills, агентів і хуків: що вони роблять і коли спрацьовують;
- налаштування (`userConfig`) і вимоги до машини;
- які дані плагін читає або надсилає назовні, якщо таке є.
