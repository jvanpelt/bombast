import {
  connectDatabaseEmulator, getDatabase, goOffline, goOnline, onDisconnect, onValue, push, ref, serverTimestamp, set,
} from 'firebase/database';

const emulatorConnections = new WeakSet();

export function watchLobbyPresence(app, emulator, matchId, presenceId, publish, onRejected = () => {}) {
  const database = getDatabase(app);
  if (emulator && !emulatorConnections.has(database)) {
    connectDatabaseEmulator(database, '127.0.0.1', 9000);
    emulatorConnections.add(database);
  }
  const seats = ref(database, `lobbyPresence/${matchId}/seats`);
  let connection = null;
  let connected = false;
  let activeSeats = null;

  async function registerConnection() {
    const marker = push(ref(database, `lobbyPresence/${matchId}/seats/${presenceId}`));
    connection = marker;
    try {
      await onDisconnect(marker).set(serverTimestamp());
      if (connection !== marker) return;
      await set(marker, true);
    } catch (error) {
      if (connection !== marker) return;
      publish(null);
      if (/permission.denied/i.test(error.message)) onRejected();
    }
  }

  const stopSeats = onValue(seats, snapshot => {
    activeSeats = [];
    snapshot.forEach(child => {
      if (Object.values(child.val()).includes(true)) activeSeats.push(child.key);
    });
    if (connected) publish(activeSeats);
  }, () => publish(null));
  const stopConnection = onValue(ref(database, '.info/connected'), snapshot => {
    connected = snapshot.val() === true;
    if (!connected) {
      connection = null;
      publish(null);
      return;
    }
    if (activeSeats) publish(activeSeats);
    if (presenceId !== null) void registerConnection();
  }, () => publish(null));
  goOnline(database);

  return () => {
    connection = null;
    stopConnection();
    stopSeats();
    goOffline(database);
  };
}
