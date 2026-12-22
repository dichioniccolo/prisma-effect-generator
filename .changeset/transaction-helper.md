---
"prisma-generator-effect": patch
---

Generate the transaction logic once instead of repeating it in every
transaction method. The generated file is smaller; its behavior does not
change.
