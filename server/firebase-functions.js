import {createHash, timingSafeEqual} from 'node:crypto';
import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {defineSecret} from 'firebase-functions/params';
import {HttpsError, onCall} from 'firebase-functions/v2/https';
import {createFirestoreMatchStore} from './firestore-match-store.js';
import {createMatchService, MatchError} from './match-service.js';

initializeApp();
const service = createMatchService(createFirestoreMatchStore(getFirestore()));
const betaHostKey = defineSecret('BOMBAST_BETA_HOST_KEY');
const digest = value => createHash('sha256').update(value).digest();
const emulator = process.env.FUNCTIONS_EMULATOR === 'true';

export const bombastMatch = onCall({
  region: 'us-central1', maxInstances: 3, timeoutSeconds: 30,
  cors: emulator ? [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/] : ['https://jvanpelt.github.io'],
  secrets: [betaHostKey],
}, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to play.');
  const uid = request.auth.uid;
  const data = request.data ?? {};
  try {
    switch (data.operation) {
      case 'create': {
        const key = betaHostKey.value();
        if (!key || typeof data.hostKey !== 'string' || data.hostKey.length > 128 ||
            !timingSafeEqual(digest(data.hostKey), digest(key))) {
          throw new HttpsError('permission-denied', 'Open a Bombast beta host link to create a game.');
        }
        return await service.create(uid, data.name, data.count);
      }
      case 'join': return await service.join(uid, data.code, data.name);
      case 'read': return await service.read(uid, data.matchId);
      case 'submit': return await service.submit(uid, data.matchId, data.command);
      default: throw new HttpsError('invalid-argument', 'Unknown match operation.');
    }
  } catch (error) {
    if (error instanceof MatchError) throw new HttpsError(error.code, error.message);
    throw error;
  }
});
