# Fastify: the presentation ring

Fastify is a delivery mechanism. A route is a **driving adapter**: it turns an
HTTP request into a use-case call and turns the result into a response. It decides
nothing. For the Fastify API itself (plugin options, hooks, logging) see a dedicated
Fastify skill or the Fastify docs. This file covers only where Fastify sits in the onion.

## Handler shape

Every handler follows the same four steps:

```ts
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { SettingsUpdate, type Settings } from '@your-org/shared';   // <shared contracts>
import { getContext } from '../_shared/context.js';

export default async function settingsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const { service } = container.settings;               // the module, built by the container

  app.put('/settings', { schema: { body: SettingsUpdate } }, async (req): Promise<Settings> => {
    const { workspaceId, userId } = await getContext(container, req);  // 1. context
    return service.update(workspaceId, userId, req.body);              // 2. one use case
  });                                                                  // 3. DTO out; 4. errors bubble
}
```

1. **Parse at the edge.** Declare `params`, `querystring` and `body` Zod schemas on
   the route. `fastify-type-provider-zod` parses them before the handler runs, and
   `req.body` is already typed. Do not call `Schema.parse(req.body)` in a handler.
   The only acceptable exception is a body that may be absent and needs a default
   (`X.parse(req.body ?? {})`); prefer a schema with `.default({})` instead.
2. **Get the context.** A helper such as `getContext(container, req)` resolves the
   tenant and user (`workspaceId`, `userId`). Pass plain ids into the use case, not `req`.
3. **Call one use case.** If a handler needs two, the orchestration belongs in a new
   use case.
4. **Return a DTO.** The return type is a `<shared contracts>` type. If the use case
   returns a domain type that differs from the contract, map it in a `toDto()` next to
   the route or in the module's `helpers.ts`, never inside the domain.

Errors are not caught in the handler. `AppError` subclasses bubble to the shared
error handler installed in `app.ts`, which writes the error envelope (for example
`{ error: { code, message, details } }`). See [errors.md](errors.md).

## What a handler must not contain

| Smell | Where it goes instead |
|---|---|
| `container.db.select()…`, `import * as t from '../../db/schema.js'` | a repository method, called by a use case |
| `new ReviewService(container)` | the module factory, built by the composition root |
| `if (order.status === 'open' && daysSince(order.updatedAt) > 7)` | a domain function |
| a loop that inserts rows one by one | a repository method (possibly with a transaction) |
| `container.secrets.set(…)` then `container.invalidateSecretCaches()` | a use case, with secrets as a port |
| `reply.code(404).send({ error: … })` | `throw new NotFoundError(…)` |

## Where the module comes from

`app.ts` decorates the `Container` on the root instance once
(`app.decorate('container', container)`). Every module plugin reads it through
`app.container`. The container exposes each module as a lazily built getter
(`container.settings`, `container.reviews`) that calls the module factory with
infrastructure typed as ports. See [rings-and-rules.md](rings-and-rules.md), "Composition root".

Do **not**:
- decorate `db`, repositories or services onto the Fastify instance with
  `fastify-plugin` so that handlers can reach them. That turns Fastify into a service
  locator, and every handler can then reach the database.
- build services at module scope in `routes.ts` (`const service = new ReviewService(container)`).
  Construction belongs to the composition root, so tests and other entry points get
  the same wiring.

## Encapsulation

Each `register` call creates an encapsulated context. Decorators and hooks added
inside a module plugin are invisible to its siblings unless the plugin is wrapped in
`fastify-plugin`, and that wrap "breaks encapsulation only for the plugin it wraps"
(Fastify Encapsulation docs). Consequences:

- Feature modules are registered **without** `fastify-plugin` (e.g. in
  `src/modules/index.ts`), so a hook added in one module does not leak into another.
- Infrastructure-level plugins (helmet, CORS, rate limit, auth guards, error
  handler) are registered in `app.ts` **before** the modules, so every module
  inherits them. Registering them after the modules is a common, silent bug.
- Do not put business rules in hooks. An `onRequest` hook may resolve the context or
  enforce an access guard. It may not decide whether a business action is allowed.

## Background jobs and SSE

- A job trigger (a long run started from a `POST` route, a polling tick, a queue
  message) is a driving adapter like a route. It calls a use case and returns ids
  immediately. The long work runs inside the use case through a job-runner port.
- Progress events go out through a port, for example `RunEvents` with
  `publish(runId, kind, msg, data?)`. The implementation (an in-process event bus,
  Redis pub/sub, …) is built by the container. The SSE route (`GET /runs/:id/events`)
  is presentation; the use case never knows SSE exists.
- Rate limits are presentation concerns: give any route that can fan out to
  expensive calls (LLMs, third-party APIs) its own `config.rateLimit`.

## Typing

- `app.withTypeProvider<ZodTypeProvider>()` at the top of every module plugin.
- Fastify's `declare module 'fastify'` augmentation is global. Keep a single
  augmentation (`container`) in `app.ts`. Do not add per-module augmentations.

## Sources

- Fastify, Encapsulation: https://fastify.dev/docs/latest/Reference/Encapsulation/
- Fastify, Decorators: https://fastify.dev/docs/latest/Reference/Decorators/
- Fastify, Plugins Guide: https://fastify.dev/docs/latest/Guides/Plugins-Guide/
- Fastify, TypeScript: https://fastify.dev/docs/latest/Reference/TypeScript/
- Cockburn, Hexagonal Architecture (driving vs driven adapters): https://alistair.cockburn.us/hexagonal-architecture/
