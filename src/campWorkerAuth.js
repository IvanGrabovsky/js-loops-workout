const WORKER_URL = 'https://loops-github-auth.ivan-grabovsky-ua.workers.dev';
const SESSION_KEY = 'camp_worker_session';
const STATE_KEY = 'camp_oauth_state';
const RETURN_TAB_KEY = 'camp_oauth_return_tab';
const USER_KEY = 'camp_github_user';

function readStoredUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}

function saveStoredUser(user) {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify({
      login: user.login,
      id: user.sub,
      name: user.name || user.login,
      avatar_url: user.avatarUrl || null
    }));
  } catch {}
}

export function createCampWorkerAuth() {
  const sessionToken = () => {
    try { return sessionStorage.getItem(SESSION_KEY); } catch { return null; }
  };

  const clear = () => {
    try {
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(STATE_KEY);
      sessionStorage.removeItem(RETURN_TAB_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {}
    window.dispatchEvent(new CustomEvent('camp-auth-changed', { detail: { user: null } }));
  };

  const request = async (path, options = {}) => {
    const headers = new Headers(options.headers || {});
    const token = sessionToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const response = await fetch(`${WORKER_URL}${path}`, { ...options, headers });
    if (response.status === 401) clear();
    return response;
  };

  const login = async returnTab => {
    const redirectUri = `${window.location.origin}${window.location.pathname}`;
    const response = await fetch(`${WORKER_URL}/auth/github/start?redirect_uri=${encodeURIComponent(redirectUri)}`);
    const data = await response.json();
    if (!response.ok || !data.authorizeUrl || !data.state) throw new Error(data.error || 'Не вдалося почати вхід через GitHub');
    sessionStorage.setItem(STATE_KEY, data.state);
    if (returnTab) sessionStorage.setItem(RETURN_TAB_KEY, returnTab);
    window.location.assign(data.authorizeUrl);
  };

  const completeCallback = async () => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code && !state) return null;
    if (params.has('error')) {
      const error = params.get('error_description') || params.get('error');
      window.history.replaceState({}, document.title, window.location.pathname);
      sessionStorage.removeItem(STATE_KEY);
      return { error };
    }
    const expectedState = sessionStorage.getItem(STATE_KEY);
    const returnTab = sessionStorage.getItem(RETURN_TAB_KEY) || 'trainer';
    sessionStorage.removeItem(STATE_KEY);
    sessionStorage.removeItem(RETURN_TAB_KEY);
    if (!code || !state || !expectedState || state !== expectedState) {
      window.history.replaceState({}, document.title, window.location.pathname);
      return { error: 'Перевірка OAuth state не пройдена. Повторіть вхід.' };
    }

    const redirectUri = `${window.location.origin}${window.location.pathname}`;
    const response = await fetch(`${WORKER_URL}/auth/github/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, state, redirectUri })
    });
    const data = await response.json();
    window.history.replaceState({}, document.title, window.location.pathname);
    if (!response.ok || !data.sessionToken || !data.user) return { error: data.error || 'Не вдалося завершити вхід через GitHub' };

    sessionStorage.setItem(SESSION_KEY, data.sessionToken);
    saveStoredUser(data.user);
    window.dispatchEvent(new CustomEvent('camp-auth-changed', { detail: { user: data.user } }));
    return { user: data.user, returnTab };
  };

  const currentSession = async () => {
    if (!sessionToken()) return null;
    const response = await request('/auth/session');
    if (!response.ok) return null;
    const data = await response.json();
    return data.user || null;
  };

  const confirmTeacher = async () => {
    if (!sessionToken()) return false;
    const response = await request('/api/mentor/session');
    return response.ok;
  };

  const ping = async () => {
    if (sessionToken()) {
      try { await request('/ping', { method: 'POST' }); } catch {}
    }
    return fetch(`${WORKER_URL}/ping`);
  };

  return {
    login,
    completeCallback,
    request,
    currentSession,
    confirmTeacher,
    ping,
    getUser: readStoredUser,
    hasSession: () => Boolean(sessionToken()),
    logout: clear
  };
}
