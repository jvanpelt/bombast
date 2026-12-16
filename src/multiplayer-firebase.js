import {initializeApp} from 'firebase/app';
import {
  browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, initializeAuth, signInAnonymously,
} from 'firebase/auth';
import {collection, connectFirestoreEmulator, getFirestore, onSnapshot, orderBy, query, where} from 'firebase/firestore';
import {connectFunctionsEmulator, getFunctions, httpsCallable} from 'firebase/functions';
import {inviteLink, matchCommand} from './multiplayer-client.js';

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
  const storage = emulator ? sessionStorage : localStorage;
  const storageKey = `bombast-firebase-match-${config.projectId}-${user.uid}`;
  let previous = {};
  try { previous = JSON.parse(storage.getItem(storageKey)) ?? {}; }
  catch { /* The player can still play in this tab. */ }
  if (action === 'resume' && !previous.id) throw Error('There is no multiplayer game saved on this device.');

  const data = action === 'resume' ? {operation: 'read', matchId: previous.id} : {operation: action, ...input};
  const {data: match} = await callMatch(data);
  const inviteCode = match.inviteCode ?? (previous.id === match.id ? previous.inviteCode : null);
  try { storage.setItem(storageKey, JSON.stringify({id: match.id, inviteCode})); }
  catch { /* The player can still play in this tab. */ }
  let unsubscribe;

  return {
    match,
    invite: inviteLink(inviteCode),
    watch(publish, connectionChanged) {
      const updates = collection(db, 'matchFeeds', user.uid, 'matches', match.id, 'updates');
      unsubscribe = onSnapshot(query(updates, where('revision', '>', match.revision), orderBy('revision')),
        {includeMetadataChanges: true}, snapshot => {
          connectionChanged(snapshot.metadata.fromCache ? 'Connecting to multiplayer…' : '');
          for (const change of snapshot.docChanges()) {
            if (change.type === 'added') publish(change.doc.data());
          }
        }, error => connectionChanged(error.message));
    },
    async play(view, cell) {
      await callMatch({operation: 'submit', matchId: match.id, command: matchCommand(view, cell)});
    },
    close() {
      unsubscribe?.();
    },
  };
}
