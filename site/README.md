# Сайт каталогу

Статичний сайт із пошуком по маркетплейсу: <https://cmrd-senya.github.io/devdigest-ai-marketplace/>. Вимоги описані в [специфікації](../docs/specs/catalog-site.md).

Ця тека не є плагіном: вона не потрапляє в `marketplace.json`, і Claude Code нічого з неї не встановлює. Сайт лише читає `.claude-plugin/marketplace.json` і `plugins/`, тому новий плагін з'являється на ньому сам після злиття в `main`.

## Локально

Потрібен Node.js із `.nvmrc` (`nvm use`).

```bash
npm ci
npm run dev          # http://localhost:4321/devdigest-ai-marketplace/
npm test
npm run check:leaks  # приватні дані не потрапляють у збірку
npm run build        # результат у dist/
```

## Що де

| Шлях | Призначення |
|---|---|
| `scripts/build-index.mjs` | індексатор; **публікує лише поля з білого списку** |
| `scripts/check-leaks.mjs` | збирає сайт із тестового каталогу й шукає в ньому маркери `LEAKCANARY_*` |
| `src/data/synonyms.json` | синоніми для пошуку: основа слова → англійські відповідники |
| `src/lib/` | розбір запиту, пошук, тексти й посилання |
| `test/fixtures/catalog/` | тестовий каталог з усіма типами артефактів |

Нове поле на сайті додавайте в таблицю розділу 2 специфікації, в індексатор і маркером у тестовий каталог.

## Публікація

Сайт збирає й публікує `.github/workflows/site.yml` після кожного push у `main`. Один раз у налаштуваннях репозиторію треба вибрати **Settings → Pages → Source: GitHub Actions**. Для приватного репозиторію GitHub Pages потребує платного плану.

Якщо зміниться назва або власник репозиторію, оновіть `site` і `base` в `astro.config.mjs` та `REPO` у `src/lib/format.js`.
