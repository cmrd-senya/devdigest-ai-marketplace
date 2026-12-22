---
name: new-plugin
description: Scaffold a new Claude Code plugin inside the devdigest-ai marketplace repository following docs/PLUGIN-GUIDELINES.md. Use when the user asks to create, add or start a new plugin, skill package or marketplace entry in this repository.
---

# Scaffold a new plugin in the devdigest-ai marketplace

Work from the marketplace repository root (the directory that contains `.claude-plugin/marketplace.json`). If you are not there, ask the user for the path.

## 1. Collect the inputs

Ask for anything the user has not given:

- **name**: kebab-case, letters, digits and `-` only. It must not start with `claude-`, `anthropic-`, `anthropics-` or `cc-plugin-`, and it must not already exist under `plugins/` or in `marketplace.json`.
- **description**: one or two sentences, at least 10 characters, saying what the plugin does and when to use it.
- **components**: which of skills, agents, hooks or MCP servers the plugin needs. Create only those.

## 2. Create the files

```text
plugins/<name>/
├── .claude-plugin/plugin.json
├── skills/<skill-name>/SKILL.md     (one per skill)
├── README.md
└── CHANGELOG.md
```

`plugins/<name>/.claude-plugin/plugin.json`:

```json
{
  "name": "<name>",
  "version": "0.1.0",
  "description": "<description>",
  "author": { "name": "<author>" },
  "repository": "https://github.com/cmrd-senya/devdigest-ai-marketplace",
  "keywords": []
}
```

`CHANGELOG.md` starts with a `## 0.1.0` section describing the first release.

`README.md` covers what the plugin does, how to install it (`/plugin install <name>@devdigest-ai`), its skills, agents and hooks, and any configuration it needs.

## 3. Register it in the catalog

Add an entry to `plugins` in `.claude-plugin/marketplace.json`, keeping the array sorted by `name`:

```json
{
  "name": "<name>",
  "source": "./plugins/<name>",
  "description": "<description>",
  "category": "<category>",
  "tags": []
}
```

Do **not** put `version` in the catalog entry. The version lives only in `plugin.json`.

## 4. Rules to follow

- Hook and MCP commands reference files as `"${CLAUDE_PLUGIN_ROOT}/..."`, quoted. Persistent state goes in `${CLAUDE_PLUGIN_DATA}`.
- No paths with `..`, no absolute paths, no Git LFS, no symlinks out of the plugin.
- Secrets are declared in `userConfig` with `"sensitive": true` and never committed.
- Scripts in `scripts/` are executable (`chmod +x`) and pass `shellcheck`.

## 5. Check the result

Run, and fix everything they report:

```bash
scripts/check-plugins.sh
claude plugin validate . --strict
claude plugin validate ./plugins/<name> --strict
```
