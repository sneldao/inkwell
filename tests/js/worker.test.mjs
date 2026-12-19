import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = await readFile(path.join(root, 'deploy', 'worker.js'), 'utf8');
const temp = await mkdtemp(path.join(tmpdir(), 'inkwell-worker-'));
const modulePath = path.join(temp, 'worker.mjs');
await writeFile(modulePath, source);
const worker = (await import(modulePath)).default;

class Statement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.args = [];
  }
  bind(...args) {
    this.args = args;
    return this;
  }
  first() {
    return this.db.first(this.sql, this.args);
  }
  run() {
    return this.db.run(this.sql, this.args);
  }
}

class FakeD1 {
  constructor() {
    this.rows = [];
    this.nextId = 1;
  }
  prepare(sql) {
    return new Statement(this, sql);
  }
  async first(sql, args) {
    if (sql.includes('WHERE submission_id = ?')) {
      const row = this.rows.find(item => item.submission_id === args[0]);
      return row ? { id: row.id, created_at: row.created_at } : null;
    }
    if (sql.includes('WHERE reviewer_id = ?')) {
      const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      return {
        n: this.rows.filter(
          row => row.reviewer_id === args[0] && row.created_at >= cutoff
        ).length,
      };
    }
    if (sql.includes('WHERE created_at >=')) {
      const cutoff = new Date(Date.now() - 60 * 1000).toISOString();
      return { n: this.rows.filter(row => row.created_at >= cutoff).length };
    }
    throw new Error(`Unhandled first query: ${sql}`);
  }
  async run(sql, args) {
    if (sql.startsWith('INSERT INTO review_responses')) {
      const columns = sql
        .slice(sql.indexOf('(') + 1, sql.indexOf(')'))
        .split(',')
        .map(item => item.trim());
      const valuesText = sql.slice(sql.lastIndexOf('(') + 1, sql.lastIndexOf(')'));
      const tokens = valuesText.split(',').map(item => item.trim());
      const row = { id: this.nextId++ };
      let argIndex = 0;
      columns.forEach((column, i) => {
        row[column] = tokens[i] === '?' ? args[argIndex++] : Number(tokens[i]);
      });
      this.rows.push(row);
      return { meta: { last_row_id: row.id } };
    }
    if (sql.startsWith('DELETE FROM review_responses WHERE created_at <')) {
      const cutoff = new Date(Date.now() - 181 * 24 * 3600 * 1000).toISOString();
      const before = this.rows.length;
      this.rows = this.rows.filter(row => row.created_at >= cutoff);
      return { meta: { changes: before - this.rows.length } };
    }
    throw new Error(`Unhandled run query: ${sql}`);
  }
}

function env() {
  return {
    FEEDBACK_DB: new FakeD1(),
    ASSETS: { fetch: async () => new Response('asset') },
  };
}

function payload(overrides = {}) {
  return {
    submission_id: 'web-test-1',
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
  const row = database.FEEDBACK_DB.rows[0];
  assert.equal(row.evidence_sufficiency, 'yes-presented');
  assert.equal(row.prior_exposure, 'no');
  assert.equal(row.missing_count_derived, 1);
  assert.equal(row.completed, 1);
  assert.equal(row.quote_permission, 0);

  const retry = await post(payload(), database);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.duplicate, true);
  assert.equal(retry.data.id, 1);
  assert.equal(database.FEEDBACK_DB.rows.length, 1);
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
  assert.equal(database.FEEDBACK_DB.rows.length, 2);
  const row = database.FEEDBACK_DB.rows[1];
  assert.equal(row.quote_permission, 1);
  assert.equal(row.evidence_sufficiency, 'yes-additional');
  assert.equal(row.evidence_missing, 'Need calibration details');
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
  assert.equal(database.FEEDBACK_DB.rows[0].flagged_status, 'abstained');
  assert.equal(database.FEEDBACK_DB.rows[0].flagged_depth_ft, null);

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
  assert.equal(database.FEEDBACK_DB.rows[0].evidence_sufficiency, null);
  assert.equal(database.FEEDBACK_DB.rows[0].prior_exposure, null);
});

test('per-reviewer rate limit applies and scheduled retention deletes old rows', async () => {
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

  database.FEEDBACK_DB.rows.push({
    id: 999,
    created_at: '2020-01-01T00:00:00.000Z',
    reviewer_id: 'old',
    submission_id: 'old',
  });
  await worker.scheduled({}, database);
  assert.equal(database.FEEDBACK_DB.rows.some(row => row.id === 999), false);
});
