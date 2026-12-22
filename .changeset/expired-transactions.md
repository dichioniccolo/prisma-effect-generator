---
"prisma-generator-effect": patch
---

Map Prisma's transaction API error (P2028) to `PrismaConnectionError` instead
of a defect, so `Effect.catchTag` and `Effect.retry` see it. Prisma reports it
when a transaction exceeds `timeout`, cannot start within `maxWait`, or is used
after it closed. The error types of the operations do not change.
