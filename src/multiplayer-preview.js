import {matchCommand, matchStorage} from './multiplayer-client.js';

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
  const spectating = action === 'spectate';
  const spectatorQuery = spectating ? '&spectator=true' : '';
  const saved = matchStorage(sessionStorage, spectating ? `${STORAGE_KEY}-spectator` : STORAGE_KEY);
  const previous = saved.last;
  let token = previous.token ?? await newToken();
  let response;
  data = {...data, syncPlayback: true};
  try {
    response = await request(action, {token, data});
  } catch (error) {
    if (error.status !== 401) throw error;
    token = await newToken();
    response = await request(action, {token, data});
  }
  const latest = await response.json();
  const priorInvite = latest.id === previous.id ? previous : {};
  const joinCode = latest.joinCode ?? priorInvite.joinCode;
  const seen = latest.status === 'waiting' ? null : saved.seen(latest.id) ??
    (latest.playback?.pending.includes(latest.seat) ? latest.playback.revision - 1 : null);
  const catchingUp = seen !== null && seen < latest.revision;
  const match = catchingUp
    ? await (await request(`read/${latest.id}?revision=${seen}${spectatorQuery}`, {token})).json() : latest;
  const controller = new AbortController();

  return {
    match,
    joinCode,
    catchingUp,
    remember() { saved.saveLast(latest, {token, joinCode}); },
    finish(revision) { saved.finish(latest.id, revision); },
    async watch(publish, connectionChanged, presenceChanged) {
      let revision = match.revision;
      while (!controller.signal.aborted) {
        try {
          const updates = await request(`watch/${match.id}?after=${revision}&presence=true${spectatorQuery}`,
            {token, signal: controller.signal});
          if (revision >= latest.revision) connectionChanged('');
          await streamMatches(updates, update => {
            if (update.activeSeats) {
              presenceChanged(update.activeSeats);
              return;
            }
            revision = update.revision;
            publish(update);
            if (revision >= latest.revision) connectionChanged('');
          });
        } catch (error) {
          if (controller.signal.aborted) return;
          if (error instanceof PreviewError) {
            presenceChanged(null);
            connectionChanged(error.message, error.status);
            return;
          }
        }
        if (controller.signal.aborted) return;
        presenceChanged(null);
        connectionChanged('Reconnecting to the local server…');
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    },
    ...(!spectating && {
      async start() {
        await request(`start/${match.id}`, {token, data: {}, signal: controller.signal});
      },
      async rename(name) {
        const response = await request(`rename/${match.id}`, {token, data: {name}, signal: controller.signal});
        const renamed = await response.json();
        return renamed.players[renamed.seat];
      },
      async play(view, cell) {
        const response = await request(`submit/${match.id}`, {token, data: matchCommand(view, cell), signal: controller.signal});
        return (await response.json()).revision;
      },
      async acknowledgePlayback(revision) {
        await request(`finish-playback/${match.id}`, {token, data: {revision}, signal: controller.signal});
      },
    }),
    close() {
      controller.abort();
    },
  };
}
