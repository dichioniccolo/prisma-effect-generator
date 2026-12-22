---
"prisma-generator-effect": patch
---

Name the span around a transaction commit `txClient.$commit`. Most transaction
methods reported it as `txClient.$rollback`. The commit and rollback spans are
also no longer emitted when `enableTelemetry` is `"false"`.
