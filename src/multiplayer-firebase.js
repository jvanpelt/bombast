import {initializeApp} from 'firebase/app';
import {
  browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, initializeAuth, signInAnonymously,
} from 'firebase/auth';
import {collection, connectFirestoreEmulator, doc, getDocFromServer, getFirestore, onSnapshot, orderBy, query, where} from 'firebase/firestore';
import {connectFunctionsEmulator, getFunctions, httpsCallable} from 'firebase/functions';
import {inviteLink, matchCommand, matchStorage} from './multiplayer-client.js';

const config = JSON.parse(import.meta.env.VITE_BOMBAST_FIREBASE_CONFIG);
const emulator = import.meta.env.DEV && import.meta.env.VITE_BOMBAST_FIREBASE_EMULATOR === 'true';
const app = initializeApp(config);
const auth = initializeAuth(app, {persistence: emulator ? browserSessionPersistence : browserLocalPersistence});
const db = getFirestore(app);
const functions = getFunctions(app, 'us-central1');
if (emulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true});
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
const callMatch = httpsCallable(functions, 'bombastMatch');

export async function openFirebaseMatch(action, input) {
  await auth.authStateReady();
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
  const saved = matchStorage(emulator ? sessionStorage : localStorage,
    `bombast-firebase-match-${config.projectId}-${user.uid}`);
  const previous = saved.last;
  if (action === 'resume' && !previous.id) throw Error('There is no multiplayer game saved on this device.');

  const data = action === 'resume' ? {operation: 'read', matchId: previous.id} : {operation: action, ...input, syncPlayback: true};
  const {data: latest} = await callMatch(data);
  const priorInvite = latest.id === previous.id ? previous : {};
  const inviteCode = latest.inviteCode ?? priorInvite.inviteCode;
  const joinCode = latest.joinCode ?? priorInvite.joinCode;
  const updates = collection(db, 'matchFeeds', user.uid, 'matches', latest.id, 'updates');
  const seen = saved.seen(latest.id) ??
    (latest.playback?.pending.includes(latest.seat) ? latest.playback.revision - 1 : null);
  const catchingUp = seen !== null && seen < latest.revision;
  const match = catchingUp ? (await getDocFromServer(doc(updates, String(seen)))).data() : latest;
  if (!match) throw Error('Could not load multiplayer playback. Try resuming again.');
  let unsubscribe;

  return {
    match,
    invite: inviteLink(inviteCode),
    joinCode,
    catchingUp,
    remember() { saved.saveLast(latest, {inviteCode, joinCode}); },
    finish(revision) { saved.finish(latest.id, revision); },
    watch(publish, connectionChanged) {
      let revision = match.revision;
      unsubscribe = onSnapshot(query(updates, where('revision', '>', match.revision), orderBy('revision')),
        {includeMetadataChanges: true}, snapshot => {
          if (snapshot.metadata.fromCache) {
            connectionChanged('Connecting to multiplayer…');
            return;
          }
          for (const entry of snapshot.docs) {
            const update = entry.data();
            if (update.revision <= revision) continue;
            if (update.revision !== revision + 1) {
              connectionChanged('Playback history is incomplete. Try resuming again.', 'history-gap');
              return;
            }
            revision = update.revision;
            publish(update);
          }
          connectionChanged('');
        }, error => connectionChanged(error.message, error.code));
    },
    async play(view, cell) {
      const {data} = await callMatch({operation: 'submit', matchId: latest.id, command: matchCommand(view, cell)});
      return data.revision;
    },
    async acknowledgePlayback(revision) {
      await callMatch({operation: 'finish-playback', matchId: latest.id, revision});
    },
    close() {
      unsubscribe?.();
    },
  };
}
