export function createFirestoreMatchStore(db) {
  const matches = db.collection('privateMatches');
  return {
    async create(id, match) {
      await matches.doc(id).create(match);
    },

    async read(id) {
      return (await matches.doc(id).get()).data();
    },

    async transact(id, update) {
      const ref = matches.doc(id);
      return db.runTransaction(async transaction => {
        const current = (await transaction.get(ref)).data();
        const {next, value} = update(current);
        if (next) transaction.set(ref, next);
        return value;
      });
    },
  };
}
