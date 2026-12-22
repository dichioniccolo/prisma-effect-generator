# prisma-generator-effect

A Prisma generator that emits an Effect-based client: a `Prisma` service,
layers, typed errors and transactions that carry the transactional client
through `Context`. The generator itself also runs on Effect.

Node (see `.nvmrc`) and pnpm, pinned by `packageManager` in the root and
in each `tests/*/package.json`; bump them together. Effect v4 (`effect`,
`@effect/platform-node`, `@effect/vitest`), all on the same stable version.

## Commands

- Build: `pnpm build` (writes `dist/`, which is not tracked).
- Type check: `pnpm check` (sources, then unit tests and scripts).
- Unit tests: `pnpm test:unit`; target files with `pnpm test:unit <path>`.
- Full suite: `pnpm test`. Runs the unit tests, then each project under
  `tests/*/` through `prisma generate`, a strict `tsc` of the generated code
  and its own vitest run. Pick suites with `pnpm test --suite <name>`.
- Release notes: add a changeset (`pnpm changeset`).

## Layout

- `src/index.ts`: the edge. The only file that knows about
  `generatorHandler` and Node. It provides the live layers, runs the Effect
  and turns expected failures into the message Prisma prints.
- `src/generate.ts`: orchestration of one `prisma generate`.
- `src/options.ts`: the `generator` block decoded with `Schema`.
- `src/errors.ts`: `Schema.TaggedError` failures and their user-facing
  messages.
- `src/output.ts`: the `OutputWriter` service, the only code that writes to
  disk. Generated files are written as rendered; nothing formats them.
- `src/constraints.ts`: names of the unique constraints and renamed columns,
  derived from the DMMF.
- `src/templates.ts`: the pure templating. Strings in, strings out; data
  types like `Option` are fine, effects are not.
- `tests/unit/`: unit tests, with an in-memory `FileSystem` and file
  snapshots of the rendered service.
- `tests/<suite>/`: integration projects, each with its own lockfile. They use
  SQLite, except `postgres`, `mysql` and `sqlserver`, which start a real server
  in Docker through `tests/support/databaseServer.ts`. Docker must be running.

## Invariants

- The generated code is the product. Any change to it must show up in
  `tests/unit/__snapshots__/` and be deliberate. Never update snapshots just
  to make a test pass.
- Prisma speaks JSON-RPC over the generator's stderr and parses every line
  written there. Logs stay plain logfmt on stderr, never JSON.
- Nothing in `src/` imports `node:*`. Code reaches the platform through
  `FileSystem` and `Path`; only `src/index.ts` provides the Node layers.
  The generator spawns no child processes.

## Effect Agent Setup

Agent rules, skills, and docs for Effect v4, using
plain `effect/Schema` and `Context.Service` (no helper packages).

- Effect-first code laws: `.claude/skills/effect-first-development/SKILL.md`
  (full standard: `standards/effect-first-development.md`, `standards/effect-laws-v1.md`).
- Schema work: `.claude/skills/schema-first-development/SKILL.md`
  (session template: `standards/schema-first-development-prompt.md`).
- Patterns: `.patterns/` (error handling, testing, module organization, JSDoc, library dev).
- Agents in `.claude/agents/`: effect-first-developer, schema-first-developer,
  code-patterns-strategist, crispener, jsdoc-annotation-specialist,
  modularization-analyst, architecture-guardian.
- Idea → work pipeline: `/explore` skill with `explorations/` packets that
  graduate into `goals/` packets; `/reflect` writes goal closeout reflections.

### Code Laws

- Use schema-first domain models; prefer typed errors and tagged unions.
- Prefer effect helper modules (`String`, `Equal`, ...) over native helpers;
  keep root `effect` imports for core combinators.
- Prefer match helpers over conditional chains; prefer service composition
  over global state; keep service boundaries explicit.
- Prefer the tersest equivalent helper form when behavior is unchanged.
- Before recreating a helper, schema, or service, search existing source first.

### Touch → Skill

| Touch | Load |
| --- | --- |
| Domain models / schemas | schema-first-development skill |
| Effect service / Layer | effect-first-development skill |
| Shrinking helper walls into schemas | crispen skill |
| JSDoc on exports | `.patterns/jsdoc-documentation.md`, jsdoc-annotation-specialist skill |
| Fuzzy idea / new initiative | explore skill |
| Stress-testing a plan | grilling skill (`grill-me`) |
| Closing an initiative | quality-review-fix-loop skill, then reflect |
| Human-facing prose (docs, PRs, commits) | unslop skill |
| A bug or regression | diagnosing-bugs skill |

### Effect reference source

Validate Effect v4 APIs against real source, not training-data priors. Run
`bash scripts/setup-effect-ref.sh` once to link `.repos/effect` (gitignored).
The checkout tracks Effect's main branch; when it disagrees with the pinned
version, the types in `node_modules/effect` win.

### Verification

- Type check: `pnpm check`.
- Tests: `pnpm test:unit` while iterating, `pnpm test` before handing work
  back.
