import {createHash, randomBytes, randomInt} from 'node:crypto';
import {applyAction, eliminateDisconnected, newGame} from '../src/engine.js';
import {isCell} from '../src/game-state.js';
import {localView} from '../src/local-game.js';
import {MAX_PLAYER_NAME_LENGTH} from '../src/preferences.js';

const INVITE_LIFETIME_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PLAYER_COUNT = 2;
const MAX_PLAYER_COUNT = 4;
const MATCH_ID = /^[a-f0-9]{32}$/;
const INVITE_CODE = /^([a-f0-9]{32})\.([a-f0-9]{48})$/;
const JOIN_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ';
const JOIN_CODE = /^[0-9A-HJKMNP-TV-Z]{12}$/;
const inviteDigest = token => createHash('sha256').update(token).digest('hex');
const formatJoinCode = code => code.match(/.{4}/g).join('-');

export class MatchError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function requireIdentity(uid) {
  if (typeof uid !== 'string' || !uid) {
    throw new MatchError('unauthenticated', 'Sign in to play.');
  }
}

function requireMatchId(id) {
  if (typeof id !== 'string' || !MATCH_ID.test(id)) {
    throw new MatchError('invalid-argument', 'Invalid match ID.');
  }
}

function memberSeat(match, uid) {
  const seat = match?.members.findIndex(member => member.uid === uid) ?? -1;
  if (seat === -1) throw new MatchError('not-found', 'Match not found.');
  return seat;
}

function playerName(name, seat) {
  if (name === undefined) return `Player ${seat + 1}`;
  if (typeof name !== 'string' || name.length > MAX_PLAYER_NAME_LENGTH) {
    throw new MatchError('invalid-argument', 'Invalid player name.');
  }
  return name.trim() || `Player ${seat + 1}`;
}

function gameAction(input, player) {
  const {id, type, round, cell, choice} = input ?? {};
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) ||
      !Number.isSafeInteger(round) || round < 1 || !isCell(cell) ||
      (type !== 'commit' && type !== 'choose') ||
      (type === 'choose' && (!Number.isSafeInteger(choice) || choice < 1))) {
    throw new MatchError('invalid-argument', 'Invalid game action.');
  }
  return {id, type, player, round, cell, choice: type === 'choose' ? choice : null};
}

function startBoard(members, randomKey) {
  const state = newGame({count: members.length, seed: 0, randomKey});
  for (const player of state.players) player.name = members[player.id].name;
  return state;
}

export function matchView(id, match, seat) {
  const {state, revision, lastEvents, playback = null} = match;
  const view = state ? localView({state}, seat) : null;
  if (playback) view.legal = [];
  if (view?.choice && view.choice.target === undefined) delete view.choice.target;
  const events = structuredClone(lastEvents);
  for (const event of events) {
    if (event.type === 'choice' && event.player !== seat) delete event.options;
  }
  return {
    id, seat, revision,
    count: match.count ?? DEFAULT_PLAYER_COUNT,
    ...(match.openLobby && {openLobby: true}),
    ...(match.members.every(member => member.presenceId) && {presenceIds: match.members.map(member => member.presenceId)}),
    status: view?.stage === 'ended' ? 'ended' : state ? 'playing' : 'waiting',
    players: match.members.map(({name}) => name),
    ownCommit: state?.commits[seat] ?? null,
    view, events, playback,
  };
}

// The caller supplies an authenticated UID from trusted transport context.
// A transaction reads the latest match and atomically persists a returned next match.
export function createMatchService(store, {now = Date.now} = {}) {
  async function resolveInvite(code) {
    const input = typeof code === 'string' ? code.trim() : '';
    const invite = INVITE_CODE.exec(input.toLowerCase());
    const short = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    const key = invite ? 'inviteDigest' : 'joinDigest';
    const digest = invite ? inviteDigest(invite[2]) : JOIN_CODE.test(short) && inviteDigest(short);
    const id = invite?.[1] ?? (digest && await store.findInvite(digest));
    const invalid = () => new MatchError('not-found', 'Invite not found. Check the code or ask the host for a fresh invite.');
    if (!id) throw invalid();
    return {id, shortCode: invite ? null : short, validate(match) { if (match?.[key] !== digest) throw invalid(); }};
  }

  function requireFreshInvite(match) {
    if (match.inviteExpiresAt <= now()) throw new MatchError('failed-precondition',
      'This invite has expired. Ask the host to start a new game.');
  }

  async function requireSpectator(uid, id) {
    if (!await store.hasSpectator(uid, id)) throw new MatchError('not-found', 'Match not found.');
  }

  function newLobby(uid, name, count, syncPlayback) {
    const openLobby = count === undefined;
    const member = {uid, name: playerName(name, 0), lastAction: null, syncPlayback: syncPlayback === true,
      ...(openLobby && {presenceId: randomBytes(16).toString('hex')})};
    const id = randomBytes(16).toString('hex');
    const token = randomBytes(24).toString('hex');
    const code = Array.from({length: 12}, () => JOIN_ALPHABET[randomInt(JOIN_ALPHABET.length)]).join('');
    const match = {
      count: openLobby ? MAX_PLAYER_COUNT : count, ...(openLobby && {openLobby: true}),
      members: [member], inviteDigest: inviteDigest(token), joinDigest: inviteDigest(code),
      inviteExpiresAt: now() + INVITE_LIFETIME_MS, state: null, revision: 0, lastEvents: [],
    };
    return {id, token, code, match};
  }

  const service = {
    async create(uid, name, count, syncPlayback = false) {
      requireIdentity(uid);
      if (count !== undefined && ![2, 3, 4].includes(count)) {
        throw new MatchError('invalid-argument', 'Choose two, three, or four players.');
      }
      const {id, token, code, match} = newLobby(uid, name, count, syncPlayback);
      await store.create(id, match);
      return {...matchView(id, match, 0), inviteCode: `${id}.${token}`,
        joinCode: formatJoinCode(code), inviteExpiresAt: match.inviteExpiresAt};
    },

    async rematch(uid, id, syncPlayback = false) {
      requireIdentity(uid);
      requireMatchId(id);
      const {code, name} = await store.transact(id, previous => {
        const seat = memberSeat(previous, uid);
        if (previous.state?.stage !== 'ended') {
          throw new MatchError('failed-precondition', 'Finish this game before starting a rematch.');
        }
        const {name} = previous.members[seat];
        if (previous.rematch?.expiresAt > now()) return {value: {code: previous.rematch.code, name}};
        const lobby = newLobby(uid, name, undefined, syncPlayback);
        return {
          next: {...previous, rematch: {code: lobby.code, expiresAt: lobby.match.inviteExpiresAt}},
          created: {id: lobby.id, match: lobby.match},
          value: {code: lobby.code, name},
        };
      });
      return service.join(uid, code, name, syncPlayback);
    },

    async join(uid, code, name, syncPlayback = false) {
      requireIdentity(uid);
      const {id, shortCode, validate} = await resolveInvite(code);
      const randomKey = randomBytes(32).toString('hex');
      return store.transact(id, match => {
        validate(match);
        const seat = match.members.findIndex(member => member.uid === uid);
        if (seat >= 0) {
          const view = matchView(id, match, seat);
          if (seat === 0 && shortCode) view.joinCode = formatJoinCode(shortCode);
          return {value: view};
        }
        const count = match.count ?? DEFAULT_PLAYER_COUNT;
        if (match.openLobby && match.state) throw new MatchError('failed-precondition', 'This game has already started. You can join as a spectator.');
        if (match.members.length >= count) throw new MatchError('failed-precondition', 'This game is full.');
        requireFreshInvite(match);
        const nextSeat = match.members.length;
        const members = [...match.members, {
          uid, name: playerName(name, nextSeat), lastAction: null, syncPlayback: syncPlayback === true,
          ...(match.members[0].presenceId && {presenceId: randomBytes(16).toString('hex')}),
        }];
        const state = !match.openLobby && members.length === count ? startBoard(members, randomKey) : null;
        const next = {...match, members, state, revision: match.revision + 1};
        return {next, value: matchView(id, next, nextSeat)};
      });
    },

    async start(uid, id, connected) {
      requireIdentity(uid);
      requireMatchId(id);
      const randomKey = randomBytes(32).toString('hex');
      return store.transact(id, match => {
        if (memberSeat(match, uid) !== 0) throw new MatchError('failed-precondition', 'Only the host can start the game.');
        if (match.state) return {value: matchView(id, match, 0)};
        if (!match.openLobby) throw new MatchError('failed-precondition', 'Wait for all players to join.');
        const members = connected && match.members[0].presenceId
          ? match.members.filter((member, seat) => seat === 0 || connected.has(member.presenceId)) : match.members;
        if (members.length < 2) throw new MatchError('failed-precondition', connected
          ? 'Wait for at least one guest to connect before starting.' : 'At least two players are needed to start.');
        const next = {
          ...match, members, count: members.length, state: startBoard(members, randomKey),
          revision: match.revision + 1, lastEvents: [],
        };
        return {next, value: matchView(id, next, 0)};
      });
    },

    async handleDisconnects(id, disconnected, connected, live) {
      return store.transact(id, match => {
        if (!match?.openLobby || Boolean(match.state) !== live || match.state?.stage === 'ended') return {};
        if (!live) {
          const members = match.members.filter((member, seat) => seat === 0 || !disconnected.has(member.presenceId));
          if (members.length !== match.members.length) return {next: {...match, members, revision: match.revision + 1}};
          return {};
        }
        const living = match.state.players.filter(player => player.hp);
        const lost = living.filter(player => disconnected.has(match.members[player.id].presenceId)).map(player => player.id);
        if (!lost.length) return {};
        if (lost.length < living.length && !living.some(player => connected.has(match.members[player.id].presenceId))) return {};
        const {state, events} = eliminateDisconnected(match.state, lost);
        const revision = match.revision + 1;
        let playback = null;
        if (state.stage !== 'ended' && match.members.every(member => member.syncPlayback)) {
          const pending = state.round > match.state.round ? state.players.filter(player => player.hp).map(player => player.id)
            : match.playback?.pending.filter(seat => state.players[seat].hp);
          if (pending?.length) playback = {revision: state.round > match.state.round ? revision : match.playback.revision, pending};
        }
        return {next: {...match, state, playback, revision, lastEvents: events}};
      });
    },

    async spectate(uid, code) {
      requireIdentity(uid);
      const {id, validate} = await resolveInvite(code);
      return store.transact(id, match => {
        validate(match);
        requireFreshInvite(match);
        const next = match.spectatorFeed ? undefined : {...match, spectatorFeed: true};
        return {next, spectator: uid, value: matchView(id, match, null)};
      });
    },

    async read(uid, id, spectator = false) {
      requireIdentity(uid);
      requireMatchId(id);
      if (spectator) await requireSpectator(uid, id);
      const match = await store.read(id);
      return matchView(id, match, spectator ? null : memberSeat(match, uid));
    },

    async updates(uid, id, after, spectator = false) {
      requireIdentity(uid);
      requireMatchId(id);
      if (!Number.isSafeInteger(after) || after < 0) {
        throw new MatchError('invalid-argument', 'Invalid playback revision.');
      }
      if (spectator) await requireSpectator(uid, id);
      return store.updates(uid, id, after, spectator);
    },

    async rename(uid, id, name) {
      requireIdentity(uid);
      requireMatchId(id);
      return store.transact(id, match => {
        const seat = memberSeat(match, uid);
        if (typeof name !== 'string') throw new MatchError('invalid-argument', 'Invalid player name.');
        const displayName = playerName(name, seat);
        if (displayName === match.members[seat].name) return {value: matchView(id, match, seat)};
        const members = match.members.map((member, index) => index === seat ? {...member, name: displayName} : member);
        const state = match.state && {...match.state, players: match.state.players.map(player =>
          player.id === seat ? {...player, name: displayName} : player)};
        const next = {...match, members, state, revision: match.revision + 1, lastEvents: []};
        return {next, value: matchView(id, next, seat)};
      });
    },

    async finishPlayback(uid, id, revision) {
      requireIdentity(uid);
      requireMatchId(id);
      if (!Number.isSafeInteger(revision) || revision < 1) {
        throw new MatchError('invalid-argument', 'Invalid playback revision.');
      }
      return store.transact(id, match => {
        const seat = memberSeat(match, uid);
        const playback = match.playback;
        if (playback?.revision !== revision || !playback.pending.includes(seat)) return {value: {revision: match.revision}};
        const pending = playback.pending.filter(player => player !== seat);
        const next = {
          ...match, playback: pending.length ? {...playback, pending} : null,
          revision: match.revision + 1, lastEvents: [],
        };
        return {next, value: {revision: next.revision}};
      });
    },

    async submit(uid, matchId, command) {
      requireIdentity(uid);
      requireMatchId(matchId);
      return store.transact(matchId, match => {
        const seat = memberSeat(match, uid);
        const action = gameAction(command, seat);
        const last = match.members[seat].lastAction;
        if (last?.id === action.id) {
          if (last.type !== action.type || last.round !== action.round ||
              last.cell !== action.cell || last.choice !== action.choice) {
            throw new MatchError('invalid-argument', 'Action ID has already been used.');
          }
          return {value: matchView(matchId, match, seat)};
        }
        if (!match.state) throw new MatchError('failed-precondition', match.openLobby
          ? 'Wait for the host to start the game.' : 'Wait for all players to join.');
        if (match.playback) throw new MatchError('failed-precondition', 'Waiting for everyone to finish the round.');
        let result;
        try {
          result = applyAction(match.state, action);
        } catch (error) {
          throw new MatchError('failed-precondition', error.message);
        }
        const members = [...match.members];
        members[seat] = {...members[seat], lastAction: action};
        const revision = match.revision + 1;
        const roundComplete = result.state.stage === 'planning' && result.state.round > match.state.round;
        const playback = roundComplete && members.every(member => member.syncPlayback)
          ? {revision, pending: result.state.players.filter(player => player.hp).map(player => player.id)}
          : null;
        const next = {
          ...match, members, state: result.state, playback, revision, lastEvents: result.events,
        };
        return {next, value: matchView(matchId, next, seat)};
      });
    },
  };
  return service;
}
