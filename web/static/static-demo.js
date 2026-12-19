'use strict';

// Hosted demonstration shim: replays precomputed public audit responses.
// No scoring runs in the browser and no live model or upload endpoint exists.
(() => {
  window.INKWELL_DEMO = true;
  const nativeFetch = window.fetch.bind(window);
  const scanCache = {};
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  async function loadJson(url) {
    const res = await nativeFetch(url);
    if (!res.ok) throw new Error(`Missing static audit data: ${url}`);
    return res.json();
  }

  async function withScan(taskId, report) {
    if (report.scan) return report;
    if (!scanCache[taskId]) {
      scanCache[taskId] = await loadJson(
        `/data/scans/${encodeURIComponent(taskId)}.json`
      );
    }
    return { ...report, scan: scanCache[taskId] };
  }

  async function auditFor(taskId, key) {
    const report = await loadJson(
      `/data/audit/${encodeURIComponent(taskId)}/${encodeURIComponent(key)}.json`
    );
    return withScan(taskId, report);
  }

  window.fetch = async (input, init = {}) => {
    const rawUrl = typeof input === 'string' ? input : input.url;
    const url = new URL(rawUrl, window.location.origin);
    const path = url.pathname;
    const taskId = url.searchParams.get('task_id') || 'wvges-4700101200-gr';
    const method = (init.method || 'GET').toUpperCase();

    if (path === '/api/audit' && method === 'POST') {
      const body = init.body ? await new Response(init.body).text() : '';
      let stem = null;
      if (body.includes('Inkwell grid-filtered demo baseline')) stem = 'grid-filtered';
      else if (body.includes('Inkwell rightmost-ink demo baseline')) stem = 'scan-only';
      if (!stem) {
        return json(
          {
            detail:
              'This hosted demo replays precomputed public examples. ' +
              'Run the full app from the repository to score an upload.',
          },
          422
        );
      }
      return json(await auditFor(taskId, stem));
    }

    const caseMatch = path.match(/^\/api\/audit\/([a-z]+)$/);
    if (caseMatch) return json(await auditFor(taskId, caseMatch[1]));

    if (path.startsWith('/api/')) {
      return json(
        { detail: 'Not available in the hosted static replay.' },
        404
      );
    }
    return nativeFetch(input, init);
  };
})();
