import {initializeApp} from 'firebase-admin/app';
import {FieldValue, getFirestore} from 'firebase-admin/firestore';
import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {createFirestoreMatchStore} from './firestore-match-store.js';
import {createMatchService, MatchError} from './match-service.js';

initializeApp();
const service = createMatchService(createFirestoreMatchStore(getFirestore(), () => FieldValue.serverTimestamp()));
const emulator = process.env.FUNCTIONS_EMULATOR === 'true';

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
      case 'join': return await service.join(uid, data.code, data.name, data.syncPlayback);
      case 'start': return await service.start(uid, data.matchId);
      case 'spectate': return await service.spectate(uid, data.code);
      case 'read': return await service.read(uid, data.matchId);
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
