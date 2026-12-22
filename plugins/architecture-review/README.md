# architecture-review

A read-only `architecture-reviewer` agent that checks whether a change respects
your project's architectural boundaries. It reports only violations of rules that
are written down, each with the rule's source and `path:line` evidence. No style
advice.

## Install

```text
/plugin install architecture-review@devdigest-ai
```

Installs `engineering-paved-path` (`^1.0.0`) as a dependency. It is also installed
automatically as a dependency of `sdd-engineering`.

## Agent `architecture-reviewer`

| | |
|---|---|
| Invoke | `@agent-architecture-review:architecture-reviewer`, or ask Claude to "review the architecture of this change" |
| Model | opus |
| Tools | Read, Grep, Glob |
| Preloaded skills | `engineering-paved-path:onion-architecture`, `engineering-paved-path:react-code-organization` |
| Writes | nothing: no Write, Edit or Bash |

**Where the rules come from**, in order of priority:

1. Your project: root and package `CLAUDE.md`, architecture docs, ADRs,
   dependency-checker configs.
2. `onion-architecture` for a layered TypeScript backend.
3. `react-code-organization` for a React / Next.js front end.

A skill rule applies only when the project uses that stack and has not overridden
it.

**Input**: a list of changed files (the agent has no shell, so it cannot run
`git diff` itself), a module or a path.

**Output**: a report in its final message: Verdict (CLEAN or VIOLATIONS), Rule
sources, Findings (ID, severity, rule, rule source, evidence, smallest fix),
"Checked, no violation" and "Not checked".

Severity: **error** breaks a project rule, **warn** breaks a skill rule,
**info** marks a written exception.

## Example

```text
Use the architecture-reviewer agent on these files:
src/modules/billing/application/charge.ts
src/modules/billing/presentation/routes.ts
```

In the `sdd-engineering` pipeline the `run-plan` skill launches it automatically,
in parallel with `plan-verifier`.

## Configuration

None. No hooks, MCP servers or secrets; nothing is sent over the network.
