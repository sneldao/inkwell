// Static asset worker with one small, optional feedback endpoint.
// No personal data is required; responses are stored in Cloudflare D1.

const MAX_BODY = 16 * 1024;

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
  if (depth === null || reference === null) {
    return json({ detail: 'Missing flagged reading' }, 400);
  }
  const candidate = finite(body.flagged_candidate_gapi);
  const missing =
    Number.isInteger(body.missing_count) && body.missing_count >= 0
      ? body.missing_count
      : null;
  const elapsed = finite(body.elapsed_seconds);
  const created = new Date().toISOString();
  const result = await env.FEEDBACK_DB.prepare(
    `INSERT INTO review_responses (
      created_at, reviewer_id, role, well, assignment, condition, elapsed_seconds,
      choice, missing_count, flagged_depth_ft, flagged_reference_gapi,
      flagged_candidate_gapi, flagged_status, assistance, explanation, quote_permission
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      created,
      reviewerId,
      clean(body.role, 64) || 'prefer-not-to-say',
      well,
      clean(body.assignment, 128),
      clean(body.condition, 64) || 'hosted-inkwell',
      elapsed === null ? null : Math.max(0, Math.round(elapsed)),
      choice,
      missing,
      depth,
      reference,
      candidate,
      clean(body.flagged_status, 32),
      clean(body.assistance, 300) || 'none',
      clean(body.explanation, 2000),
      body.quote_permission === true ? 1 : 0
    )
    .run();
  return json(
    { ok: true, id: result.meta.last_row_id, created_at: created },
    201
  );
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
};
