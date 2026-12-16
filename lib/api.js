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
    throw error;
  }
  return data;
}

export async function login(password) {
  const data = await api('/api/auth/login', { method: 'POST', body: { password } });
  setToken(data.token);
  return data;
}
