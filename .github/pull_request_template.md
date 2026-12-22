## What changes

<!-- Which plugin(s), and what changes for the people who use them. -->

## Checklist

- [ ] `scripts/check-plugins.sh` and `claude plugin validate . --strict` pass locally
- [ ] Tested with a real install: `claude plugin marketplace add ./` then `claude plugin install <name>@devdigest-ai`
- [ ] The version in `plugins/<name>/.claude-plugin/plugin.json` is bumped (SemVer, see `docs/RELEASES.md`)
- [ ] `plugins/<name>/CHANGELOG.md` has a section for the new version
- [ ] `README.md` of the plugin describes new or changed skills, agents, hooks and settings
- [ ] Names, descriptions and tags contain no internal information (clients, internal systems, addresses): they are published on the public catalog site
- [ ] Hooks, MCP servers and scripts were reviewed against `docs/SECURITY.md`; no secrets in the diff
