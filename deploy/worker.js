// Static asset worker with one small, optional feedback endpoint.
// No personal data is required; responses are stored in Cloudflare D1.
// Retention: rows older than 180 days are deleted by the daily scheduled task.
// Submissions are idempotent by submission_id; per-reviewer and global rate limits apply.

const MAX_BODY = 16 * 1024;
const RETENTION_DAYS = 180;
const REVIEWER_LIMIT = 3; // per 10 minutes
const GLOBAL_LIMIT = 60; // per minute

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sqliteTime(minutesAgo) {
  return `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${minutesAgo} minutes')`;
}

async function saveFeedback(request, env) {
  if (request.method !== 'POST') return json({ detail: 'Method not allowed' }, 405);
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return json({ detail: 'Expected application/json' }, 415);
  }
  const declared = Number(request.headers.get('content-length') || '0');
  if (declared > MAX_BODY) return json({ detail: 'Payload too large' }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ detail: 'Payload too large' }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ detail: 'Invalid JSON' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ detail: 'Invalid payload' }, 400);
  }
  const reviewerId = clean(body.reviewer_id, 64);
  if (!reviewerId) return json({ detail: 'Missing reviewer_id' }, 400);
  const well = clean(body.well, 32);
  if (!/^\d{10}$/.test(well)) return json({ detail: 'Invalid well' }, 400);
  const choice = body.choice;
  if (!['A', 'B', 'uncertain'].includes(choice)) {
    return json({ detail: 'Invalid choice' }, 400);
  }
  const depth = finite(body.flagged_depth_ft);
  const reference = finite(body.flagged_reference_gapi);
  if (choice !== 'uncertain' && (depth === null || reference === null)) {
    return json({ detail: 'Missing flagged reading' }, 400);
  }
  if (choice === 'uncertain' && (depth !== null || reference !== null)) {
    return json({ detail: 'Abstention must not include a flagged reading' }, 400);
  }
  const candidate = finite(body.flagged_candidate_gapi);
  const missing =
    Number.isInteger(body.missing_count) && body.missing_count >= 0
      ? body.missing_count
      : null;
  const elapsed = finite(body.elapsed_seconds);
  const completed =
    typeof body.completed === 'boolean'
      ? body.completed
        ? 1
        : 0
      : elapsed !== null && elapsed <= 300
        ? 1
        : 0;
  const role = clean(body.role, 64) || 'prefer-not-to-say';
  const assignment = clean(body.assignment, 128);
  const condition = clean(body.condition, 64) || 'hosted-inkwell';
  const submissionId = clean(body.submission_id, 128);
  if (!submissionId) return json({ detail: 'Missing submission_id' }, 400);
  const attemptId = clean(body.attempt_id, 128) || null;
  const judgmentRaw = clean(body.coverage_judgment, 16);
  const coverageJudgment = ['yes', 'no', 'unsure'].includes(judgmentRaw)
    ? judgmentRaw
    : null;
  const recordType = clean(body.record_type, 64) || 'hosted-walkthrough';
  const priorRaw = clean(body.prior_exposure, 32);
  const priorExposure = ['no', 'yes', 'unsure'].includes(priorRaw) ? priorRaw : null;
  const sufficiencyRaw = clean(body.evidence_sufficiency, 64);
  const sufficiency = [
    'yes-presented',
    'yes-additional',
    'no',
    'not-applicable',
  ].includes(sufficiencyRaw)
    ? sufficiencyRaw
    : null;
  const evidenceMissing = clean(body.evidence_missing, 2000);
  const assistance = clean(body.assistance, 300) || 'none';
  const explanation = clean(body.explanation, 2000);
  const status =
    choice === 'uncertain' ? 'abstained' : clean(body.flagged_status, 32);

  const existing = await env.FEEDBACK_DB.prepare(
    'SELECT id, created_at FROM review_responses WHERE submission_id = ?'
  )
    .bind(submissionId)
    .first();
  if (existing) {
    return json({
      ok: true,
      id: existing.id,
      created_at: existing.created_at,
      duplicate: true,
    });
  }

  const recentReviewer = await env.FEEDBACK_DB.prepare(
    `SELECT COUNT(*) AS n FROM review_responses
     WHERE reviewer_id = ? AND created_at >= ${sqliteTime(10)}`
  )
    .bind(reviewerId)
    .first();
  if ((recentReviewer?.n ?? 0) >= REVIEWER_LIMIT) {
    return json({ detail: 'Too many submissions; try again later.' }, 429);
  }
  const recentGlobal = await env.FEEDBACK_DB.prepare(
    `SELECT COUNT(*) AS n FROM review_responses
     WHERE created_at >= ${sqliteTime(1)}`
  ).first();
  if ((recentGlobal?.n ?? 0) >= GLOBAL_LIMIT) {
    return json({ detail: 'Feedback is temporarily busy; try again shortly.' }, 429);
  }

  const created = new Date().toISOString();
  const result = await env.FEEDBACK_DB.prepare(
    `INSERT INTO review_responses (
      created_at, reviewer_id, role, well, assignment, condition, record_type,
      prior_exposure, elapsed_seconds, completed, choice, missing_count,
      missing_count_derived, flagged_depth_ft, flagged_reference_gapi,
      flagged_candidate_gapi, flagged_status, evidence_sufficiency,
      evidence_missing, assistance, explanation, quote_permission, submission_id,
      attempt_id, coverage_judgment
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      created,
      reviewerId,
      role,
      well,
      assignment,
      condition,
      recordType,
      priorExposure,
      elapsed === null ? null : Math.max(0, Math.round(elapsed)),
      completed,
      choice,
      missing,
      depth,
      reference,
      candidate,
      status,
      sufficiency,
      evidenceMissing,
      assistance,
      explanation,
      body.quote_permission === true ? 1 : 0,
      submissionId,
      attemptId,
      coverageJudgment
    )
    .run();
  return json({ ok: true, id: result.meta.last_row_id, created_at: created }, 201);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/review-feedback') {
      return saveFeedback(request, env);
    }
    if (url.pathname.startsWith('/api/')) {
      return json({ detail: 'Not found' }, 404);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(_controller, env) {
    const cutoff = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${RETENTION_DAYS} days')`;
    await env.FEEDBACK_DB.prepare(
      `DELETE FROM review_responses WHERE created_at < ${cutoff}`
    ).run();
  },
};
