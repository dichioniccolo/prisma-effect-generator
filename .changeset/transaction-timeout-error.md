---
"prisma-generator-effect": minor
---

Map Prisma's transaction API error (P2028) to the new
`PrismaTransactionTimeoutError` instead of a defect. Prisma reports it when a
transaction exceeds `timeout`, cannot start within `maxWait`, or is used after
it closed. `Effect.catchTag` and `Effect.retry` now see it.

The error is part of every operation's error type, so code that handles
`PrismaError` exhaustively needs a case for it. Custom error modules are not
affected: their mapper already receives P2028.
