---
name: onion-architecture
description: "Onion Architecture for TypeScript backend modules built on Fastify + Drizzle + Zod: which ring code belongs to (domain, application, infrastructure, presentation, composition root), what each ring may import, ports and repositories, transactions (UnitOfWork, tx ?? db), parsing with Zod once at the boundaries, error mapping, per-ring testing, and wiring everything in a single composition root. Use when creating or changing a backend module, route, service, use case, repository, adapter or background job; when moving logic between routes, services and repositories; when reviewing backend code for layering; or when a dependency-cruiser architecture check reports a violation. Not for Fastify, Drizzle or Zod API details (use the dedicated skills for those) or for frontend code (use react-code-organization)."
---

# Onion Architecture (backend modules)

Code in the backend's feature modules (by default `src/modules/<module>/**`) is
organized as rings around a pure core. All dependencies point **inward**. The
database, Fastify, LLMs, third-party APIs and the filesystem are details at the
edge. Sources: [references.md](references.md).

## Adapting to your project

This skill uses a conventional layout. If the project's `CLAUDE.md`, an
architecture spec or an ADR defines different paths, names or commands, **those
win**: map each placeholder below to the project's equivalent and keep the rules.
If the project has no such document, use the defaults.

| Placeholder used here | Default path / meaning |
|---|---|
| `src/modules/<m>/` | one feature module (`<m>` = module name) |
| `src/modules/_shared/` | helpers shared by all modules (request context, route schemas, `UnitOfWork` port) |
| `src/db/` | Drizzle client, schema, migrations, Drizzle `UnitOfWork` |
| `src/adapters/` | implementations of external-system ports (HTTP APIs, LLM SDKs, git, secrets) |
| `<composition root>` | `src/platform/container.ts` plus `src/app.ts`: the only place that builds infrastructure |
| `src/platform/errors.ts` | the `AppError` taxonomy, free of framework imports |
| `<shared contracts>` | a shared package of Zod contracts and adapter port interfaces (e.g. `@your-org/shared`), if the project has one; otherwise a local `src/contracts/` |
| `arch:check` / `arch:baseline` | package scripts running dependency-cruiser (see [references/enforcement.md](references/enforcement.md)) |

## The rings

```
            ┌───────────────────────────────────────────────────────┐
            │ composition root: platform/container.ts, app.ts       │
            │  ┌─────────────────────────────────────────────────┐  │
            │  │ presentation: routes.ts, job entry points       │  │
            │  │ infrastructure: infrastructure/, repository.ts, │  │
            │  │   src/db/, src/adapters/                        │  │
            │  │  ┌───────────────────────────────────────────┐  │  │
            │  │  │ application: application/, service.ts     │  │  │
            │  │  │   use cases + the ports they need         │  │  │
            │  │  │  ┌─────────────────────────────────────┐  │  │  │
            │  │  │  │ domain: domain/                     │  │  │  │
            │  │  │  │   types, rules, pure functions      │  │  │  │
            │  │  │  └─────────────────────────────────────┘  │  │  │
            │  │  └───────────────────────────────────────────┘  │  │
            │  └─────────────────────────────────────────────────┘  │
            └───────────────────────────────────────────────────────┘
```

Presentation and infrastructure are both outer rings, and neither imports the
other. A route reaches the database only through a use case.

### Import matrix

| From ↓ may import → | domain | application | infrastructure | routes | `<shared contracts>` | `platform/errors` | Drizzle, `src/db` | SDKs, `src/adapters` | Fastify | `Container` |
|---|---|---|---|---|---|---|---|---|---|---|
| **domain** | ✅ own | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **application** | ✅ | ✅ own | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **infrastructure** | ✅ | ✅ ports | ✅ own | ❌ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| **routes.ts** | ✅ | ✅ | ❌ | — | ✅ | ✅ | ❌ | ❌ | ✅ | via `app.container` |
| **module `index.ts`** | ✅ | ✅ | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **`<composition root>`** | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ | ❌ | — |

"Own" means the same module. **No module imports another module's folder**
(`modules/_shared/` is the only exception). A module that needs another module's
capability receives it as a port from the container.

## Hard rules

1. **Dependencies point inward:** domain ← application ← infrastructure / presentation ← composition root.
2. **`domain/` is pure TypeScript.** No Fastify, Drizzle, Zod runtime, `node:*`,
   `process.env`, clock or randomness. Pass time and IDs in as arguments.
3. **`application/` depends on ports, not implementations.** It declares the
   interfaces it needs (`SettingsRepository`, `UnitOfWork`) or uses the adapter
   interfaces from `<shared contracts>` (e.g. `LLMProvider`, `PaymentGateway`). It
   never runs `new` on a repository or adapter and never imports `drizzle-orm`,
   `src/db/**`, `src/adapters/**` or the composition root.
4. **Only infrastructure touches the database.** That means `infrastructure/`,
   `repository.ts`, `repository/` and `src/db/**`. Nothing else imports `drizzle-orm`,
   the Drizzle schema or row types, including type-only imports.
5. **Repositories return domain or shared types, never Drizzle rows.**
   `$inferSelect` types stay inside infrastructure; map each row in the repository.
6. **The use case owns the transaction** through the `UnitOfWork` port. Repository
   methods take an optional `tx?: TxScope` and run on `tx ?? db`. Drizzle's `tx`
   never appears in the application ring. See [references/drizzle.md](references/drizzle.md).
7. **A route handler** declares Zod schemas, resolves the request context, calls one
   use case, and returns a DTO. It has no `container.db`, no SQL, no business `if`s,
   and no `new` of a service or repository.
8. **Parse once at every edge:** HTTP (route schemas), env, LLM output, third-party
   API responses, user-written JSON in the DB. Inner rings trust their types and do
   not re-parse. See [references/zod-boundaries.md](references/zod-boundaries.md).
9. **Inner rings throw `AppError` subclasses** (`platform/errors.ts`). They never
   touch `reply` or HTTP status logic. The shared error handler builds the envelope.
10. **Wiring happens only in the composition root.** The container builds
    infrastructure and passes it to the module factory (`modules/<m>/index.ts`), which
    builds the use cases. Services receive narrow ports, never the whole `Container`.
11. **No cross-module imports.** Use the container (`container.<module>`, or a
    narrow capability port the container exposes).
12. **Every new port gets a test double.** Use an in-memory fake in `test/helpers/` for
    module ports, or a mock next to the adapters (e.g. `src/adapters/mocks.ts`) for
    external systems.

## Full module vs thin module

| | Full module | Thin module |
|---|---|---|
| When | Real business rules: scoring, state transitions, pricing, ranking, eligibility | CRUD over one or two tables with no rules (settings, preferences, simple lookups) |
| Layout | `domain/`, `application/`, `infrastructure/`, `routes.ts`, `index.ts` | `routes.ts`, `service.ts`, `repository.ts`, `index.ts` |
| Rules | all 12 | all 12; `service.ts` is the application ring, `repository.ts` the infrastructure ring |

Start a new module as thin. Promote it to full when the service gains its first real
domain rule. Do not create empty ring folders.

## Where does this code go?

```
Is it a pure decision or calculation over values (no I/O)?
  yes → domain/   (or, in a thin module, a pure helper next to service.ts)
Does it orchestrate one user action (load → decide → save → emit)?
  yes → application/ use case / service method
Does it talk to Postgres, an external API, git, an LLM, the filesystem or the clock?
  yes → infrastructure/ (module-specific) or src/adapters/ (shared external system),
        behind an interface the application ring owns or that lives in <shared contracts>
Does it translate HTTP or a job trigger into a use-case call?
  yes → routes.ts / job entry point
Does it decide which implementation to use?
  yes → <composition root> + modules/<m>/index.ts
```

## How a request flows

```
routes.ts      parse (Zod schema) → getContext → container.settings.service.update(input)
application    UpdateSettings: rules from domain, persistence through ports, inside uow.run(tx => …)
infrastructure DrizzleSettingsRepository.upsert(…, tx) → executor(db, tx).insert(…)
routes.ts      return DTO; AppError thrown anywhere becomes the error envelope
```

If the project keeps module templates (for example a `templates/module/` folder) or a
module that already follows this layout, copy its shape; do not invent a new one.
Otherwise use the layouts in [references/rings-and-rules.md](references/rings-and-rules.md).

## Workflow

**New module or feature:** read [references/rings-and-rules.md](references/rings-and-rules.md)
→ copy the module template or a reference module → write domain functions with unit
tests → write use cases against ports with fakes → implement the Drizzle repository
(an integration test against real Postgres) → write the route → wire it in the
composition root → run the architecture check and the typecheck.

**Change in an existing, not-yet-migrated module:** follow the shape of the code
around you, but do not add new violations. New queries go into the module's
repository even if its routes still call `container.db`. With a known-violations
baseline, the architecture check fails only on violations that are not in it.

**Refactoring a module:** [references/migration.md](references/migration.md).

**The architecture check failed:** [references/enforcement.md](references/enforcement.md)
lists each rule, what it means and the fix.

## Review checklist

- [ ] Does any file outside infrastructure import `drizzle-orm`, `src/db/` or Drizzle row types?
- [ ] Does any `routes.ts` use `container.db`, schema tables or `new XService(`/`new XRepository(`?
- [ ] Does any use case accept or return a Drizzle row type or the Drizzle `tx`?
- [ ] Does any service take `Container` instead of the ports it uses?
- [ ] Is a `domain/` function reading `Date.now()`, `crypto.randomUUID()` or `process.env`?
- [ ] Is a Zod `.parse` inside a service or domain function, re-parsing data that was already typed?
- [ ] Is HTTP knowledge (status codes, `reply`) inside application or domain code?
- [ ] Does a module import another module's folder?
- [ ] Does a new port have a fake or a mock?
- [ ] Do the architecture check and the typecheck pass, with no new baseline entries?

A file named `repository.ts` is exempt from `only-infra-touches-db`, so depcruise
cannot see business rules hidden inside a repository. Check for them by hand:
a repository maps and queries, and it does not decide.

## Precedence over other skills

Inside the backend modules, these rules win over general Fastify, Drizzle and Zod
skills when they disagree. For example, such skills often show
`fastify.decorate('db', …)` used from handlers and queries written inside route
handlers. Both are forbidden here. Use those skills for API details: plugin options,
query builders, schema methods.

## References

| File | Read when |
|---|---|
| [references/rings-and-rules.md](references/rings-and-rules.md) | Starting a module; unsure which ring something is |
| [references/fastify.md](references/fastify.md) | Writing a route, plugin, hook or background-job entry |
| [references/drizzle.md](references/drizzle.md) | Writing a repository, mapper or transaction |
| [references/zod-boundaries.md](references/zod-boundaries.md) | Parsing input, env, LLM or third-party data; branded IDs |
| [references/errors.md](references/errors.md) | Throwing or mapping errors |
| [references/testing.md](references/testing.md) | Testing any ring |
| [references/enforcement.md](references/enforcement.md) | The architecture check failed; editing the rules or the baseline |
| [references/migration.md](references/migration.md) | Moving an existing module to this layout |
| [examples.md](examples.md) | Bad → good pairs of typical violations |
| [references.md](references.md) | Sources and rationale |
