# Zod at the boundaries

> "Parse, don't validate" (Alexis King). Parse untrusted data once, at the edge,
> into a type that proves it is valid. Pass that type inward. "Push the burden of
> proof upward as far as possible, but no further."

Zod belongs to the **edges** of the onion. The domain receives values that are
already typed and never re-checks them. For the Zod API see a dedicated Zod skill or
the Zod docs.

**Version:** check which major version the project uses (`package.json`, and what
`import { z } from 'zod'` resolves to). zod.dev documents Zod 4; for Zod 3 APIs cite
https://v3.zod.dev. Zod 4-only APIs such as `z.email()` and `z.strictObject()` are
not available in v3.

## The edges

| Edge | Where it is parsed | Schema lives in |
|---|---|---|
| HTTP params / query / body | route `schema: { params, querystring, body }` through `fastify-type-provider-zod` | `<shared contracts>`, `modules/_shared/schemas.ts` |
| Environment | the config module (e.g. `platform/config.ts`, `EnvSchema.parse(env)`) once at boot | the config module |
| LLM structured output | the structured-output helper (parse, optionally repair and retry) | the contract passed as the expected schema |
| Third-party API, git, CLI output | inside the adapter (`src/adapters/<system>`), mapped to `<shared contracts>` types | adapter code / shared |
| User-written JSON in the DB | the repository or mapper, when a `jsonb` column holds user data (`X.safeParse` with a fallback) | shared |
| Secrets / config files on disk | the adapter that reads them | adapter |

Everything to the right of these points is typed: services, domain functions and
repository ports take `z.infer<typeof X>` types or domain types, not `unknown`.

## Rules

1. **One parse per edge.** No `Schema.parse()` in a service or domain function on data
   that was already parsed. If the type says it is valid, it is.
2. **Route schemas, not handler parses.** Declare schemas on the route; do not call
   `X.parse(req.body)` in the handler.
3. **Contracts are not domain models.** `<shared contracts>` schemas describe the wire.
   Reusing their *types* inside the domain is fine when they match exactly (a
   `Severity` enum). When the domain needs a different shape, define a domain type and
   map at the route or the repository.
4. **`jsonb` is an edge.** Data read from a `jsonb` column was written by an older
   version or a user, so parse it with `safeParse` in the repository and fall back to
   a default. Do not trust it with a cast.
5. **Do not re-parse DB rows from typed columns.** A row that fails a schema means
   the schema has drifted, not that the client sent bad input. Fix the schema or the
   migration instead.
6. **No `as` casts on untrusted data.** A cast asserts and checks nothing at runtime.
7. **Unknown keys are stripped by default** in object schemas. Use `.strict()` on a
   request body when an unknown key should be rejected instead (for example, to catch
   misspelled settings).

## Branded IDs (optional)

When two ids of the same primitive type are easy to swap (`orderId` vs `customerId`,
both `string`), brand them at the edge:

```ts
import { z } from 'zod';
export const OrderId = z.string().uuid().brand<'OrderId'>();
export type OrderId = z.infer<typeof OrderId>;    // string & z.BRAND<'OrderId'>

// route: params: z.object({ id: OrderId }) → req.params.id is OrderId
// port:  findLatestInvoices(workspaceId: string, orderId: OrderId)
```

- `.brand()` is compile-time only. It changes nothing in `.parse()` at runtime.
- Use it only where a mix-up is plausible and costly. Do not brand every string.
- Repositories return branded ids by casting in the mapper (`row.id as OrderId`). The
  database is a trusted source for its own primary keys.

## Sources

- Alexis King, Parse, don't validate: https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/
- Zod 3 docs: https://v3.zod.dev
- Zod 4 docs: https://zod.dev/api
- Runtime validation in TypeScript: where Zod ends and the type system begins *(not opened)*: https://dev.to/gabrielanhaia/runtime-validation-in-typescript-where-zod-ends-and-the-type-system-begins-4e9e
