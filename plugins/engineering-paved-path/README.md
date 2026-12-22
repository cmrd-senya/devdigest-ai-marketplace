# engineering-paved-path

The team's "paved path" for TypeScript web projects: a set of skills with the
practices we follow for React, Next.js, Fastify, backend architecture, testing and
security. It has no agents and no hooks. Other plugins depend on it and load its
skills by their namespaced name, for example
`engineering-paved-path:onion-architecture`.

## Install

```text
/plugin install engineering-paved-path@devdigest-ai
```

It is also installed automatically as a dependency of `architecture-review` and
`sdd-engineering`.

## Skills

Claude loads a skill when the task matches its description. You can also invoke one
directly, for example `/engineering-paved-path:security`.

| Skill | Area | What it covers |
|---|---|---|
| `react-best-practices` | Front end | React anti-patterns, state management, hooks rules, performance, data fetching |
| `react-code-organization` | Front end, architecture | Where components, hooks, constants, helpers and data access go in a Next.js App Router app; promotion ladder; one-way imports; no barrel files |
| `next-best-practices` | Front end | Next.js App Router: file conventions, RSC boundaries, data patterns, async APIs, metadata, route handlers, image and font optimization, bundling |
| `fastify-best-practices` | Backend | Fastify routes, plugins, JSON Schema validation, error handling, hooks, logging, testing with `inject` |
| `onion-architecture` | Backend, architecture | Rings (domain, application, infrastructure, presentation, composition root), import rules, ports and repositories, transactions, boundary parsing with Zod, enforcement with dependency-cruiser |
| `react-testing-library` | Testing | React Testing Library with Vitest: user-flow tests, query priority, `userEvent`, MSW mocking, anti-patterns |
| `security` | Security | OWASP Top 10:2025, auth and authorization, injection, file uploads, secrets, API endpoints |

## Adapting to your project

The architecture skills use placeholder paths (`src/modules/<module>/`,
`<composition root>`, `@your-org/ui`). When your project's `CLAUDE.md` or
architecture docs define different paths or rules, those win: the skills say so
explicitly, and the `architecture-reviewer` agent treats project rules as the
primary source.

## Who uses these skills

- `architecture-review:architecture-reviewer` preloads `onion-architecture` and
  `react-code-organization`.
- `sdd-engineering:implementation-planner` and `sdd-engineering:implementer` load
  the skills that match the stack named in the plan.

## Sources and licenses

Some skills are adapted from public repositories:

| Skill | Upstream | License |
|---|---|---|
| `fastify-best-practices` | [mcollina/skills](https://github.com/mcollina/skills) | MIT |
| `next-best-practices` | [vercel-labs/next-skills](https://github.com/vercel-labs/next-skills) | not declared in the upstream repository |

The other skills were written by the team; the external sources they build on are
listed in each skill's `references.md` or `README.md`.

## Configuration

None. The plugin has no hooks, MCP servers, scripts or secrets, and sends nothing
over the network.
