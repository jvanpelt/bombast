import {matchView} from './match-service.js';

export function createFirestoreMatchStore(db, serverTimestamp) {
  const privateMatch = id => db.doc(`privateMatches/${id}`);
  const invite = digest => db.doc(`matchInvites/${digest}`);
  const spectatorGrant = (uid, id) => db.doc(`spectatorFeeds/${id}/viewers/${uid}`);

  function publishUpdate(transaction, feed, id, match, seat) {
    const update = db.doc(`${feed}/updates/${match.revision}`);
    const snapshot = matchView(id, match, seat);
    if (serverTimestamp) snapshot.publishedAt = serverTimestamp();
    transaction.create(update, snapshot);
  }

  function publishPlayers(transaction, id, match) {
    for (const [seat, {uid}] of match.members.entries()) {
      publishUpdate(transaction, `matchFeeds/${uid}/matches/${id}`, id, match, seat);
    }
  }

  function createMatch(transaction, id, match) {
    transaction.create(privateMatch(id), match);
    transaction.create(invite(match.joinDigest), {id});
    publishPlayers(transaction, id, match);
  }

  return {
    async create(id, match) {
      await db.runTransaction(async transaction => createMatch(transaction, id, match));
    },

    async findInvite(digest) {
      return (await invite(digest).get()).data()?.id;
    },

    async read(id) {
      return (await privateMatch(id).get()).data();
    },

    async hasSpectator(uid, id) {
      return Boolean((await spectatorGrant(uid, id).get()).data());
    },

    async updates(uid, id, after, spectator = false) {
      const feed = db.collection(spectator ? `spectatorFeeds/${id}/updates` : `matchFeeds/${uid}/matches/${id}/updates`);
      const snapshot = await feed.where('revision', '>', after).orderBy('revision').limit(20).get();
      return snapshot.docs.map(doc => {
        const {publishedAt, ...update} = doc.data();
        return publishedAt ? {...update, publishedAt: publishedAt.toDate().toISOString()} : update;
      });
    },

    async transact(id, update) {
      const ref = privateMatch(id);
      return db.runTransaction(async transaction => {
        const current = (await transaction.get(ref)).data();
        const {next, value, spectator, created} = update(current);
        if (created) createMatch(transaction, created.id, created.match);
        if (spectator) transaction.set(spectatorGrant(spectator, id), {granted: true});
        if (next) {
          transaction.set(ref, next);
          const advanced = next.revision !== current?.revision;
          if (advanced) publishPlayers(transaction, id, next);
          if (next.spectatorFeed && (advanced || !current.spectatorFeed)) {
            publishUpdate(transaction, `spectatorFeeds/${id}`, id, next, null);
          }
        }
        return value;
      });
    },
  };
}
