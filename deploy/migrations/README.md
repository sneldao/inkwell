# D1 schema migrations

`schema.sql` is the current schema for a fresh database (schema version 4:
`submission_id NOT NULL`, nullable `attempt_id` and `coverage_judgment`).

## From commit `b633afa` (nullable `dedupe_key`)

Apply both migrations in order. They are non-destructive: existing rows keep
their content hash as `submission_id`, and legacy NULL rows receive
`legacy-<id>`. The rebuilt table has the same NOT NULL constraint as a fresh
database.

```bash
wrangler d1 execute inkwell-feedback --remote --file=deploy/migrations/001_submission_id.sql
wrangler d1 execute inkwell-feedback --remote --file=deploy/migrations/002_attempt_id.sql
wrangler d1 execute inkwell-feedback --remote --file=deploy/migrations/003_coverage_judgment.sql
```

## From commit `e460b27` (`submission_id`, no `attempt_id`)

Apply migrations 002 and 003:

```bash
wrangler d1 execute inkwell-feedback --remote --file=deploy/migrations/002_attempt_id.sql
wrangler d1 execute inkwell-feedback --remote --file=deploy/migrations/003_coverage_judgment.sql
```

## From commit `1f1038b` (`submission_id` + `attempt_id`)

Apply only migration 003:

```bash
wrangler d1 execute inkwell-feedback --remote --file=deploy/migrations/003_coverage_judgment.sql
```

For schemas older than `b633afa`, create a fresh database from `schema.sql`.
