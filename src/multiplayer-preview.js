const STORAGE_KEY = 'bombast-multiplayer-preview';

class PreviewError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(route, {token, data, signal} = {}) {
  const headers = token ? {Authorization: `Bearer ${token}`} : {};
  const options = {headers, signal, cache: 'no-store'};
  if (data !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.method = 'POST';
    options.body = JSON.stringify(data);
  }
  const response = await fetch(`/__bombast/${route}`, options);
  if (response.ok) return response;
  const {message} = await response.json();
  throw new PreviewError(response.status, message);
}

async function newToken() {
  const response = await request('session', {data: {}});
  return (await response.json()).token;
}

function session() {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) ?? {}; }
  catch { return {}; }
}

function inviteLink(code) {
  if (!code) return '';
  const url = new URL(location.href);
  url.hash = new URLSearchParams({join: code});
  return url.href;
}

async function streamMatches(response, publish) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let partial = '';
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      const lines = (partial + decoder.decode(value, {stream: true})).split('\n');
      partial = lines.pop();
      for (const line of lines) if (line) publish(JSON.parse(line));
    }
  } finally {
    reader.releaseLock();
  }
}

export async function openMultiplayerPreview(action, data) {
  const previous = session();
  let token = previous.token;
  let response;
  if (action === 'resume') {
    if (!token || !previous.id) throw new Error('There is no multiplayer game in this tab.');
    response = await request(`read/${previous.id}`, {token});
  } else {
    token ??= await newToken();
    try {
      response = await request(action, {token, data});
    } catch (error) {
      if (error.status !== 401) throw error;
      token = await newToken();
      response = await request(action, {token, data});
    }
  }
  const match = await response.json();
  const inviteCode = match.inviteCode ?? (previous.id === match.id ? previous.inviteCode : null);
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({token, id: match.id, inviteCode})); }
  catch { /* The match can still run without refresh support. */ }
  const controller = new AbortController();

  return {
    match,
    invite: inviteLink(inviteCode),
    async watch(publish, connectionChanged) {
      while (!controller.signal.aborted) {
        try {
          const updates = await request(`watch/${match.id}`, {token, signal: controller.signal});
          connectionChanged('');
          await streamMatches(updates, publish);
        } catch (error) {
          if (controller.signal.aborted) return;
          if (error instanceof PreviewError) {
            connectionChanged(error.message);
            return;
          }
        }
        if (controller.signal.aborted) return;
        connectionChanged('Reconnecting to the local server…');
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    },
    async play(view, cell) {
      const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
      const action = view.choice
        ? {id, type: 'choose', round: view.round, cell, choice: view.choice.id}
        : {id, type: 'commit', round: view.round, cell};
      await request(`submit/${match.id}`, {token, data: action, signal: controller.signal});
    },
    close() {
      controller.abort();
    },
  };
}
