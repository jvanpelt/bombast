export const REJOIN_WINDOW_MS = 90_000;

export function presenceFromSnapshot(seats) {
  const connected = new Set();
  const disconnected = new Map();
  for (const [id, markers] of Object.entries(seats ?? {})) {
    const values = Object.values(markers);
    if (values.includes(true)) connected.add(id);
    else if (values.length) disconnected.set(id, Math.max(...values));
  }
  return {connected, disconnected};
}

export function expiredConnections(disconnected, now) {
  return new Set([...disconnected].filter(([, at]) => now - at >= REJOIN_WINDOW_MS).map(([id]) => id));
}
