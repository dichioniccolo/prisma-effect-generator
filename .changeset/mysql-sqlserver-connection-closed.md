---
"prisma-generator-effect": patch
---

Map more connection failures on MySQL and SQL Server to `PrismaConnectionError`
instead of a defect: a connection closed by the server, in raw queries, model
operations and transactions, a full connection pool, and an unreachable server.
