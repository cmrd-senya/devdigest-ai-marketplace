# Changelog

All notable changes to `sdd-engineering`. Versions follow SemVer; see
`docs/RELEASES.md` in the marketplace repository for the release and rollback
process. Each release is tagged `sdd-engineering--v<version>`.

## 1.0.0

First release.

- Agents: `spec-creator`, `implementation-planner`, `implementer` and
  `plan-verifier`.
- Skills: `run-plan` (executes an approved plan and runs review and verification)
  and `workflow-retro` (retrospective of a finished multi-agent run).
- Write guard: one plugin-level `PreToolUse` hook that limits each agent to its own
  files, selected by `agent_type`.
- Evals for the pipeline's guard rails.
- Dependencies: `engineering-paved-path` `^1.0.0`, `architecture-review` `^1.0.0`,
  `research-tools` `^1.0.0`.
