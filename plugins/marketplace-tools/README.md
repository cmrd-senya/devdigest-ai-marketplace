# marketplace-tools

Helpers for developing plugins in the `devdigest-ai` marketplace.

## Install

```text
/plugin install marketplace-tools@devdigest-ai
```

## Skills

| Skill | What it does |
|---|---|
| `/marketplace-tools:new-plugin` | Scaffolds `plugins/<name>/` with `plugin.json`, a skill, README and CHANGELOG, registers it in `marketplace.json`, and runs the checks. Claude also picks it up when you ask it to create a new plugin in this repository. |

## Configuration

None. The plugin has no hooks, MCP servers or secrets.
