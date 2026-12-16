import {randomBytes} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {createMatchService, MatchError} from './match-service.js';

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
      const sessions = new Map();
      const changes = new EventEmitter();
      const service = createMatchService({
        create: (id, match) => matches.set(id, structuredClone(match)),
        read: id => structuredClone(matches.get(id)),
        transact(id, update) {
          const {next, value} = update(structuredClone(matches.get(id)));
          if (next) {
            matches.set(id, structuredClone(next));
            changes.emit(id);
          }
          return value;
        },
      });

      async function watch(uid, id, response) {
        await service.read(uid, id);
        if (response.destroyed) return;
        response.writeHead(200, {
          'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        });
        let lastRevision = -1;
        const send = async () => {
          try {
            const match = await service.read(uid, id);
            if (response.destroyed || match.revision <= lastRevision) return;
            lastRevision = match.revision;
            response.write(`${JSON.stringify(match)}\n`);
          } catch {
            response.end();
          }
        };
        changes.on(id, send);
        response.once('close', () => changes.off(id, send));
        await send();
      }

      server.middlewares.use('/__bombast', async (request, response) => {
        const [, route, id] = request.url.split('?')[0].split('/');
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
          if (method === 'GET' && route === 'watch') return await watch(uid, id, response);
          if (method === 'GET' && route === 'read') return reply(response, 200, await service.read(uid, id));
          if (method === 'POST') {
            const body = await jsonBody(request);
            if (route === 'create') return reply(response, 201, await service.create(uid, body.name, body.count));
            if (route === 'join') return reply(response, 200, await service.join(uid, body.code, body.name));
            if (route === 'submit') return reply(response, 200, await service.submit(uid, id, body));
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
