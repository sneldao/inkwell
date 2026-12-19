# D1 schema migrations

`schema.sql` is the current schema for a fresh database (schema version 2).

For an existing database created from commit `b633afa` (which used `dedupe_key`
for content-hash idempotency), apply the non-destructive migration instead of
recreating the table:

```bash
wrangler d1 execute inkwell-feedback --remote --file=deploy/migrations/001_submission_id.sql
```

The migration renames `dedupe_key` to `submission_id` (preserving existing rows),
drops the old unique index, and creates the new unique index. Existing rows keep
their content hash as `submission_id`; new submissions use the client-provided
per-submission identifier. For earlier schemas before `b633afa`, create a fresh
database from `schema.sql`.
