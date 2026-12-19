import {initializeApp} from 'firebase-admin/app';
import {getDatabaseWithUrl} from 'firebase-admin/database';
import {FieldValue, getFirestore} from 'firebase-admin/firestore';
import {getFunctions} from 'firebase-admin/functions';
import {onValueWritten} from 'firebase-functions/v2/database';
import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {onTaskDispatched} from 'firebase-functions/v2/tasks';
import {createFirestoreMatchStore} from './firestore-match-store.js';
import {expiredConnections, presenceFromSnapshot, REJOIN_WINDOW_MS} from './match-presence.js';
import {createMatchService, MatchError} from './match-service.js';

initializeApp();
const store = createFirestoreMatchStore(getFirestore(), () => FieldValue.serverTimestamp());
const service = createMatchService(store);
const emulator = process.env.FUNCTIONS_EMULATOR === 'true';
const presenceDatabaseUrl = process.env.BOMBAST_PRESENCE_DATABASE_URL;

function presenceDatabase() {
  return getDatabaseWithUrl(presenceDatabaseUrl);
}

async function readPresence(id) {
  const snapshot = await presenceDatabase().ref(`lobbyPresence/${id}/seats`).get();
  return presenceFromSnapshot(snapshot.val());
}

async function openLobbyPresence(uid, id, spectator) {
  const match = await service.read(uid, id, spectator);
  if (!presenceDatabaseUrl || !match.presenceIds || match.status === 'ended') return {enabled: false};
  const presenceId = match.presenceIds[match.seat] ?? null;
  const access = presenceDatabase().ref(`lobbyAccess/${id}/${uid}`);
  if (match.seat === null) await access.child('spectator').set(true);
  else await access.child('presenceId').set(presenceId);
  return {enabled: true, presenceId};
}

export const bombastPresence = onValueWritten({region: 'us-central1', maxInstances: 3,
  retry: true, ref: '/lobbyPresence/{matchId}/seats/{presenceId}/{connection}'}, async event => {
  const value = event.data.after.val();
  if (!presenceDatabaseUrl || value === null) return;
  const {matchId, presenceId} = event.params;
  const presence = await readPresence(matchId);
  if (typeof value === 'number' && presence.disconnected.get(presenceId) !== value) return;
  const match = await store.read(matchId);
  const member = match?.members.find(player => player.presenceId === presenceId);
  if (!member || match.state?.stage === 'ended') return;
  if (!match.state && typeof value === 'number') {
    await service.handleDisconnects(matchId, new Set([presenceId]), presence.connected, false);
    const current = await store.read(matchId);
    if (!current?.members.some(player => player.presenceId === presenceId)) {
      const access = presenceDatabase().ref(`lobbyAccess/${matchId}/${member.uid}/presenceId`);
      await access.transaction(active => active === presenceId ? null : undefined);
      await presenceDatabase().ref(`lobbyPresence/${matchId}/seats/${presenceId}`).remove();
    }
    if (!current?.state) return;
  }
  if (!match.state && value === true) return;
  if (value === true) {
    await service.handleDisconnects(matchId, expiredConnections(presence.disconnected, Date.now()), presence.connected, true);
    return;
  }
  await getFunctions().taskQueue('locations/us-central1/functions/bombastReconnectDeadline').enqueue({matchId}, {
    scheduleTime: new Date(Math.max(Date.now(), value + REJOIN_WINDOW_MS)),
  });
});

export const bombastReconnectDeadline = onTaskDispatched({region: 'us-central1', maxInstances: 3,
  retryConfig: {maxAttempts: 5}}, async ({data: {matchId}}) => {
  if (!presenceDatabaseUrl) return;
  const presence = await readPresence(matchId);
  await service.handleDisconnects(matchId, expiredConnections(presence.disconnected, Date.now()), presence.connected, true);
});

export const bombastMatch = onCall({
  region: 'us-central1', maxInstances: 3, timeoutSeconds: 30,
  cors: emulator ? [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/] : ['https://jvanpelt.github.io'],
}, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to play.');
  const uid = request.auth.uid;
  const data = request.data ?? {};
  try {
    switch (data.operation) {
      case 'create': return await service.create(uid, data.name, data.count, data.syncPlayback);
      case 'rematch': return await service.rematch(uid, data.matchId, data.syncPlayback);
      case 'join': return await service.join(uid, data.code, data.name, data.syncPlayback);
      case 'start': {
        await service.read(uid, data.matchId);
        const presence = presenceDatabaseUrl && await readPresence(data.matchId);
        return await service.start(uid, data.matchId, presence?.connected);
      }
      case 'spectate': return await service.spectate(uid, data.code);
      case 'read': return await service.read(uid, data.matchId);
      case 'lobby-presence': return await openLobbyPresence(uid, data.matchId, data.spectator === true);
      case 'updates': return await service.updates(uid, data.matchId, data.after, data.spectator === true);
      case 'rename': return await service.rename(uid, data.matchId, data.name);
      case 'submit': return await service.submit(uid, data.matchId, data.command);
      case 'finish-playback': return await service.finishPlayback(uid, data.matchId, data.revision);
      default: throw new HttpsError('invalid-argument', 'Unknown match operation.');
    }
  } catch (error) {
    if (error instanceof MatchError) throw new HttpsError(error.code, error.message);
    throw error;
  }
});
