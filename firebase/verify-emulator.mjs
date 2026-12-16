import assert from 'node:assert/strict';
import {deleteApp, initializeApp} from 'firebase/app';
import {connectAuthEmulator, initializeAuth, inMemoryPersistence, signInAnonymously} from 'firebase/auth';
import {
  connectFirestoreEmulator, doc, getDocFromServer, getFirestore, onSnapshot, setDoc,
} from 'firebase/firestore';
import {connectFunctionsEmulator, getFunctions, httpsCallable} from 'firebase/functions';

const projectId = 'demo-bombast';
const hostKey = process.env.BOMBAST_EMULATOR_HOST_KEY;
assert.ok(hostKey, 'Set BOMBAST_EMULATOR_HOST_KEY to match the local Functions secret.');
const apps = [];

async function guest(label, authenticated = true) {
  const app = initializeApp({projectId, apiKey: 'demo-key'}, label);
  apps.push(app);
  const auth = initializeAuth(app, {persistence: inMemoryPersistence});
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true});
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const functions = getFunctions(app, 'us-central1');
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  const api = httpsCallable(functions, 'bombastMatch');
  const user = authenticated ? (await signInAnonymously(auth)).user : null;
  return {uid: user?.uid, db, call: async (operation, data) => (await api({operation, ...data})).data};
}

const updateRef = (db, uid, match, revision) => doc(db, 'matchFeeds', uid, 'matches', match, 'updates', String(revision));
const command = (round, cell) => ({id: `stay-${cell}`, type: 'commit', round, cell});

function watchRevision(ref) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('The Firestore listener timed out.')), 12000);
    const cancel = onSnapshot(ref, snapshot => {
      if (snapshot.exists()) finish(null, snapshot.data());
    }, error => finish(error));
    function finish(error, value) {
      clearTimeout(timeout);
      cancel();
      if (error) reject(error);
      else resolve(value);
    }
  });
}

try {
  const [visitor, host, a, b, c, outsider] = await Promise.all([
    guest('unsigned', false), guest('host'), guest('guest-a'), guest('guest-b'), guest('guest-c'), guest('outsider'),
  ]);
  await assert.rejects(visitor.call('create', {hostKey}), {code: 'functions/unauthenticated'});
  await assert.rejects(outsider.call('create', {hostKey: 'invalid'}), {code: 'functions/permission-denied'});
  const created = await host.call('create', {hostKey, count: 4, name: 'Host'});
  const matchId = created.id;
  assert.equal(created.status, 'waiting');
  const seats = [host];
  for (const [index, user] of [a, b, c].entries()) {
    const joined = await user.call('join', {code: created.inviteCode, name: `Guest ${index + 1}`});
    assert.equal(joined.seat, index + 1);
    seats.push(user);
  }
  await assert.rejects(outsider.call('join', {code: created.inviteCode}), {code: 'functions/not-found'});
  await assert.rejects(getDocFromServer(doc(host.db, 'privateMatches', matchId)), {code: 'permission-denied'});
  await assert.rejects(getDocFromServer(updateRef(outsider.db, host.uid, matchId, 3)), {code: 'permission-denied'});
  await assert.rejects(setDoc(updateRef(host.db, host.uid, matchId, 4), {revision: 4}), {code: 'permission-denied'});

  const corners = [0, 48, 6, 42];
  await Promise.all(seats.slice(0, 3).map((user, i) => user.call('submit', {matchId, command: command(1, corners[i])})));
  const pending = await c.call('read', {matchId});
  assert.deepEqual(pending.view.ready, [true, true, true, false]);
  assert.equal(pending.ownCommit, null);
  assert.deepEqual(Object.keys(pending.events[0]).sort(), ['player', 'type']);
  const recovered = await host.call('read', {matchId});
  assert.equal(recovered.ownCommit, 0);

  const live = watchRevision(updateRef(a.db, a.uid, matchId, pending.revision + 1));
  const request = {matchId, command: command(1, corners[3])};
  const [final, duplicate, observed] = await Promise.all([c.call('submit', request), c.call('submit', request), live]);
  assert.deepEqual(final, duplicate);
  assert.equal(observed.view.round, 2);
  assert.deepEqual(observed.events.find(event => event.type === 'reveal').moves.map(move => move.to), corners);
  assert.deepEqual(observed.view.board, final.view.board);
  console.log('Verified four seats, beta hosting, private Firestore feeds, reconnect, and one shared reveal.');
} finally {
  await Promise.all(apps.map(deleteApp));
}
