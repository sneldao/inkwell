async function getJSON(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

function renderTasks(payload) {
  const el = document.querySelector('#tasks');
  if (!payload.tasks.length) {
    el.textContent = 'No tasks yet.';
    return;
  }
  el.innerHTML = payload.tasks.map(task => `
    <article class="card">
      <strong>${task.task_id}</strong>
      <span class="badge">${task.status}</span>
      <p>${task.curve} · ${task.depth_start_ft}–${task.depth_stop_ft} ft · ${task.quality_slice}</p>
      <p>${task.notes || ''}</p>
    </article>
  `).join('');
}

async function boot() {
  const [tasks, inventory] = await Promise.all([
    getJSON('/api/tasks'),
    getJSON('/api/inventory'),
  ]);
  renderTasks(tasks);
  document.querySelector('#inventory').textContent = JSON.stringify(inventory, null, 2);
}

document.querySelector('#smoke').addEventListener('click', async () => {
  const out = document.querySelector('#metrics');
  out.textContent = 'Scoring…';
  try {
    const result = await getJSON('/api/score/smoke', { method: 'POST' });
    out.textContent = JSON.stringify(result, null, 2);
  } catch (error) {
    out.textContent = String(error);
  }
});

boot().catch(error => {
  document.querySelector('#tasks').textContent = String(error);
});
