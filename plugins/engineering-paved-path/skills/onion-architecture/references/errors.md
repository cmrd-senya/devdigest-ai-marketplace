# Errors across the rings

## The taxonomy

`src/platform/errors.ts` (or the project's equivalent) holds
`AppError(code, message, statusCode, details)` and its subclasses, typically
`NotFoundError` (404), `ValidationError` (422), `ConflictError` (409),
`ExternalServiceError` (502) and `ConfigError` (500). The file has no framework
imports, so **every ring may import it**, including `domain/` (rule
`domain-is-pure` allows it).

`app.ts` installs one error handler that turns any `AppError` into the envelope the
client parses, for example `{ error: { code, message, details } }`. Zod validation
errors (from route schemas or a stray `.parse`) become a 422 `validation_error`;
anything else becomes a 500.

## Rules per ring

| Ring | Does | Does not |
|---|---|---|
| Domain | Throws a domain error class that extends an `AppError` subclass (`class RunAlreadyFinished extends AppError { constructor() { super('run_already_finished', 'Run already finished', 409) } }`) or returns a result for expected outcomes | import Fastify; know about `reply` |
| Application | Throws `NotFoundError` when a port returns nothing; lets domain errors through; wraps a failed external call in `ExternalServiceError` only when the caller needs a different code | catch and swallow; build an error body |
| Infrastructure | Translates driver and SDK errors that have a business meaning, such as a unique violation (Postgres `23505`) becoming a `ValidationError` or `ConflictError`. Lets other errors propagate. | leak `postgres`/Drizzle error types upward as part of a port's contract |
| Presentation | Nothing: errors bubble to the handler in `app.ts` | `reply.code(…).send({ error })`; try/catch around a use case to reshape errors |

A status code lives on the error class, which is a small, accepted bit of HTTP
knowledge inside `AppError`. Domain and application code choose the **class**, not
the number.

## Specific cases

- **Drizzle rollback.** `tx.rollback()` throws a `DrizzleError` ("Rollback"). Use cases
  never call it; they throw an `AppError` inside `uow.run()`, which rolls back and
  rethrows the same `AppError`. See [drizzle.md](drizzle.md).
- **Best-effort calls.** Some ports are best-effort by contract (an optional index or
  cache returns empty results instead of throwing when it has no data). The port's
  contract says so, and callers treat empty as normal.
- **Background runs.** An error inside a background job does not reach HTTP. The use
  case records it on the run (for example `status='failed'` plus an `error` message)
  and publishes a run event.
- **Secrets in messages.** An SDK error can echo back an API key or token. Redact it
  in the use case before the message leaves (for example in a "test connection"
  endpoint).

## Sources

- Uncle Bob, The Clean Architecture (data crossing boundaries is simple structures): https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html
- Lazar Nikolov (Sentry), Atomic Repositories (map the Drizzle rollback error to a domain error): https://blog.sentry.io/atomic-repositories-in-clean-architecture-and-typescript
