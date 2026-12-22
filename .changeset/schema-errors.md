---
"prisma-generator-effect": minor
---

Generate the built-in errors with `Schema.TaggedError` instead of
`Data.TaggedError`, so they can be encoded and used as error schemas. In JSON,
`cause` keeps only `message`, `code` and `clientVersion`.

Every error now has a `code`. `PrismaUniqueConstraintError` also has `fields`,
the Prisma fields of the violated constraint, and `index`, its database name
when the driver adapter reports it.

Existing code keeps working: the constructors take the same arguments, `cause`
is not checked at runtime, and the new properties are optional when building an
error. Custom error modules are not affected.
