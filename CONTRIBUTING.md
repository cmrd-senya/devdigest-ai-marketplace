# Як додати або змінити плагін

## Новий плагін

1. Створіть гілку від `main`.
2. Створіть каркас плагіна. Найшвидше це зробити через наш skill:
   ```text
   /plugin install marketplace-tools@devdigest-ai
   /marketplace-tools:new-plugin
   ```
   Можна й вручну, за [docs/PLUGIN-GUIDELINES.md](docs/PLUGIN-GUIDELINES.md):
   - `plugins/<name>/.claude-plugin/plugin.json` з версією `0.1.0`;
   - компоненти плагіна;
   - `README.md` і `CHANGELOG.md`;
   - запис у `.claude-plugin/marketplace.json`, з дотриманням алфавітного порядку.
3. Перевірте локально (див. нижче) і відкрийте pull request.

## Зміна наявного плагіна

Будь-яка зміна в `plugins/<name>/` вимагає:

- **підняти `version`** у `plugins/<name>/.claude-plugin/plugin.json` за SemVer. Без цього користувачі не отримають оновлення, а CI не пропустить PR. Детальніше в [docs/RELEASES.md](docs/RELEASES.md);
- додати секцію з новою версією в `plugins/<name>/CHANGELOG.md`;
- оновити `README.md` плагіна, якщо змінилася поведінка або налаштування.

## Локальна перевірка

```bash
scripts/check-plugins.sh                              # наші правила
BASE_REF=origin/main scripts/check-plugins.sh         # ще й перевірка підняття версії
claude plugin validate . --strict                     # маркетплейс
claude plugin validate ./plugins/<name> --strict      # плагін
```

Валідація ловить не все. Наприклад, вона не помітить теку, якої немає, або плагін, що ламається вже після встановлення. Тому перед PR обов'язково встановіть плагін по-справжньому:

```bash
claude plugin marketplace add ./
claude plugin install <name>@devdigest-ai
claude plugin details <name>
```

Маркетплейс, підключений з локальної теки, читає плагіни прямо з неї. Після правок достатньо виконати `/reload-plugins` у сесії. Щоб повернутися до версії з GitHub:

```bash
claude plugin marketplace remove devdigest-ai
claude plugin marketplace add cmrd-senya/devdigest-ai-marketplace
```

Щоб разово спробувати плагін без встановлення: `claude --plugin-dir ./plugins/<name>`.

## Pull request

- CI (`.github/workflows/validate.yml`) має бути зеленим. Він запускає `claude plugin validate`, `scripts/check-plugins.sh` і сканування секретів через gitleaks.
- Зміни в хуках, MCP, `bin/`, скриптах і CI додатково рев'ює власник із [CODEOWNERS](CODEOWNERS).
- Пройдіть чекліст із шаблону PR.

## Після злиття

Створіть тег релізу, як описано в [docs/RELEASES.md](docs/RELEASES.md):

```bash
claude plugin tag plugins/<name> --push
```
