import {matchView} from './match-service.js';

export function createFirestoreMatchStore(db, serverTimestamp) {
  const privateMatch = id => db.doc(`privateMatches/${id}`);
  const invite = digest => db.doc(`matchInvites/${digest}`);

  function publish(transaction, id, match) {
    for (const [seat, {uid}] of match.members.entries()) {
      const revision = db.doc(`matchFeeds/${uid}/matches/${id}/updates/${match.revision}`);
      const snapshot = matchView(id, match, seat);
      if (serverTimestamp) snapshot.publishedAt = serverTimestamp();
      transaction.create(revision, snapshot);
    }
  }

  return {
    async create(id, match) {
      await db.runTransaction(async transaction => {
        transaction.create(privateMatch(id), match);
        transaction.create(invite(match.joinDigest), {id});
        publish(transaction, id, match);
      });
    },

    async findInvite(digest) {
      return (await invite(digest).get()).data()?.id;
    },

    async read(id) {
      return (await privateMatch(id).get()).data();
    },

    async updates(uid, id, after) {
      const feed = db.collection(`matchFeeds/${uid}/matches/${id}/updates`);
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
        const {next, value} = update(current);
        if (next) {
          transaction.set(ref, next);
          if (next.revision !== current?.revision) publish(transaction, id, next);
        }
        return value;
      });
    },
  };
}
