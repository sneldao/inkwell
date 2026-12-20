import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = await readFile(path.join(root, 'deploy', 'worker.js'), 'utf8');
const schema = await readFile(path.join(root, 'deploy', 'schema.sql'), 'utf8');
const temp = await mkdtemp(path.join(tmpdir(), 'inkwell-worker-'));
const modulePath = path.join(temp, 'worker.mjs');
await writeFile(modulePath, source);
const worker = (await import(modulePath)).default;

class Statement {
  constructor(database, sql) {
    this.database = database;
    this.sql = sql;
    this.args = [];
  }
  bind(...args) {
    this.args = args;
    return this;
  }
  async first() {
    const row = this.database.db.prepare(this.sql).get(...this.args);
    return row ?? null;
  }
  async run() {
    const info = this.database.db.prepare(this.sql).run(...this.args);
    return {
      meta: {
        last_row_id: Number(info.lastInsertRowid),
        changes: Number(info.changes),
      },
    };
  }
}

class SqliteD1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec(schema);
  }
  prepare(sql) {
    return new Statement(this, sql);
  }
  exec(sql) {
    this.db.exec(sql);
  }
}

function env() {
  return {
    FEEDBACK_DB: new SqliteD1(),
    ASSETS: { fetch: async () => new Response('asset') },
  };
}

function payload(overrides = {}) {
  return {
    submission_id: 'web-test-1',
    attempt_id: 'attempt-test-1',
    reviewer_id: 'web-test',
    role: 'researcher',
    well: '4700100668',
    assignment: 'A=candidate_2,B=candidate_1',
    condition: 'hosted-inkwell',
    record_type: 'hosted-walkthrough',
    prior_exposure: 'no',
    choice: 'A',
    completed: true,
    missing_count: 188,
    missing_count_derived: true,
    flagged_depth_ft: 100,
    flagged_reference_gapi: 60.42,
    flagged_candidate_gapi: null,
    flagged_status: 'missing',
    evidence_sufficiency: 'yes-presented',
    evidence_missing: '',
    assistance: 'none',
    explanation: 'test',
    quote_permission: false,
    elapsed_seconds: 42,
    coverage_judgment: 'no',
    ...overrides,
  };
}

async function post(body, database) {
  const request = new Request('https://example.test/api/review-feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const response = await worker.fetch(request, database);
  return { status: response.status, data: await response.json() };
}

test('valid submission stores fields and is idempotent by submission_id', async () => {
  const database = env();
  const first = await post(payload(), database);
  assert.equal(first.status, 201);
  assert.equal(first.data.id, 1);
  const row = database.FEEDBACK_DB.db
    .prepare('SELECT * FROM review_responses WHERE id = 1')
    .get();
  assert.equal(row.evidence_sufficiency, 'yes-presented');
  assert.equal(row.prior_exposure, 'no');
  assert.equal(row.missing_count_derived, 1);
  assert.equal(row.completed, 1);
  assert.equal(row.quote_permission, 0);
  assert.equal(row.attempt_id, 'attempt-test-1');
  assert.equal(row.coverage_judgment, 'no');

  const retry = await post(payload(), database);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.duplicate, true);
  assert.equal(retry.data.id, 1);
  const count = database.FEEDBACK_DB.db
    .prepare('SELECT COUNT(*) AS n FROM review_responses')
    .get().n;
  assert.equal(count, 1);
});

test('changed consent or feedback with a new submission_id is stored explicitly', async () => {
  const database = env();
  await post(payload(), database);
  const updated = await post(
    payload({
      submission_id: 'web-test-2',
      quote_permission: true,
      evidence_sufficiency: 'yes-additional',
      evidence_missing: 'Need calibration details',
      explanation: 'updated feedback',
    }),
    database
  );
  assert.equal(updated.status, 201);
  const rows = database.FEEDBACK_DB.db
    .prepare('SELECT * FROM review_responses ORDER BY id')
    .all();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].quote_permission, 1);
  assert.equal(rows[1].evidence_sufficiency, 'yes-additional');
  assert.equal(rows[1].evidence_missing, 'Need calibration details');
});

test('abstention is accepted without fabricated measurements and validated', async () => {
  const database = env();
  const abstain = await post(
    payload({
      submission_id: 'web-abstain',
      reviewer_id: 'web-abstain',
      choice: 'uncertain',
      flagged_depth_ft: null,
      flagged_reference_gapi: null,
      flagged_candidate_gapi: null,
      flagged_status: 'abstained',
      evidence_sufficiency: 'not-applicable',
    }),
    database
  );
  assert.equal(abstain.status, 201);
  const row = database.FEEDBACK_DB.db
    .prepare('SELECT * FROM review_responses WHERE reviewer_id = ?')
    .get('web-abstain');
  assert.equal(row.flagged_status, 'abstained');
  assert.equal(row.flagged_depth_ft, null);

  const invalid = await post(
    payload({
      submission_id: 'web-abstain-2',
      reviewer_id: 'web-abstain-2',
      choice: 'uncertain',
    }),
    database
  );
  assert.equal(invalid.status, 400);
});

test('missing evidence sufficiency and prior exposure are stored as null, not defaults', async () => {
  const database = env();
  const result = await post(
    payload({
      submission_id: 'web-null',
      reviewer_id: 'web-null',
      evidence_sufficiency: undefined,
      prior_exposure: undefined,
    }),
    database
  );
  assert.equal(result.status, 201);
  const row = database.FEEDBACK_DB.db
    .prepare('SELECT * FROM review_responses WHERE reviewer_id = ?')
    .get('web-null');
  assert.equal(row.evidence_sufficiency, null);
  assert.equal(row.prior_exposure, null);
  assert.equal(row.attempt_id, 'attempt-test-1');
  assert.equal(row.coverage_judgment, 'no');
});

test('per-reviewer rate limit applies', async () => {
  const database = env();
  for (let i = 0; i < 3; i++) {
    const result = await post(
      payload({
        submission_id: `web-rl-${i}`,
        reviewer_id: 'web-rl',
        explanation: `rate test ${i}`,
      }),
      database
    );
    assert.equal(result.status, 201);
  }
  const blocked = await post(
    payload({ submission_id: 'web-rl-3', reviewer_id: 'web-rl', explanation: 'fourth' }),
    database
  );
  assert.equal(blocked.status, 429);
});

test('scheduled retention uses SQLite 180-day cutoff on both sides', async () => {
  const database = env();
  const insert = database.FEEDBACK_DB.db.prepare(
    `INSERT INTO review_responses (
      created_at, reviewer_id, role, well, assignment, condition, choice,
      submission_id
    ) VALUES (?, ?, 'researcher', '4700100668', 'A=candidate_2', 'hosted-inkwell', 'A', ?)`
  );
  // 179 days old: inside retention.
  insert.run(
    database.FEEDBACK_DB.db
      .prepare("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now','-179 days') AS t")
      .get().t,
    'keep',
    'keep'
  );
  // 180 days + 1 hour old: just past the cutoff.
  insert.run(
    database.FEEDBACK_DB.db
      .prepare(
        "SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now','-180 days','-1 hour') AS t"
      )
      .get().t,
    'drop-edge',
    'drop-edge'
  );
  // 181 days old: outside retention.
  insert.run(
    database.FEEDBACK_DB.db
      .prepare("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now','-181 days') AS t")
      .get().t,
    'drop-old',
    'drop-old'
  );
  await worker.scheduled({}, database);
  const remaining = database.FEEDBACK_DB.db
    .prepare('SELECT reviewer_id FROM review_responses')
    .all()
    .map(row => row.reviewer_id);
  assert.deepEqual(remaining, ['keep']);
});
