import {initializeApp} from 'firebase/app';
import {
  browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, initializeAuth, signInAnonymously,
} from 'firebase/auth';
import {collection, connectFirestoreEmulator, doc, getDocFromServer, getFirestore, onSnapshot, orderBy, query, where} from 'firebase/firestore';
import {connectFunctionsEmulator, getFunctions, httpsCallable} from 'firebase/functions';
import {matchCommand, matchStorage} from './multiplayer-client.js';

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

function browserRevision(update, transport) {
  const publishedAt = typeof update.publishedAt === 'string' ? update.publishedAt
    : update.publishedAt?.toDate().toISOString();
  return {...update, publishedAt, transport};
}

export async function openFirebaseMatch(action, input) {
  await auth.authStateReady();
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
  const spectating = action === 'spectate';
  const role = spectating ? 'spectator' : 'match';
  const saved = matchStorage(emulator ? sessionStorage : localStorage,
    `bombast-firebase-${role}-${config.projectId}-${user.uid}`);
  const previous = saved.last;

  const data = {operation: action, ...input, syncPlayback: true};
  const {data: latest} = await callMatch(data);
  const priorInvite = latest.id === previous.id ? previous : {};
  const joinCode = latest.joinCode ?? priorInvite.joinCode;
  const updates = spectating ? collection(db, 'spectatorFeeds', latest.id, 'updates')
    : collection(db, 'matchFeeds', user.uid, 'matches', latest.id, 'updates');
  const seen = latest.status === 'waiting' ? null : saved.seen(latest.id) ??
    (latest.playback?.pending.includes(latest.seat) ? latest.playback.revision - 1 : null);
  const catchingUp = seen !== null && seen < latest.revision;
  const match = catchingUp ? (await getDocFromServer(doc(updates, String(seen)))).data() : latest;
  if (!match) throw Error('Could not load multiplayer playback. Try joining again.');
  let receiveConfirmation = () => {};
  let closeWatch = () => {};

  return {
    match: browserRevision(match, catchingUp ? 'history' : 'request'),
    joinCode,
    catchingUp,
    remember() { saved.saveLast(latest, {joinCode}); },
    finish(revision) { saved.finish(latest.id, revision); },
    watch(publish, connectionChanged, presenceChanged) {
      let current = match;
      let knownRevision = latest.revision;
      let feedUnavailable = false;
      let closed = false;
      let checking = false;
      let timer;
      let closePresence;

      if (latest.status !== 'ended' && config.databaseURL) {
        void Promise.all([
          import('./lobby-presence.js'),
          callMatch({operation: 'lobby-presence', matchId: latest.id, spectator: spectating}),
        ]).then(([{watchLobbyPresence}, {data}]) => {
          if (!closed && current.status !== 'ended' && data.enabled) {
            closePresence = watchLobbyPresence(app, emulator, latest.id, data.presenceId, presenceChanged, () => {
              if (!closed && current.status === 'waiting') connectionChanged('Your lobby seat was released. Join again with the same code.');
            });
          }
        }).catch(() => { if (!closed) presenceChanged(null); });
      }

      function needsUpdates() {
        const {seat, view, playback} = current;
        return knownRevision > current.revision || feedUnavailable || playback ||
          current.status === 'waiting' ||
          (spectating && current.status !== 'ended') ||
          (view?.stage === 'planning' && view.ready[seat]) ||
          (view?.choice && view.choice.player !== seat);
      }

      function receive(update, transport) {
        knownRevision = Math.max(knownRevision, update.revision);
        if (update.revision !== current.revision + 1) return;
        current = update;
        if (current.status === 'ended' && closePresence) {
          closePresence();
          closePresence = undefined;
        }
        publish(browserRevision(update, transport));
      }

      function schedule(delay = 4000) {
        clearTimeout(timer);
        if (!closed && !checking && !document.hidden && needsUpdates()) {
          timer = setTimeout(checkForUpdates, delay);
        }
      }

      async function checkForUpdates() {
        if (closed || document.hidden || !needsUpdates()) return;
        checking = true;
        let more = false;
        try {
          const after = current.revision;
          const {data: revisions} = await callMatch({operation: 'updates', matchId: match.id, after, spectator: spectating});
          if (closed) return;
          for (const update of revisions) receive(update, 'fallback');
          more = revisions.length === 20 && current.revision > after;
          connectionChanged('');
        } catch {
          // The stream can still reconnect while the next fallback request waits.
        } finally {
          checking = false;
          schedule(more ? 0 : 8000);
        }
      }

      receiveConfirmation = update => {
        receive(update, 'confirmation');
        schedule(knownRevision > current.revision ? 0 : 4000);
      };
      const unsubscribe = onSnapshot(query(updates, where('revision', '>', match.revision), orderBy('revision')),
        {includeMetadataChanges: true}, snapshot => {
          if (closed) return;
          feedUnavailable = snapshot.metadata.fromCache;
          if (snapshot.metadata.fromCache) {
            connectionChanged('Connecting to multiplayer…');
          } else {
            for (const entry of snapshot.docs) receive(entry.data(), 'stream');
            connectionChanged('');
          }
          schedule();
        }, error => {
          if (closed) return;
          feedUnavailable = true;
          connectionChanged(error.message, error.code);
          schedule(0);
        });
      const onVisibility = () => schedule(0);
      document.addEventListener('visibilitychange', onVisibility);
      schedule();
      closeWatch = () => {
        closed = true;
        clearTimeout(timer);
        closePresence?.();
        unsubscribe();
        document.removeEventListener('visibilitychange', onVisibility);
      };
    },
    ...(!spectating && {
      async start() {
        const {data} = await callMatch({operation: 'start', matchId: latest.id});
        receiveConfirmation(data);
      },
      async rename(name) {
        const {data} = await callMatch({operation: 'rename', matchId: latest.id, name});
        receiveConfirmation(data);
        return data.players[data.seat];
      },
      async play(view, cell) {
        const {data} = await callMatch({operation: 'submit', matchId: latest.id, command: matchCommand(view, cell)});
        receiveConfirmation(data);
        return data.revision;
      },
      async acknowledgePlayback(revision) {
        await callMatch({operation: 'finish-playback', matchId: latest.id, revision});
      },
    }),
    close() {
      closeWatch();
    },
  };
}
