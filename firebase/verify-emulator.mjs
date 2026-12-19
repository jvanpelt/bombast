import assert from 'node:assert/strict';
import {deleteApp, initializeApp} from 'firebase/app';
import {connectAuthEmulator, initializeAuth, inMemoryPersistence, signInAnonymously} from 'firebase/auth';
import {connectDatabaseEmulator, get as getPresence, getDatabase, goOffline, ref, set} from 'firebase/database';
import {
  connectFirestoreEmulator, disableNetwork, doc, getDocFromServer, getFirestore, onSnapshot, setDoc,
} from 'firebase/firestore';
import {connectFunctionsEmulator, getFunctions, httpsCallable} from 'firebase/functions';
import {watchLobbyPresence} from '../src/lobby-presence.js';
import {REJOIN_WINDOW_MS} from '../server/match-presence.js';

const projectId = 'demo-bombast';
const presenceURL = process.env.FIREBASE_DATABASE_EMULATOR_HOST && process.env.BOMBAST_PRESENCE_DATABASE_URL;
const apps = [];

async function guest(label, authenticated = true) {
  const app = initializeApp({projectId, apiKey: 'demo-key', ...(presenceURL && {databaseURL: presenceURL})}, label);
  apps.push(app);
  const auth = initializeAuth(app, {persistence: inMemoryPersistence});
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true});
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const functions = getFunctions(app, 'us-central1');
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  const api = httpsCallable(functions, 'bombastMatch');
  const user = authenticated ? (await signInAnonymously(auth)).user : null;
  return {app, uid: user?.uid, db, call: async (operation, data) => (await api({operation, ...data})).data};
}

const updateRef = (db, uid, match, revision) => doc(db, 'matchFeeds', uid, 'matches', match, 'updates', String(revision));
const spectatorRef = (db, match, revision) => doc(db, 'spectatorFeeds', match, 'updates', String(revision));
const command = (round, cell) => ({id: `stay-${round}-${cell}`, type: 'commit', round, cell});

function watchRevision(ref, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('The Firestore listener timed out.')), timeoutMs);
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

async function checkLobbyPresence(lobby, host, guest, spectator, outsider) {
  const matchId = lobby.id;
  const authorize = (viewer, spectator = false) => viewer.call('lobby-presence', {matchId, spectator});
  const seatsPath = `lobbyPresence/${matchId}/seats`;
  const uninvited = getDatabase(outsider.app);
  connectDatabaseEmulator(uninvited, '127.0.0.1', 9000);
  try {
    await assert.rejects(authorize(outsider), {code: 'functions/not-found'});
    await assert.rejects(getPresence(ref(uninvited, seatsPath)), /Permission denied/i);
  } finally {
    goOffline(uninvited);
  }
  const [owner, member, observer] = await Promise.all([authorize(host), authorize(guest), authorize(spectator, true)]);
  assert.deepEqual([owner, member, observer], [
    {enabled: true, presenceId: lobby.presenceIds[0]}, {enabled: true, presenceId: lobby.presenceIds[1]},
    {enabled: true, presenceId: null},
  ]);
  await host.call('spectate', {code: lobby.joinCode});
  assert.deepEqual(await authorize(host, true), {enabled: true, presenceId: null});
  let active = null;
  let onChange = () => {};
  function waitForGuests(expected) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Lobby presence did not update.')), 10000);
      onChange = () => {
        if (!active?.includes(owner.presenceId) || active.includes(member.presenceId) !== expected) return;
        clearTimeout(timer);
        resolve();
      };
      onChange();
    });
  }
  const stopHost = watchLobbyPresence(host.app, true, matchId, owner.presenceId, seats => {
    active = seats;
    onChange();
  });
  const stopGuest = watchLobbyPresence(guest.app, true, matchId, member.presenceId, () => {});
  const stopSpectator = watchLobbyPresence(spectator.app, true, matchId, observer.presenceId, () => {});
  try {
    await waitForGuests(true);
    const wrongSeat = ref(getDatabase(guest.app), `${seatsPath}/${owner.presenceId}/${'X'.repeat(20)}`);
    await assert.rejects(set(wrongSeat, true), /PERMISSION_DENIED/i);
    const spectatorSeat = ref(getDatabase(spectator.app), `${seatsPath}/spectator/${'X'.repeat(20)}`);
    await assert.rejects(set(spectatorSeat, true), /PERMISSION_DENIED/i);
    const removal = watchRevision(updateRef(host.db, host.uid, matchId, lobby.revision + 1));
    stopGuest();
    await waitForGuests(false);
    assert.equal((await removal).players.length, 1);
    await assert.rejects(host.call('start', {matchId}), {code: 'functions/failed-precondition'});
    const rejoined = await guest.call('join', {code: lobby.joinCode, syncPlayback: true});
    const grant = await authorize(guest);
    assert.notEqual(grant.presenceId, member.presenceId);
    member.presenceId = grant.presenceId;
    const stopRejoined = watchLobbyPresence(guest.app, true, matchId, grant.presenceId, () => {});
    try {
      await waitForGuests(true);
      const watchingStart = watchRevision(spectatorRef(spectator.db, lobby.id, rejoined.revision + 1));
      const started = await host.call('start', {matchId});
      assert.equal(started.count, 2);
      assert.equal((await watchingStart).status, 'playing');
      stopRejoined();
      await waitForGuests(false);
      const reopened = await guest.call('join', {code: lobby.joinCode});
      assert.equal(reopened.seat, 1);
      assert.equal(reopened.view.players[1].hp, 10);
      const stopLive = watchLobbyPresence(guest.app, true, matchId, grant.presenceId, () => {});
      try { await waitForGuests(true); } finally { stopLive(); }
      if (process.env.BOMBAST_VERIFY_DEADLINE === 'true') {
        await waitForGuests(false);
        const observed = Date.now();
        const result = watchRevision(updateRef(host.db, host.uid, matchId, started.revision + 1), REJOIN_WINDOW_MS + 25000);
        // The Tasks emulator dispatches immediately. Invoke the handler again once the stored deadline has passed.
        await new Promise(resolve => setTimeout(resolve, REJOIN_WINDOW_MS));
        const dispatch = await fetch(`http://127.0.0.1:5001/${projectId}/us-central1/bombastReconnectDeadline`, {
          method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({data: {matchId}}),
        });
        assert.ok(dispatch.ok, `Deadline handler returned HTTP ${dispatch.status}`);
        const final = await result;
        assert.ok(Date.now() - observed >= REJOIN_WINDOW_MS - 1500);
        assert.equal(final.view.winner, 0);
        assert.equal(final.view.players[1].hp, 0);
        assert.ok(final.events.some(event => event.type === 'eliminate' && event.reason === 'disconnect'));
        console.log('Verified the full 90-second window and the remaining player’s win via the emulated deadline handler.');
      }
    } finally { stopRejoined(); }
  } finally {
    stopGuest();
    stopHost();
    stopSpectator();
  }
  console.log('Verified guest removal and rejoining in the lobby, then seat retention and reconnect in the live match.');
}

try {
  const [visitor, host, a, b, c, outsider] = await Promise.all([
    guest('unsigned', false), guest('host'), guest('guest-a'), guest('guest-b'), guest('guest-c'), guest('outsider'),
  ]);
  await assert.rejects(visitor.call('create', {count: 4}), {code: 'functions/unauthenticated'});
  const created = await host.call('create', {count: 4, name: 'Host', syncPlayback: true});
  const matchId = created.id;
  assert.equal(created.status, 'waiting');
  await assert.rejects(getDocFromServer(spectatorRef(outsider.db, matchId, 0)), {code: 'permission-denied'});
  const watching = await outsider.call('spectate', {code: created.joinCode});
  assert.equal(watching.seat, null);
  assert.equal(watching.status, 'waiting');
  assert.equal((await getDocFromServer(spectatorRef(outsider.db, matchId, 0))).data().seat, null);
  await assert.rejects(setDoc(spectatorRef(outsider.db, matchId, 1), {revision: 1}), {code: 'permission-denied'});
  const seats = [host];
  for (const [index, user] of [a, b, c].entries()) {
    const joined = await user.call('join', {
      code: index === 1 ? created.joinCode : created.inviteCode, name: `Guest ${index + 1}`, syncPlayback: true,
    });
    assert.equal(joined.seat, index + 1);
    seats.push(user);
  }
  await assert.rejects(outsider.call('join', {code: created.joinCode}), error =>
    error.code === 'functions/failed-precondition' && error.message.startsWith('This game is full.'));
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
  const spectatorPending = (await getDocFromServer(spectatorRef(outsider.db, matchId, pending.revision))).data();
  assert.equal(spectatorPending.ownCommit, null);
  assert.deepEqual(spectatorPending.view.legal, []);
  await assert.rejects(a.call('updates', {matchId, after: 0, spectator: true}), {code: 'functions/not-found'});
  await assert.rejects(getDocFromServer(spectatorRef(a.db, matchId, pending.revision)), {code: 'permission-denied'});
  await assert.rejects(outsider.call('submit', {matchId, command: command(1, 48)}), {code: 'functions/not-found'});

  const live = watchRevision(updateRef(a.db, a.uid, matchId, pending.revision + 1));
  const spectatorLive = watchRevision(spectatorRef(outsider.db, matchId, pending.revision + 1));
  const request = {matchId, command: command(1, corners[3])};
  const [final, duplicate, observed] = await Promise.all([c.call('submit', request), c.call('submit', request), live]);
  assert.deepEqual(final, duplicate);
  assert.equal(observed.view.round, 2);
  assert.deepEqual(observed.events.find(event => event.type === 'reveal').moves.map(move => move.to), corners);
  assert.deepEqual(observed.view.board, final.view.board);
  assert.deepEqual((await spectatorLive).events, observed.events);
  const missedBySpectator = await outsider.call('updates', {matchId, after: pending.revision, spectator: true});
  assert.deepEqual(missedBySpectator.map(update => update.revision), [final.revision]);
  assert.ok(observed.publishedAt.toMillis() > 0);
  const hostReveal = await getDocFromServer(updateRef(host.db, host.uid, matchId, final.revision));
  assert.equal(hostReveal.data().publishedAt.toMillis(), observed.publishedAt.toMillis());
  await disableNetwork(a.db);
  const after = recovered.revision - 1;
  const missed = await a.call('updates', {matchId, after});
  assert.deepEqual(missed.map(update => update.revision), [after + 1, after + 2]);
  assert.equal(missed[0].ownCommit, corners[1]);
  assert.equal(missed[1].publishedAt, new Date(observed.publishedAt.toMillis()).toISOString());
  assert.deepEqual(await outsider.call('updates', {matchId, after}), []);
  assert.deepEqual(observed.playback.pending, [0, 1, 2, 3]);
  const finish = user => user.call('finish-playback', {matchId, revision: final.revision});
  await assert.rejects(finish(outsider), {code: 'functions/not-found'});
  await Promise.all(seats.slice(0, 3).map(finish));
  await assert.rejects(a.call('submit', {matchId, command: command(2, corners[1])}), {code: 'functions/failed-precondition'});
  await finish(c);
  const next = await a.call('submit', {matchId, command: command(2, corners[1])});
  const offline = await Promise.all([recovered.revision, final.revision, next.revision].map(async revision =>
    (await getDocFromServer(updateRef(host.db, host.uid, matchId, revision))).data()));
  assert.equal(offline[0].ownCommit, 0);
  assert.ok(offline[1].events.some(event => event.type === 'reveal'));
  assert.deepEqual(offline[2].view.ready, [false, true, false, false]);

  const renamed = await a.call('rename', {matchId, name: 'Baron Crouton'});
  const [playerRename, spectatorRename] = await Promise.all([
    getDocFromServer(updateRef(host.db, host.uid, matchId, renamed.revision)),
    getDocFromServer(spectatorRef(outsider.db, matchId, renamed.revision)),
  ]);
  for (const update of [playerRename, spectatorRename]) {
    assert.equal(update.data().view.players[1].name, 'Baron Crouton');
    assert.equal(update.data().ownCommit, null);
  }
  const hostRejoined = await host.call('join', {code: created.joinCode});
  const guestRejoined = await a.call('join', {code: created.joinCode, name: 'Ignored on rejoin'});
  assert.equal(hostRejoined.seat, 0);
  assert.equal(hostRejoined.view.round, 2);
  assert.equal(guestRejoined.seat, 1);
  assert.equal(guestRejoined.players[1], 'Baron Crouton');
  assert.equal(guestRejoined.ownCommit, corners[1]);
  await assert.rejects(outsider.call('rename', {matchId, name: 'Imposter'}), {code: 'functions/not-found'});

  const lobby = await host.call('create', {name: 'Open lobby', syncPlayback: true});
  assert.match(lobby.joinCode, /^[A-Z]{4}(?:-[A-Z]{4}){2}$/);
  await assert.rejects(host.call('start', {matchId: lobby.id}), {code: 'functions/failed-precondition'});
  const seated = await b.call('join', {code: lobby.joinCode, syncPlayback: true});
  assert.equal(seated.status, 'waiting');
  await outsider.call('spectate', {code: lobby.joinCode});
  await assert.rejects(b.call('start', {matchId: lobby.id}), {code: 'functions/failed-precondition'});
  if (presenceURL) await checkLobbyPresence({...seated, joinCode: lobby.joinCode}, host, b, outsider, c);
  else {
    const watchingStart = watchRevision(spectatorRef(outsider.db, lobby.id, seated.revision + 1));
    const started = await host.call('start', {matchId: lobby.id});
    assert.equal(started.count, 2);
    assert.equal((await watchingStart).status, 'playing');
  }
  await assert.rejects(c.call('join', {code: lobby.joinCode}), {code: 'functions/failed-precondition'});
  console.log('Verified open lobbies, letters-only invites, spectator playback, synchronized rounds, rejoining, and persistent names.');
} finally {
  await Promise.all(apps.map(deleteApp));
}

// The Realtime Database SDK can keep background timers alive in Node after teardown.
if (presenceURL) process.exit(0);
