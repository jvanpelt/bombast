import {randomBytes} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {createMatchService, MatchError, matchView} from './match-service.js';

const STATUS = {'invalid-argument': 400, 'unauthenticated': 401, 'not-found': 404, 'failed-precondition': 409};

function reply(response, status, result) {
  response.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  response.end(JSON.stringify(result));
}

async function jsonBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 4096) throw new MatchError('invalid-argument', 'Request is too large.');
  }
  try {
    const value = JSON.parse(body);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // Report malformed JSON through the normal request error response.
  }
  throw new MatchError('invalid-argument', 'Invalid request.');
}

export function localMultiplayer() {
  return {
    name: 'bombast-local-multiplayer',
    configureServer(server) {
      const matches = new Map();
      const invites = new Map();
      const sessions = new Map();
      const spectators = new Map();
      const changes = new EventEmitter();
      const service = createMatchService({
        create(id, match) {
          if (invites.has(match.joinDigest)) throw Error('Duplicate join code.');
          invites.set(match.joinDigest, id);
          matches.set(id, [structuredClone(match)]);
        },
        findInvite: digest => invites.get(digest),
        hasSpectator: (uid, id) => spectators.get(id)?.has(uid),
        read: id => structuredClone(matches.get(id)?.at(-1)),
        transact(id, update) {
          const revisions = matches.get(id);
          const {next, value, spectator} = update(structuredClone(revisions?.at(-1)));
          if (spectator) {
            if (!spectators.has(id)) spectators.set(id, new Set());
            spectators.get(id).add(spectator);
          }
          if (next) {
            if (next.revision === revisions.at(-1).revision) revisions[revisions.length - 1] = structuredClone(next);
            else {
              revisions.push(structuredClone(next));
              changes.emit(id);
            }
          }
          return value;
        },
      });

      async function watch(uid, id, after, spectator, response) {
        const {seat} = await service.read(uid, id, spectator);
        if (response.destroyed) return;
        response.writeHead(200, {
          'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        });
        response.flushHeaders();
        let lastRevision = after;
        const send = () => {
          if (response.destroyed) return;
          for (const match of matches.get(id).slice(lastRevision + 1)) {
            lastRevision = match.revision;
            if (spectator ? match.spectatorFeed : match.members[seat]) {
              response.write(`${JSON.stringify(matchView(id, match, seat))}\n`);
            }
          }
        };
        changes.on(id, send);
        response.once('close', () => changes.off(id, send));
        send();
      }

      server.middlewares.use('/__bombast', async (request, response) => {
        const url = new URL(request.url, 'http://localhost');
        const [, route, id] = url.pathname.split('/');
        const method = request.method;
        try {
          if (method === 'POST' && request.headers['content-type'] !== 'application/json') {
            throw new MatchError('invalid-argument', 'Expected a JSON request.');
          }
          if (method === 'POST' && route === 'session') {
            const token = randomBytes(32).toString('hex');
            sessions.set(token, randomBytes(16).toString('hex'));
            return reply(response, 201, {token});
          }

          const uid = sessions.get(request.headers.authorization?.replace(/^Bearer /, ''));
          if (!uid) throw new MatchError('unauthenticated', 'This preview session has expired.');
          const spectator = url.searchParams.get('spectator') === 'true';
          if (method === 'GET' && route === 'watch') {
            const after = Number(url.searchParams.get('after') ?? -1);
            if (!Number.isSafeInteger(after) || after < -1) throw new MatchError('invalid-argument', 'Invalid revision.');
            return await watch(uid, id, after, spectator, response);
          }
          if (method === 'GET' && route === 'read') {
            const match = await service.read(uid, id, spectator);
            if (!url.searchParams.has('revision')) return reply(response, 200, match);
            const historical = matches.get(id)[Number(url.searchParams.get('revision'))];
            if (!(spectator ? historical?.spectatorFeed : historical?.members?.[match.seat])) {
              throw new MatchError('not-found', 'Match revision not found.');
            }
            return reply(response, 200, matchView(id, historical, match.seat));
          }
          if (method === 'POST') {
            const body = await jsonBody(request);
            if (route === 'create') return reply(response, 201, await service.create(uid, body.name, body.count, body.syncPlayback));
            if (route === 'join') return reply(response, 200, await service.join(uid, body.code, body.name, body.syncPlayback));
            if (route === 'start') return reply(response, 200, await service.start(uid, id));
            if (route === 'spectate') return reply(response, 200, await service.spectate(uid, body.code));
            if (route === 'rename') return reply(response, 200, await service.rename(uid, id, body.name));
            if (route === 'submit') return reply(response, 200, await service.submit(uid, id, body));
            if (route === 'finish-playback') return reply(response, 200, await service.finishPlayback(uid, id, body.revision));
          }
          throw new MatchError('not-found', 'Preview route not found.');
        } catch (error) {
          if (response.destroyed) return;
          if (error instanceof MatchError) return reply(response, STATUS[error.code], {message: error.message});
          server.config.logger.error(`Local multiplayer: ${error.stack ?? error.message}`);
          reply(response, 500, {message: 'The local multiplayer server could not complete that request.'});
        }
      });
    },
  };
}
