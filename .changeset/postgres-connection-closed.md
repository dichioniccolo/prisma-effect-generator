---
"prisma-generator-effect": patch
---

Map connections closed by a Postgres server to `PrismaConnectionError` instead
of a defect, so `Effect.catchTag` and `Effect.retry` see them. This happens when
the server restarts or an administrator ends the session, and applies to raw
queries, model operations and transactions.
