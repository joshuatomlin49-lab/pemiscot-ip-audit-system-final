const app = {
  options: {},
  signedIn: false
};

const login = document.getElementById('login');
const site = document.getElementById('app');

document.getElementById('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const status = form.querySelector('.status');
  const button = form.querySelector('button');
  button.disabled = true;
  status.className = 'status';
  status.textContent = 'Opening...';

  try {
    await api('/api/login', {
      method: 'POST',
      body: { passcode: form.passcode.value }
    });
    await loadApp();
  } catch (error) {
    status.className = 'status error';
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

const pageMeta = {
  dashboard: ['Command Center', 'Daily infection prevention overview and priority follow-up.'],
  handHygiene: ['Hand Hygiene Audit', 'Observe, coach, and trend hand hygiene compliance.'],
  culture: ['Culture Follow-Up', 'Track positive culture review, notifications, and deadlines.'],
  icRound: ['IC Rounds', 'Document monthly infection control rounds and corrective actions.'],
  environmental: ['Environmental Rounds', 'Update quarterly environmental audit status by department.'],
  reports: ['Reports & Export', 'Download audit data for committee review and follow-up.']
};

document.querySelectorAll('.nav-item').forEach(button => {
  button.addEventListener('click', () => showTab(button.dataset.tab));
});

bindForm('handHygieneForm', '/api/hand-hygiene');
bindForm('cultureForm', '/api/culture');
bindForm('icRoundForm', '/api/ic-round');
bindForm('environmentalForm', '/api/environmental-round');

loadApp().catch(() => {
  login.classList.remove('hidden');
  site.classList.add('hidden');
});

async function loadApp() {
  app.options = await api('/api/options');
  hydrateSelects();
  const dashboard = await api('/api/dashboard');
  renderDashboard(dashboard);
  login.classList.add('hidden');
  site.classList.remove('hidden');
}

function bindForm(id, endpoint) {
  document.getElementById(id).addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = form.querySelector('.status');
    const button = form.querySelector('button[type="submit"]');
    const body = Object.fromEntries(new FormData(form).entries());

    button.disabled = true;
    status.className = 'status';
    status.textContent = 'Saving...';

    try {
      const dashboard = await api(endpoint, { method: 'POST', body });
      form.reset();
      hydrateSelects();
      renderDashboard(dashboard);
      status.className = 'status ok';
      status.textContent = 'Saved.';
      showTab('dashboard');
      setTimeout(() => { status.textContent = ''; }, 2200);
    } catch (error) {
      status.className = 'status error';
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

function hydrateSelects() {
  document.querySelectorAll('[data-options]').forEach(select => {
    const key = select.dataset.options;
    const selected = select.value;
    select.innerHTML = '';
    (app.options[key] || []).forEach(value => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    });
    if (selected) {
      select.value = selected;
    }
    const defaultKey = select.dataset.default;
    if (defaultKey && app.options.defaults && app.options.defaults[defaultKey]) {
      select.value = app.options.defaults[defaultKey];
    }
  });
}

function showTab(tabName) {
  document.querySelectorAll('.nav-item').forEach(button => {
    button.classList.toggle('active', button.dataset.tab === tabName);
  });
  document.querySelectorAll('.content').forEach(section => {
    section.classList.toggle('active', section.id === tabName);
  });
  const meta = pageMeta[tabName] || pageMeta.dashboard;
  document.getElementById('pageTitle').textContent = meta[0];
  document.getElementById('pageSubtitle').textContent = meta[1];
}

function renderDashboard(data) {
  document.getElementById('hhDetail').textContent =
    `${data.handHygiene.performed} performed / ${data.handHygiene.missed} missed; ${data.handHygiene.coaching} coached`;
  document.getElementById('hhRate').textContent = data.handHygiene.complianceLabel;

  document.getElementById('cultureOutstanding').textContent = data.cultures.outstanding;
  document.getElementById('cultureDetail').textContent =
    `${data.cultures.overdue} overdue / ${data.cultures.reportableConcerns} reportable`;

  document.getElementById('roundProgress').textContent =
    `${data.icRounds.completed} / ${data.icRounds.goal}`;
  document.getElementById('roundDetail').textContent =
    `${data.icRounds.month}; environmental ${data.environmental.completed} / ${data.environmental.goal} for ${data.environmental.quarter}`;

  document.getElementById('priorityCount').textContent = (data.attention || []).length;
  renderAttention(data.attention || []);
  renderRecent(data.recent || []);
}

function renderAttention(items) {
  const list = document.getElementById('attentionList');
  list.innerHTML = '';

  if (!items.length) {
    list.innerHTML = '<div class="work-item"><span class="badge">Clear</span><div><strong>No open priority items</strong><span>High-risk and follow-up items will appear here.</span></div></div>';
    return;
  }

  items.forEach(item => {
    const row = document.createElement('div');
    const priorityClass = item.priority === 'High' ? 'high' : 'medium';
    row.className = 'work-item';
    row.innerHTML = `
      <span class="badge ${priorityClass}">${escapeHtml(item.priority)}</span>
      <div>
        <strong>${escapeHtml(item.section)}: ${escapeHtml(item.title)}</strong>
        <span>${escapeHtml(item.detail)}</span>
        <span>${item.owner ? `Owner: ${escapeHtml(item.owner)}` : 'Owner not assigned'}</span>
      </div>
      <span>${item.dueDate ? escapeHtml(item.dueDate) : 'No due date'}</span>
    `;
    list.appendChild(row);
  });
}

function renderRecent(items) {
  const list = document.getElementById('recentList');
  list.innerHTML = '';

  if (!items.length) {
    list.innerHTML = '<div class="recent-item"><strong>No entries yet</strong><span>New activity will show here.</span></div>';
    return;
  }

  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'recent-item';
    row.innerHTML = `
      <strong>${escapeHtml(item.type)}: ${escapeHtml(item.title || 'Untitled')}</strong>
      <span>${escapeHtml(item.detail || '')}</span>
      <span>${formatDate(item.date)}</span>
    `;
    list.appendChild(row);
  });
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Request failed.');
  }
  return data;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[character]);
}
