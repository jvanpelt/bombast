import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createFirestoreMatchStore} from '../server/firestore-match-store.js';
import {createMatchService} from '../server/match-service.js';
import {expiredConnections, presenceFromSnapshot} from '../server/match-presence.js';
import {buildPlayback} from '../src/playback.js';
import {formatInviteEntry, inviteInput, matchCommand} from '../src/multiplayer-client.js';

function testDatabase() {
  const documents = new Map();
  const snapshot = id => {
    const value = documents.get(id);
    return {data: () => structuredClone(value)};
  };
  return {
    doc: id => ({id, get: () => snapshot(id)}),
    async runTransaction(run) {
      // Retry against the latest value if a concurrent transaction changes the document.
      while (true) {
        let read;
        const writes = [];
        const value = await run({
          get: ({id}) => {
            read = {id, value: documents.get(id)};
            return snapshot(id);
          },
          set: ({id}, next) => { writes.push({id, next}); },
          create: ({id}, next) => { writes.push({id, next, create: true}); },
        });
        if (read && documents.get(read.id) !== read.value) continue;
        for (const write of writes) if (write.create) assert.ok(!documents.has(write.id));
        for (const write of writes) documents.set(write.id, structuredClone(write.next));
        return value;
      }
    },
  };
}

function fixture(options) {
  const db = testDatabase();
  const store = createFirestoreMatchStore(db);
  return {db, store, service: createMatchService(store, options)};
}

async function start(service, syncPlayback = false) {
  const host = await service.create('host-uid', 'Pip', 2, syncPlayback);
  await service.join('guest-uid', host.inviteCode, 'Flint', syncPlayback);
  return host.id;
}

const commit = (id, cell, round = 1) => ({id, type: 'commit', cell, round});

test('presence waits for the last tab and measures the reconnect window from its disconnect', () => {
  const {connected, disconnected} = presenceFromSnapshot({
    host: {old: 100, open: true}, guest: {old: 100, last: 200},
  });
  assert.deepEqual(connected, new Set(['host']));
  assert.deepEqual(expiredConnections(disconnected, 90_199), new Set());
  assert.deepEqual(expiredConnections(disconnected, 90_200), new Set(['guest']));
});

test('an open lobby removes the disconnected guest and retains the host and remaining seat identities', async () => {
  const {service} = fixture();
  const {id, joinCode} = await service.create('host');
  const first = await service.join('first', joinCode);
  const second = await service.join('second', joinCode);
  await service.handleDisconnects(id, new Set([first.presenceIds[0], first.presenceIds[1]]), new Set(), false);
  const remaining = await service.read('second', id);
  assert.equal(remaining.seat, 1);
  assert.deepEqual(remaining.presenceIds, [first.presenceIds[0], second.presenceIds[2]]);
  await assert.rejects(service.read('first', id), {code: 'not-found'});
  const rejoined = await service.join('first', joinCode);
  assert.notEqual(rejoined.presenceIds[2], first.presenceIds[1]);
  const started = await service.start('host', id, new Set([second.presenceIds[2]]));
  assert.deepEqual(started.presenceIds, remaining.presenceIds);
});

test('a disconnect deadline resumes a blocked four-player round and releases playback after elimination', async () => {
  const {service} = fixture();
  const {id, joinCode} = await service.create('host', 'Host', undefined, true);
  for (const uid of ['one', 'two', 'three']) await service.join(uid, joinCode, uid, true);
  const {presenceIds} = await service.start('host', id);
  const connected = new Set(presenceIds.slice(0, 3));
  await service.submit('host', id, commit('host-stays', 0));
  await service.submit('one', id, commit('one-stays', 48));
  await service.submit('two', id, commit('two-stays', 6));
  await service.handleDisconnects(id, new Set([presenceIds[3]]), connected, true);
  const resumed = await service.read('host', id);
  assert.equal(resumed.view.players[3].hp, 0);
  assert.equal(resumed.view.round, 2);
  assert.deepEqual(resumed.playback.pending, [0, 1, 2]);
  assert.deepEqual(resumed.events[0], {type: 'eliminate', player: 3, reason: 'disconnect'});
  await service.handleDisconnects(id, new Set([presenceIds[3]]), connected, true);
  assert.equal((await service.read('host', id)).revision, resumed.revision);
  await service.handleDisconnects(id, new Set([presenceIds[2]]), connected, true);
  assert.deepEqual((await service.read('host', id)).playback.pending, [0, 1]);
});

test('a live disconnect awards the only remaining player and abandonment leaves no winner', async () => {
  const {service} = fixture();
  for (const bothDisconnect of [false, true]) {
    const {id, joinCode} = await service.create('host');
    await service.join('guest', joinCode);
    const {presenceIds} = await service.start('host', id);
    const connected = new Set(bothDisconnect ? [] : [presenceIds[0]]);
    await service.handleDisconnects(id, new Set([presenceIds[1]]), connected, true);
    if (bothDisconnect) {
      assert.equal((await service.read('host', id)).status, 'playing');
      await service.handleDisconnects(id, new Set(presenceIds), connected, true);
    }
    const result = await service.read('host', id);
    assert.equal(result.status, 'ended');
    assert.equal(result.view.winner, bothDisconnect ? null : 0);
  }
});

test('players requesting a rematch together enter one fresh lobby and keep their names', async () => {
  const {db, service} = fixture();
  const previous = await service.create('host', 'Pip');
  const {id, joinCode} = previous;
  await service.join('guest', joinCode, 'Clank');
  await service.spectate('viewer', joinCode);
  const started = await service.start('host', id);
  await assert.rejects(service.rematch('host', id), /Finish this game/);
  await service.handleDisconnects(id, new Set([started.presenceIds[1]]), new Set([started.presenceIds[0]]), true);
  await assert.rejects(service.rematch('viewer', id), {code: 'not-found'});
  const [host, guest] = await Promise.all([service.rematch('host', id, true), service.rematch('guest', id, true)]);
  assert.equal(host.id, guest.id);
  assert.notEqual(host.id, id);
  assert.equal(host.status, 'waiting');
  assert.equal(guest.status, 'waiting');
  assert.deepEqual(new Set([host.seat, guest.seat]), new Set([0, 1]));
  const owner = host.seat === 0 ? host : guest;
  const other = host.seat === 0 ? guest : host;
  assert.ok(owner.joinCode && owner.joinCode !== joinCode);
  assert.equal(other.joinCode, undefined);
  assert.deepEqual(new Set((await service.read('host', host.id)).players), new Set(['Pip', 'Clank']));
  assert.equal((await service.rematch('host', id, true)).id, host.id);
  const replay = await service.start(host.seat === 0 ? 'host' : 'guest', host.id);
  assert.equal(replay.view.round, 1);
  assert.deepEqual(replay.view.players.map(player => player.hp), [10, 10]);
  assert.equal((await service.read('host', id)).view.winner, 0);
  const final = (await db.doc(`matchFeeds/host/matches/${id}/updates/${started.revision + 1}`).get()).data();
  assert.equal(final.rematch, undefined);
});

test('Firestore revisions publish each seat’s own move without publishing hidden state', async () => {
  const {db, service, store} = fixture();
  const id = await start(service);
  await service.submit('host-uid', id, commit('opening', 1));
  const revision = async (uid, number) => (await db.doc(`matchFeeds/${uid}/matches/${id}/updates/${number}`).get()).data();
  const [host, guest, outsider] = await Promise.all([
    revision('host-uid', 2), revision('guest-uid', 2), revision('outsider-uid', 2),
  ]);
  assert.equal(host.ownCommit, 1);
  assert.equal(guest.ownCommit, null);
  assert.equal(outsider, undefined);
  assert.deepEqual(guest.events, [{type: 'commit', player: 0}]);
  assert.deepEqual(guest.view.ready, [true, false]);
  const {state} = await store.read(id);
  assert.match(state.randomKey, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(guest).includes(state.randomKey));
  assert.equal((await revision('host-uid', 1)).ownCommit, null);
});

test('an invite seats one guest, rejects other identities, and supports retry', async () => {
  const {service, store} = fixture();
  const host = await service.create('host-uid', ' Pip ', 2);
  assert.equal(host.status, 'waiting');
  assert.deepEqual(host.players, ['Pip']);
  const stored = await store.read(host.id);
  assert.ok(!JSON.stringify(stored).includes(host.inviteCode.split('.')[1]));
  await assert.rejects(service.read(null, host.id), {code: 'unauthenticated'});
  await assert.rejects(service.read('uninvited', host.id), {code: 'not-found'});
  assert.deepEqual(await service.join('host-uid', host.joinCode), {
    ...await service.read('host-uid', host.id), joinCode: host.joinCode,
  });
  await assert.rejects(service.submit('host-uid', host.id, commit('early', 0)), {code: 'failed-precondition'});

  const guest = await service.join('guest-uid', host.inviteCode, 'Flint');
  assert.equal(guest.seat, 1);
  assert.equal(guest.status, 'playing');
  assert.deepEqual(guest.view.players.map(player => player.name), ['Pip', 'Flint']);
  assert.deepEqual(await service.join('guest-uid', host.inviteCode), guest);
  assert.ok(!JSON.stringify(guest).includes('-uid'));
  await assert.rejects(service.join('other-uid', host.inviteCode), /game is full/);
  await assert.rejects(service.submit('other-uid', host.id, commit('outsider', 0)), {code: 'not-found'});
});

test('expired invites cannot be redeemed and simultaneous guests cannot claim the same seat', async () => {
  let time = 0;
  const {service} = fixture({now: () => time});
  const old = await service.create('host-uid');
  time = old.inviteExpiresAt;
  await assert.rejects(service.join('guest-uid', old.joinCode), /invite has expired/);

  const host = await service.create('host-uid', undefined, 2);
  const results = await Promise.allSettled([
    service.join('first-uid', host.inviteCode),
    service.join('second-uid', host.inviteCode),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.match(results.find(result => result.status === 'rejected').reason.message, /game is full/);
});

test('host and guest use the original code to reclaim their seats in a later round', async () => {
  let time = 0;
  const {service} = fixture({now: () => time});
  const host = await service.create('host-uid', 'Pip', 2);
  const {id, joinCode} = host;
  await service.join('guest-uid', joinCode, 'Flint');
  await service.submit('host-uid', id, commit('host-first', 0));
  await service.submit('guest-uid', id, commit('guest-first', 48));
  await service.submit('host-uid', id, commit('host-second', 0, 2));
  time = host.inviteExpiresAt;

  const [rejoinedHost, rejoinedGuest] = await Promise.all([
    service.join('host-uid', joinCode.toLowerCase()), service.join('guest-uid', joinCode),
  ]);
  assert.equal(rejoinedHost.joinCode, joinCode);
  assert.equal(rejoinedHost.seat, 0);
  assert.equal(rejoinedHost.ownCommit, 0);
  assert.equal(rejoinedGuest.seat, 1);
  assert.equal(rejoinedGuest.ownCommit, null);
  assert.equal(rejoinedHost.view.round, 2);
  assert.equal(rejoinedGuest.view.round, 2);
  assert.equal(rejoinedHost.revision, rejoinedGuest.revision);
  assert.deepEqual(rejoinedGuest.players, ['Pip', 'Flint']);
  await assert.rejects(service.join('another-browser', joinCode), /game is full/);
});

test('multiplayer renames reach players and spectators and preserve moves and playback', async () => {
  const {db, service} = fixture();
  const host = await service.create('host-uid', 'Pip', 2, true);
  const {id, joinCode} = host;
  await service.join('guest-uid', joinCode, 'Flint', true);
  await service.spectate('observer', joinCode);
  const move = commit('host-first', 0);
  const first = await service.submit('host-uid', id, move);
  await assert.rejects(service.rename('observer', id, 'Imposter'), {code: 'not-found'});
  await assert.rejects(service.rename('host-uid', id, 'X'.repeat(25)), {code: 'invalid-argument'});
  const renamed = await service.rename('host-uid', id, '  Baron Crouton  ');
  assert.equal(renamed.seat, 0);
  assert.equal(renamed.revision, first.revision + 1);
  assert.equal(renamed.ownCommit, 0);
  assert.deepEqual(renamed.events, []);
  assert.deepEqual(renamed.view.ready, first.view.ready);
  for (const path of [`matchFeeds/guest-uid/matches/${id}`, `spectatorFeeds/${id}`]) {
    const update = (await db.doc(`${path}/updates/${renamed.revision}`).get()).data();
    assert.equal(update.players[0], 'Baron Crouton');
    assert.equal(update.view.players[0].name, 'Baron Crouton');
    assert.equal(update.ownCommit, null);
  }
  assert.deepEqual(await service.submit('host-uid', id, move), renamed);
  assert.deepEqual(await service.rename('host-uid', id, 'Baron Crouton'), renamed);
  assert.equal((await service.join('host-uid', joinCode, 'Ignored on rejoin')).players[0], 'Baron Crouton');

  const resolved = await service.submit('guest-uid', id, commit('guest-first', 48));
  const cleared = await service.rename('guest-uid', id, '');
  assert.equal(cleared.players[1], 'Player 2');
  assert.deepEqual(cleared.playback, resolved.playback);
  await service.finishPlayback('host-uid', id, resolved.revision);
  await service.finishPlayback('guest-uid', id, resolved.revision);
  assert.equal((await service.read('guest-uid', id)).playback, null);
});

test('the host sets the player count and a three-player match waits for its last seat', async () => {
  const {service} = fixture();
  for (const count of [1, 5, 2.5, '4', null]) {
    await assert.rejects(service.create('host-uid', 'Pip', count), {code: 'invalid-argument'});
  }
  const host = await service.create('host-uid', 'Pip', 3);
  assert.match(host.joinCode, /^[A-Z0-9]{4}(?:-[A-Z0-9]{4}){2}$/);
  assert.ok(!JSON.stringify(await service.read('host-uid', host.id)).includes(host.joinCode));
  await assert.rejects(service.join('second-uid', 'this is wrong'), {code: 'not-found'});
  const first = await service.join('first-uid', host.joinCode.toLowerCase().replaceAll('-', ' '));
  assert.equal(first.count, 3);
  assert.equal(first.status, 'waiting');
  assert.equal(first.view, null);
  assert.deepEqual(first.players, ['Pip', 'Player 2']);
  assert.deepEqual(await service.join('first-uid', host.inviteCode), first);
  await assert.rejects(service.submit('first-uid', host.id, commit('too-early', 48)), {code: 'failed-precondition'});
  const second = await service.join('second-uid', host.inviteCode);
  assert.deepEqual(await service.join('second-uid', host.joinCode), second);
  assert.equal(second.status, 'playing');
  assert.deepEqual(second.view.players.map(player => player.pos), [0, 48, 6]);
  assert.equal((await service.read('host-uid', host.id)).status, 'playing');
});

test('the same invite fills exactly three guest seats even with concurrent joins and retries', async () => {
  const {service} = fixture();
  const host = await service.create('host-uid', 'Pip', 4);
  const uids = ['first-uid', 'second-uid', 'first-uid', 'third-uid', 'fourth-uid'];
  const results = await Promise.allSettled(uids.map((uid, index) =>
    service.join(uid, index % 2 ? host.inviteCode : host.joinCode)));
  const joined = results.filter(result => result.status === 'fulfilled');
  assert.deepEqual([...new Set(joined.map(result => result.value.seat))].sort(), [1, 2, 3]);
  assert.equal(results[0].value.seat, results[2].value.seat);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  assert.match(results.find(result => result.status === 'rejected').reason.message, /game is full/);
  const ready = await service.read('host-uid', host.id);
  assert.equal(ready.revision, 3);
  assert.deepEqual(ready.view.players.map(player => player.pos), [0, 48, 6, 42]);
  await assert.rejects(service.join('late-uid', host.inviteCode), /game is full/);
});

test('the host can start an open lobby with two, three, or four joined players', async () => {
  const {service} = fixture();
  for (const count of [2, 3, 4]) {
    const host = await service.create('host-uid', 'Pip');
    const {id, joinCode} = host;
    assert.equal(host.count, 4);
    assert.ok(host.openLobby);
    assert.match(joinCode, /^[A-Z]{4}(?:-[A-Z]{4}){2}$/);
    await assert.rejects(service.start('host-uid', id), /At least two players/);
    for (let seat = 1; seat < count; seat++) {
      const guest = await service.join(`guest-${seat}`, joinCode);
      assert.equal(guest.status, 'waiting');
      assert.equal(guest.view, null);
    }
    await service.spectate('spectator', joinCode);
    await assert.rejects(service.start('guest-1', id), /Only the host/);
    await assert.rejects(service.start('spectator', id), {code: 'not-found'});
    if (count === 4) await assert.rejects(service.join('extra', joinCode), /game is full/);
    const [started, duplicate] = await Promise.all([service.start('host-uid', id), service.start('host-uid', id)]);
    assert.deepEqual(started, duplicate);
    assert.equal(started.revision, count);
    assert.equal(started.status, 'playing');
    assert.equal(started.count, count);
    assert.equal(started.view.players.length, count);
    assert.equal((await service.read('spectator', id, true)).view.players.length, count);
    assert.equal((await service.join('guest-1', joinCode)).seat, 1);
    await assert.rejects(service.join('late', joinCode), /already started/);
    assert.equal((await service.spectate('late', joinCode)).seat, null);
  }
});

test('a guest racing the host start is either seated before kickoff or refused', async () => {
  const {service} = fixture();
  const {id, joinCode} = await service.create('host-uid');
  await service.join('first', joinCode);
  const [start, join] = await Promise.allSettled([service.start('host-uid', id), service.join('late', joinCode)]);
  assert.equal(start.status, 'fulfilled');
  const started = start.value;
  const seated = join.status === 'fulfilled';
  assert.equal(started.count, seated ? 3 : 2);
  if (seated) assert.equal(join.value.seat, 2);
  else assert.match(join.reason.message, /already started/);
  assert.deepEqual(await service.read('host-uid', id), started);
});

test('manual invite entry groups letters, removes extra dashes, and preserves old codes and links', () => {
  assert.deepEqual(formatInviteEntry('abCDefgHjkmn'), {value: 'ABCD-EFGH-JKMN', caret: 14});
  assert.deepEqual(formatInviteEntry('ABCD--EFGH---JKMN--'), {value: 'ABCD-EFGH-JKMN', caret: 14});
  assert.deepEqual(formatInviteEntry('ABCDeFGH-JKMN', 5), {value: 'ABCD-EFGH-JKMN', caret: 6});
  assert.equal(formatInviteEntry('a1 2b cd3e 4f5g').value, 'A12B-CD3E-4F5G');
  const link = 'https://example.com/#join=OLD1-CODE-ABCD';
  assert.equal(formatInviteEntry(link).value, link);
  assert.equal(inviteInput(link), 'OLD1-CODE-ABCD');
});

test('a four-player round reveals together and the next round waits only for survivors', async () => {
  const {service, store} = fixture();
  const uids = ['host-uid', 'guest-a', 'guest-b', 'guest-c'];
  const {id, inviteCode} = await service.create(uids[0], 'Pip', 4, true);
  for (const uid of uids.slice(1)) await service.join(uid, inviteCode, undefined, true);
  await store.transact(id, match => {
    match.state.board.fill(null);
    match.state.board[43] = 'mine';
    match.state.players[3].hp = 1;
    return {next: match};
  });

  const cells = [1, 47, 5, 43];
  const commands = cells.map((cell, seat) => commit(`opening-${seat}`, cell));
  await Promise.all(uids.slice(0, 3).map((uid, seat) => service.submit(uid, id, commands[seat])));
  const waiting = await service.read(uids[3], id);
  assert.deepEqual(waiting.view.ready, [true, true, true, false]);
  assert.deepEqual(waiting.view.players.map(player => player.pos), [0, 48, 6, 42]);
  assert.equal(waiting.ownCommit, null);
  assert.deepEqual(Object.keys(waiting.events[0]).sort(), ['player', 'type']);

  const [resolved, retry] = await Promise.all([
    service.submit(uids[3], id, commands[3]),
    service.submit(uids[3], id, commands[3]),
  ]);
  assert.deepEqual(resolved, retry);
  assert.equal(resolved.revision, waiting.revision + 1);
  assert.equal(resolved.events.filter(event => event.type === 'reveal').length, 1);
  assert.deepEqual(resolved.events.find(event => event.type === 'reveal').moves.map(move => move.to), cells);
  assert.equal(resolved.view.players[3].hp, 0);
  assert.equal(resolved.view.round, 2);
  assert.deepEqual(resolved.playback, {revision: resolved.revision, pending: [0, 1, 2]});
  assert.deepEqual(resolved.view.legal, []);
  await assert.rejects(service.finishPlayback('outsider', id, resolved.revision), {code: 'not-found'});
  await service.finishPlayback(uids[3], id, resolved.revision);
  assert.deepEqual((await service.read(uids[0], id)).playback.pending, [0, 1, 2]);
  await Promise.all([uids[0], uids[1], uids[0]].map(uid => service.finishPlayback(uid, id, resolved.revision)));
  const stillWaiting = await service.read(uids[0], id);
  assert.equal(stillWaiting.revision, resolved.revision + 2);
  assert.deepEqual(stillWaiting.playback.pending, [2]);
  await assert.rejects(service.submit(uids[0], id, commit('too-early', cells[0], 2)), /Waiting for everyone/);
  await service.finishPlayback(uids[2], id, resolved.revision);
  assert.equal((await service.read(uids[0], id)).playback, null);
  await assert.rejects(service.submit(uids[3], id, commit('eliminated', cells[3], 2)), {code: 'failed-precondition'});

  const nextRound = await Promise.all(uids.slice(0, 3).map((uid, seat) =>
    service.submit(uid, id, commit(`survivor-${seat}`, cells[seat], 2))));
  const reveals = nextRound.flatMap(snapshot => snapshot.events.filter(event => event.type === 'reveal'));
  assert.equal(reveals.length, 1);
  assert.deepEqual(reveals[0].moves.map(move => move.player), [0, 1, 2]);
});

test('the other player sees readiness alone until both moves are committed', async () => {
  const {service} = fixture();
  const id = await start(service);
  const guestBefore = await service.read('guest-uid', id);
  const first = await service.submit('host-uid', id, {...commit('opening', 1), player: 1, hp: 100});
  assert.equal(first.ownCommit, 1);
  assert.equal(first.view.players[0].hp, 10);
  assert.deepEqual(first, await service.submit('host-uid', id, commit('opening', 1)));
  await assert.rejects(service.submit('host-uid', id, commit('opening', 7)), {code: 'invalid-argument'});

  const guest = await service.read('guest-uid', id);
  assert.deepEqual(guest.view, {...guestBefore.view, ready: [true, false]});
  assert.equal(guest.ownCommit, null);
  assert.deepEqual(guest.events, [{type: 'commit', player: 0}]);
  for (const key of ['deck', 'discard', 'seed', 'dice', 'commits']) assert.ok(!(key in guest.view));

  const last = await service.submit('guest-uid', id, commit('guest-opening', 48));
  assert.deepEqual(last.events.find(event => event.type === 'reveal').moves, [
    {player: 0, from: 0, to: 1}, {player: 1, from: 48, to: 48},
  ]);
  await assert.rejects(service.submit('host-uid', id, commit('stale', 7)), {code: 'failed-precondition'});
});

test('concurrent commits and a duplicate request resolve the round once', async () => {
  const {service} = fixture();
  const id = await start(service);
  const [host, guest, retry] = await Promise.all([
    service.submit('host-uid', id, commit('host-commit', 0)),
    service.submit('guest-uid', id, commit('guest-commit', 48)),
    service.submit('guest-uid', id, commit('guest-commit', 48)),
  ]);
  assert.deepEqual(guest, retry);
  assert.equal(host.revision + 1, guest.revision);
  assert.equal(guest.view.round, 2);
  assert.equal(guest.events.filter(event => event.type === 'reveal').length, 1);
  assert.equal((await service.read('host-uid', id)).revision, guest.revision);
});

test('pending choices survive a reconnect and only the acting seat can play them', async () => {
  const {service, store} = fixture();
  const id = await start(service);
  await store.transact(id, match => {
    match.state.board.fill(null);
    match.state.board[1] = match.state.board[20] = 'portal';
    return {next: match};
  });

  await service.submit('host-uid', id, commit('portal-move', 1));
  const guest = await service.submit('guest-uid', id, commit('wait', 48));
  const reconnected = createMatchService(store);
  const host = await reconnected.read('host-uid', id);
  const action = {id: 'portal-exit', type: 'choose', choice: host.view.choice.id, round: 1, cell: 20};
  assert.equal(host.view.choice.type, 'portal');
  assert.deepEqual(host.view.legal, [20]);
  assert.deepEqual(guest.view.legal, []);
  assert.ok(!('options' in guest.events.find(event => event.type === 'choice')));
  await assert.rejects(reconnected.submit('guest-uid', id, action), {code: 'failed-precondition'});
  const resolved = await reconnected.submit('host-uid', id, action);
  assert.equal(resolved.view.players[0].pos, 20);
  assert.equal(resolved.view.round, 2);
});

test('spectators watch waiting and full matches without taking a seat or submitting actions', async () => {
  const {db, service, store} = fixture();
  const host = await service.create('host-uid', 'Pip', 2, true);
  const snapshot = async revision => (await db.doc(`spectatorFeeds/${host.id}/updates/${revision}`).get()).data();
  const watch = uid => service.read(uid, host.id, true);
  await assert.rejects(watch('observer'), {code: 'not-found'});
  await assert.rejects(service.updates('observer', host.id, 0, true), {code: 'not-found'});
  await assert.rejects(service.spectate('observer', 'invalid'), {code: 'not-found'});

  const [waiting, hostWatching] = await Promise.all([
    service.spectate('observer', host.joinCode), service.spectate('host-uid', host.joinCode),
  ]);
  assert.deepEqual(waiting, hostWatching);
  assert.deepEqual(await snapshot(0), waiting);
  assert.equal(waiting.seat, null);
  assert.equal(waiting.status, 'waiting');
  assert.deepEqual(waiting.players, ['Pip']);
  assert.equal((await service.read('host-uid', host.id)).seat, 0);

  await service.join('guest-uid', host.joinCode, 'Flint', true);
  const full = await service.spectate('late-observer', host.inviteCode);
  assert.equal(full.status, 'playing');
  assert.deepEqual(full.players, ['Pip', 'Flint']);
  assert.deepEqual(full.view.legal, []);
  await store.transact(host.id, match => {
    match.state.board.fill(null);
    match.state.board[1] = match.state.board[20] = 'portal';
    return {next: match};
  });

  const first = await service.submit('host-uid', host.id, commit('portal-move', 1));
  const masked = await snapshot(first.revision);
  assert.equal(masked.ownCommit, null);
  assert.deepEqual(masked.view.ready, [true, false]);
  assert.deepEqual(masked.events, [{type: 'commit', player: 0}]);
  assert.deepEqual(await watch('host-uid'), masked);
  await assert.rejects(service.submit('observer', host.id, commit('watcher-commit', 48)), {code: 'not-found'});

  const paused = await service.submit('guest-uid', host.id, commit('stay', 48));
  const watchingChoice = await watch('observer');
  assert.equal(watchingChoice.view.choice.type, 'portal');
  assert.deepEqual(watchingChoice.view.legal, []);
  assert.ok(!('options' in watchingChoice.events.find(event => event.type === 'choice')));
  assert.equal(watchingChoice.events.find(event => event.type === 'reveal').moves[0].to, 1);
  const choose = {id: 'portal-exit', type: 'choose', choice: paused.view.choice.id, round: 1, cell: 20};
  await assert.rejects(service.submit('observer', host.id, choose), {code: 'not-found'});
  const resolved = await service.submit('host-uid', host.id, choose);
  assert.deepEqual((await snapshot(resolved.revision)).playback.pending, [0, 1]);
  await assert.rejects(service.finishPlayback('observer', host.id, resolved.revision), {code: 'not-found'});
  await service.finishPlayback('host-uid', host.id, resolved.revision);
  await service.finishPlayback('guest-uid', host.id, resolved.revision);
  assert.equal((await watch('observer')).playback, null);
});

test('missed revisions replay Mind Control before the owner resumes its pending choice', async () => {
  const {db, service, store} = fixture();
  const id = await start(service, true);
  await store.transact(id, match => {
    match.state.board.fill(null);
    match.state.board[1] = 'control';
    match.state.board[47] = 'health';
    return {next: match};
  });

  const before = await service.submit('host-uid', id, commit('control-move', 1));
  const guest = await service.submit('guest-uid', id, commit('stay', 48));
  const revision = async (uid, number) => (await db.doc(`matchFeeds/${uid}/matches/${id}/updates/${number}`).get()).data();
  const owner = await revision('host-uid', before.revision + 1);
  assert.deepEqual(await revision('host-uid', before.revision), before);
  assert.equal(owner.view.choice.type, 'control');
  assert.equal(owner.playback, null);
  assert.ok(owner.view.legal.includes(47));
  assert.deepEqual(guest.view.legal, []);
  assert.ok(buildPlayback(before.view, owner.view, owner.events, 1).some(frame => frame.card === 'control'));
  const action = matchCommand(owner.view, 47);
  await assert.rejects(service.submit('guest-uid', id, action), {code: 'failed-precondition'});
  await assert.rejects(service.submit('guest-uid', id, commit('too-early', 47, 2)), {code: 'failed-precondition'});
  const resolved = await service.submit('host-uid', id, action);
  assert.deepEqual(resolved.playback.pending, [0, 1]);
  await service.finishPlayback('guest-uid', id, resolved.revision);
  await assert.rejects(service.submit('guest-uid', id, commit('wait-for-owner', 47, 2)), /Waiting for everyone/);
  const released = await service.finishPlayback('host-uid', id, resolved.revision);
  const next = await service.submit('guest-uid', id, commit('next-move', 47, 2));
  assert.equal(resolved.view.players[1].pos, 47);
  assert.equal(resolved.view.round, 2);
  assert.equal(next.revision, released.revision + 1);
  assert.equal((await revision('host-uid', next.revision)).ownCommit, null);
  assert.deepEqual((await revision('host-uid', next.revision)).view.ready, [false, true]);
});
