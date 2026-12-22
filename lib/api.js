const API = (process.env.NEXT_PUBLIC_AGENT_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');

const TOKEN_KEY = 'agent_control_token';

export function getToken() {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}

export async function api(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    const error = new Error(data?.error || data?.raw || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = data?.code || null;
    error.data = data;
    error.issues = data?.issues || data?.data?.issues || null;
    // A 401 means the session ended or the token expired. Clear it once and
    // send the operator back to sign in; the login endpoint itself is exempt
    // so a wrong password stays an inline error.
    if (response.status === 401 && path !== '/api/auth/login') {
      clearToken();
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.replace('/login');
      }
    }
    throw error;
  }
  return data;
}

/** Company control endpoints live under /api/company. */
export const company = {
  chairman: () => api('/api/chairman'),
  setChairmanPassword: (password) =>
    api('/api/chairman/password', { method: 'POST', body: { password } }),
  setChairmanEmail: (email) =>
    api('/api/chairman/email', { method: 'POST', body: { email } }),
  dashboard: () => api('/api/company/dashboard'),
  stats: (range = 'total') => api(`/api/company/stats?range=${encodeURIComponent(range)}`),
  people: (role) => api(`/api/company/people${role ? `?role=${encodeURIComponent(role)}` : ''}`),
  teams: () => api('/api/company/teams'),
  createTeam: (body) => api('/api/company/teams', { method: 'POST', body }),
  updateTeam: (id, body) => api(`/api/company/teams/${id}`, { method: 'PATCH', body }),
  hirePerson: (body) => api('/api/company/people', { method: 'POST', body }),
  transferPerson: (id, body) => api(`/api/company/people/${id}/transfer`, { method: 'POST', body }),
  leaders: () => api('/api/company/leaders'),
  updatePerson: (id, body) => api(`/api/company/people/${id}`, { method: 'PATCH', body }),
  setModelPolicy: (id, body) => api(`/api/company/people/${id}/model-policy`, { method: 'PATCH', body }),
  modelState: (id) => api(`/api/company/people/${id}/model-state`),
  modelEvaluations: (providerId = null) =>
    api(`/api/company/model-evaluations${providerId ? `?providerId=${encodeURIComponent(providerId)}` : ''}`),
  runModelEvaluation: (body = {}) => api('/api/company/model-evaluations/run', { method: 'POST', body }),
  modelAssignments: (query = '') => api(`/api/company/model-assignments${query}`),
  runModelAssignments: (body = {}) => api('/api/company/model-assignments/run', { method: 'POST', body }),
  modelFailures: (limit = 100) => api(`/api/company/model-failures?limit=${limit}`),
  research: () => api('/api/company/research'),
  blogAnalysis: () => api('/api/company/blog-analysis'),
  runBlogAnalysis: () => api('/api/company/blog-analysis/run', { method: 'POST' }),
  backfillBlogImages: () => api('/api/company/blogs/backfill-images', { method: 'POST', body: { limit: 5 } }),
  runResearch: () => api('/api/company/research/run', { method: 'POST' }),
  submitResearch: (body) => api('/api/company/research', { method: 'POST', body }),
  decideResearch: (id, decision, note = '') =>
    api(`/api/company/research/${encodeURIComponent(id)}/decide`, {
      method: 'POST',
      body: { decision, note, decidedBy: 'manager' },
    }),
  editorial: () => api('/api/company/editorial'),
  blogs: ({ status = 'all', search = '', sync = false } = {}) => {
    const query = new URLSearchParams();
    if (status && status !== 'all') query.set('status', status);
    if (search) query.set('search', search);
    if (sync) query.set('sync', '1');
    const suffix = query.toString();
    return api(`/api/company/blogs${suffix ? `?${suffix}` : ''}`);
  },
  syncBlogs: () => api('/api/company/blogs/sync', { method: 'POST' }),
  blogHistory: (id, limit = 40) =>
    api(`/api/company/blogs/${encodeURIComponent(id)}/history?limit=${limit}`),
  blogAction: (id, body) =>
    api(`/api/company/blogs/${encodeURIComponent(id)}/action`, { method: 'POST', body }),
  images: (limit = 100) => api(`/api/company/images?limit=${limit}`),
  requestImage: (body) => api('/api/company/images/request', { method: 'POST', body }),
  retryImage: (id) => api(`/api/company/images/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  tickImageQueue: () => api('/api/company/images/queue/tick', { method: 'POST' }),
  requeueImages: () => api('/api/company/images/requeue', { method: 'POST' }),
  testImage: (body) => api('/api/company/images/test', { method: 'POST', body }),
  imageProviders: () => api('/api/company/image-providers'),
  imageModels: () => api('/api/company/image-models'),
  createImageProvider: (body) => api('/api/company/image-providers', { method: 'POST', body }),
  updateImageProvider: (id, body) => api(`/api/company/image-providers/${id}`, { method: 'PATCH', body }),
  deleteImageProvider: (id) => api(`/api/company/image-providers/${id}`, { method: 'DELETE' }),
  reorderImageProviders: (ids) => api('/api/company/image-providers/reorder', { method: 'POST', body: { ids } }),
  addImageKey: (providerId, body) => api(`/api/company/image-providers/${providerId}/keys`, { method: 'POST', body }),
  deleteImageKey: (providerId, keyId) =>
    api(`/api/company/image-providers/${providerId}/keys/${keyId}`, { method: 'DELETE' }),
  resetImageKey: (providerId, keyId) =>
    api(`/api/company/image-providers/${providerId}/keys/${keyId}/reset`, { method: 'POST' }),
  addImageModel: (providerId, body) =>
    api(`/api/company/image-providers/${providerId}/models`, { method: 'POST', body }),
  updateImageModel: (providerId, modelRowId, body) =>
    api(`/api/company/image-providers/${providerId}/models/${modelRowId}`, { method: 'PATCH', body }),
  deleteImageModel: (providerId, modelRowId) =>
    api(`/api/company/image-providers/${providerId}/models/${modelRowId}`, { method: 'DELETE' }),
  fetchImageModels: (body) => api('/api/company/image-providers/fetch-models', { method: 'POST', body }),
  testImageProvider: (body) => api('/api/company/image-providers/test', { method: 'POST', body }),
  providers: () => api('/api/company/providers'),
  createProvider: (body) => api('/api/company/providers', { method: 'POST', body }),
  updateProvider: (id, body) => api(`/api/company/providers/${id}`, { method: 'PATCH', body }),
  deleteProvider: (id) => api(`/api/company/providers/${id}`, { method: 'DELETE' }),
  leaderConfigs: () => api('/api/company/leader-configs'),
  saveLeaderConfig: (role, body) =>
    api(`/api/company/leader-configs/${encodeURIComponent(role)}`, { method: 'PUT', body }),
  deleteLeaderConfig: (role) =>
    api(`/api/company/leader-configs/${encodeURIComponent(role)}`, { method: 'DELETE' }),
  deleteLeaderModel: (role, modelId) =>
    api(`/api/company/leader-configs/${encodeURIComponent(role)}/models/${encodeURIComponent(modelId)}`, {
      method: 'DELETE',
    }),
  fetchLeaderModels: (role, body) =>
    api(`/api/company/leader-configs/${encodeURIComponent(role)}/fetch-models`, { method: 'POST', body }),
  testProviderModels: (body) => api('/api/company/providers/test/fetch-models', { method: 'POST', body }),
  testProvider: (body) => api('/api/company/providers/test', { method: 'POST', body }),
  addKey: (providerId, body) => api(`/api/company/providers/${providerId}/keys`, { method: 'POST', body }),
  deleteKey: (providerId, keyId) =>
    api(`/api/company/providers/${providerId}/keys/${keyId}`, { method: 'DELETE' }),
  resetKey: (providerId, keyId) =>
    api(`/api/company/providers/${providerId}/keys/${keyId}/reset`, { method: 'POST' }),
  updateKey: (providerId, keyId, body) =>
    api(`/api/company/providers/${providerId}/keys/${keyId}`, { method: 'PATCH', body }),
  bulkModel: (body) => api('/api/company/people/bulk-model', { method: 'PATCH', body }),
  capacity: () => api('/api/company/capacity'),
  checkProviderConcurrency: (id) => api(`/api/company/providers/${id}/concurrency-check`, { method: 'POST' }),
  rebalances: () => api('/api/company/rebalances'),
  syncModels: (providerId) => api(`/api/company/providers/${providerId}/sync-models`, { method: 'POST' }),
  fetchProviderModels: (providerId) =>
    api(`/api/company/providers/${providerId}/fetch-models`, { method: 'POST' }),
  createModel: (body) => api('/api/company/models', { method: 'POST', body }),
  deleteModel: (id) => api(`/api/company/models/${id}`, { method: 'DELETE' }),
  tasks: (query = '') => api(`/api/company/tasks${query}`),
  createTask: (body) => api('/api/company/tasks', { method: 'POST', body }),
  publishTask: (id) => api(`/api/company/tasks/${id}/publish`, { method: 'POST' }),
  rejectTask: (id, note) => api(`/api/company/tasks/${id}/reject`, { method: 'POST', body: { note } }),
  approvals: () => api('/api/company/approvals'),
  decide: (id, approved, note) =>
    api(`/api/company/approvals/${id}/decide`, { method: 'POST', body: { approved, note } }),
  inbox: () => api('/api/company/inbox'),
  thread: (kind) => api(`/api/company/threads/${kind}`),
  postThread: (kind, body) => api(`/api/company/threads/${kind}`, { method: 'POST', body: { body } }),
  shareThread: (kind, body) => api(`/api/company/threads/${kind}/shares`, { method: 'POST', body }),
  revokeShare: (id) => api(`/api/company/shares/${id}`, { method: 'DELETE' }),
  directives: (status) => api(`/api/company/directives${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  createDirective: (body) => api('/api/company/directives', { method: 'POST', body }),
  updateDirective: (id, body) => api(`/api/company/directives/${id}`, { method: 'PATCH', body }),
  budget: () => api('/api/company/budget'),
  setBudget: (body) => api('/api/company/budget', { method: 'PATCH', body }),
  budgetTrends: (month = '') =>
    api(`/api/company/budget/trends${month ? `?month=${encodeURIComponent(month)}` : ''}`),
  health: () => api('/api/company/health'),
  spend: () => api('/api/company/spend'),
  settings: () => api('/api/company/company'),
  saveSettings: (body) => api('/api/company/company', { method: 'PATCH', body }),
  charter: () => api('/api/company/charter'),
  createCharter: (body) => api('/api/company/charter', { method: 'POST', body }),
  saveCharter: (id, body) => api(`/api/company/charter/${id}`, { method: 'PATCH', body }),
  deleteCharter: (id) => api(`/api/company/charter/${id}`, { method: 'DELETE' }),
  runCycle: () => api('/api/company/cycle/run', { method: 'POST' }),
  cycleStatus: () => api('/api/company/cycle/status'),
  officeSummary: () => api('/api/company/office/summary'),
  edulariHealth: () => api('/api/company/edulari/health'),
  activity: (limit = 80) => api(`/api/activity?limit=${limit}`),
  dailyReport: (day, role) =>
    api(`/api/company/reports/daily?day=${encodeURIComponent(day)}&role=${encodeURIComponent(role)}`),
  generateDailyReport: (body) => api('/api/company/reports/daily/generate', { method: 'POST', body }),
  reportDays: (limit = 14) => api(`/api/company/reports/days?limit=${limit}`),
  reportTrends: (limit = 14, role = 'ceo') =>
    api(`/api/company/reports/trends?limit=${limit}&role=${encodeURIComponent(role)}`),
  comms: ({ limit = 100, before = '' } = {}) => {
    const query = new URLSearchParams();
    if (limit) query.set('limit', String(limit));
    if (before) query.set('before', before);
    const suffix = query.toString();
    return api(`/api/company/comms${suffix ? `?${suffix}` : ''}`);
  },
  postComm: (body) => api('/api/company/comms', { method: 'POST', body }),
  previewMentions: (body) => api('/api/company/comms/preview', { method: 'POST', body }),
  commsFeed: ({ limit = 100, before = '', source = '' } = {}) => {
    const query = new URLSearchParams();
    if (limit) query.set('limit', String(limit));
    if (before) query.set('before', before);
    if (source) query.set('source', source);
    const suffix = query.toString();
    return api(`/api/company/comms/feed${suffix ? `?${suffix}` : ''}`);
  },
  notifications: (agentId = '', limit = 50) => {
    const query = new URLSearchParams();
    if (agentId) query.set('agentId', agentId);
    if (limit) query.set('limit', String(limit));
    return api(`/api/company/notifications?${query.toString()}`);
  },
  readNotification: (id) => api(`/api/company/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  liveWork: () => api('/api/company/work/live'),
  instructWork: (body) => api('/api/company/work/instruct', { method: 'POST', body }),
  workControl: () => api('/api/company/work/control'),
  pauseWork: (body = { scope: 'all' }) =>
    api('/api/company/work/control/pause', { method: 'POST', body }),
  resumeWork: (body = { scope: 'all' }) =>
    api('/api/company/work/control/resume', { method: 'POST', body }),
  reduceWorkload: (body = {}) => api('/api/company/work/control/reduce', { method: 'POST', body }),
  responsibilities: () => api('/api/company/responsibilities'),
  responsibilitiesCatalog: () => api('/api/company/responsibilities/catalog'),
  createResponsibility: (body) => api('/api/company/responsibilities', { method: 'POST', body }),
  updateResponsibility: (id, body) =>
    api(`/api/company/responsibilities/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteResponsibility: (id) =>
    api(`/api/company/responsibilities/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  providerOps: (hours = 24) => api(`/api/company/providers/ops?hours=${encodeURIComponent(hours)}`),
  testProviderFailover: (body) => api('/api/company/providers/ops/failover-test', { method: 'POST', body }),
  escalations: (status = '') => api(`/api/company/escalations${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  alerts: () => api('/api/company/alerts'),
  createAlertRule: (body) => api('/api/company/alerts/rules', { method: 'POST', body }),
  updateAlertRule: (id, body) =>
    api(`/api/company/alerts/rules/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteAlertRule: (id) =>
    api(`/api/company/alerts/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  saveAlertSettings: (body) => api('/api/company/alerts/settings', { method: 'PATCH', body }),
  evaluateAlerts: () => api('/api/company/alerts/evaluate', { method: 'POST' }),
  ackAlert: (id) => api(`/api/company/alerts/${encodeURIComponent(id)}/ack`, { method: 'POST' }),
  resolveAlert: (id) => api(`/api/company/alerts/${encodeURIComponent(id)}/resolve`, { method: 'POST' }),
  retention: () => api('/api/company/retention'),
  saveRetention: (body) => api('/api/company/retention', { method: 'PATCH', body }),
  purgeRetention: () => api('/api/company/retention/purge', { method: 'POST' }),
  search: (q, { limit = 5, types = '' } = {}) => {
    const query = new URLSearchParams();
    query.set('q', String(q || ''));
    if (limit) query.set('limit', String(limit));
    if (types) query.set('types', types);
    return api(`/api/company/search?${query.toString()}`);
  },
  courses: () => api('/api/courses'),
  approveCourse: (id) => api(`/api/approvals/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
  rejectCourse: (id) => api(`/api/approvals/${encodeURIComponent(id)}/reject`, { method: 'POST' }),
  triageEscalation: (id, body) =>
    api(`/api/company/escalations/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  traces: ({ limit = 40, status = '', agentId = '' } = {}) => {
    const query = new URLSearchParams();
    if (limit) query.set('limit', String(limit));
    if (status) query.set('status', status);
    if (agentId) query.set('agentId', agentId);
    const suffix = query.toString();
    return api(`/api/company/traces${suffix ? `?${suffix}` : ''}`);
  },
  trace: (id) => api(`/api/company/traces/${encodeURIComponent(id)}`),
  prompts: () => api('/api/company/prompts'),
  promptVersions: ({ targetType = '', targetId = '', limit = 50 } = {}) => {
    const query = new URLSearchParams();
    if (targetType) query.set('targetType', targetType);
    if (targetId) query.set('targetId', targetId);
    if (limit) query.set('limit', String(limit));
    const suffix = query.toString();
    return api(`/api/company/prompts/versions${suffix ? `?${suffix}` : ''}`);
  },
  promptVersion: (id) => api(`/api/company/prompts/versions/${encodeURIComponent(id)}`),
  restorePromptVersion: (id, body = {}) =>
    api(`/api/company/prompts/versions/${encodeURIComponent(id)}/restore`, { method: 'POST', body }),
  savePromptTemplate: (key, body) =>
    api(`/api/company/prompts/templates/${encodeURIComponent(key)}`, { method: 'PUT', body }),
  resetPromptTemplate: (key, body = {}) =>
    api(`/api/company/prompts/templates/${encodeURIComponent(key)}`, { method: 'DELETE', body }),
  backups: () => api('/api/company/backups'),
  createBackup: (body = {}) => api('/api/company/backups', { method: 'POST', body }),
  restoreBackup: (id) =>
    api(`/api/company/backups/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      body: { confirm: true },
    }),
  deleteBackup: (id) => api(`/api/company/backups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sessions: (all = false) => api(`/api/auth/sessions${all ? '?all=1' : ''}`),
  revokeSession: (id) => api(`/api/auth/sessions/${encodeURIComponent(id)}/revoke`, { method: 'POST' }),
  logout: () => api('/api/auth/logout', { method: 'POST' }),
  audit: ({ limit = 100, action = '', targetType = '', ok = '' } = {}) => {
    const query = new URLSearchParams();
    if (limit) query.set('limit', String(limit));
    if (action) query.set('action', action);
    if (targetType) query.set('targetType', targetType);
    if (ok !== '') query.set('ok', String(ok));
    const suffix = query.toString();
    return api(`/api/company/audit${suffix ? `?${suffix}` : ''}`);
  },
};

/**
 * Stream the private line reply. Calls `onEvent` for each server-sent event
 * (accepted, status, delta, action, message, error, done).
 */
export async function streamThread(kind, body, { signal, onEvent } = {}) {
  const token = getToken();
  const response = await fetch(`${API}/api/company/threads/${kind}/stream`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ body }),
    signal,
  });
  if (!response.ok) {
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    const error = new Error(data?.error || data?.raw || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  if (!response.body) throw new Error('This browser cannot read a live stream.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index;
    while ((index = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const line = chunk.split('\n').find((entry) => entry.startsWith('data:'));
      if (!line) continue;
      let event = null;
      try {
        event = JSON.parse(line.slice(5).trim());
      } catch {
        continue;
      }
      if (event && onEvent) onEvent(event);
    }
  }
}

/**
 * Post to the company channel with live leader handling. When the server
 * streams a leader reply (owner addressed the CEO/Manager), calls `onEvent`
 * for accepted/leader/status/check/delta/action/message/error/done. Otherwise
 * returns the normal JSON response as `{ streamed: false, data }`.
 */
export async function streamComm(body, { signal, onEvent } = {}) {
  const token = getToken();
  const response = await fetch(`${API}/api/company/comms/stream`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    const error = new Error(data?.error || data?.raw || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  const type = response.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    return { streamed: false, data: await response.json() };
  }
  if (!response.body) throw new Error('This browser cannot read a live stream.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index;
    while ((index = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const line = chunk.split('\n').find((entry) => entry.startsWith('data:'));
      if (!line) continue;
      let event = null;
      try {
        event = JSON.parse(line.slice(5).trim());
      } catch {
        continue;
      }
      if (event && onEvent) onEvent(event);
    }
  }
  return { streamed: true };
}

/**
 * Download a backup JSON document with the same Bearer token as the rest of
 * the API. A plain <a href> cannot send the Authorization header, so the blob
 * is fetched here and the caller turns it into a temporary object URL.
 */
export async function downloadBackup(id) {
  const token = getToken();
  const response = await fetch(`${API}/api/company/backups/${encodeURIComponent(id)}/download`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    const error = new Error(data?.error || data?.raw || `Download failed (${response.status})`);
    error.status = response.status;
    if (response.status === 401) {
      clearToken();
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.replace('/login');
      }
    }
    throw error;
  }
  const disposition = response.headers.get('content-disposition') || '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] || `edulari-backup-${id}.json`;
  const blob = await response.blob();
  return { blob, filename };
}

export async function login(email, password) {
  const data = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  setToken(data.token);
  return data;
}
