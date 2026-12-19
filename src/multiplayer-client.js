export function inviteInput(value) {
  const input = value.trim();
  try { return new URLSearchParams(new URL(input).hash.slice(1)).get('join') ?? input; }
  catch { return input; }
}

export function formatInviteEntry(value, caret = value.length) {
  // Keep previously shared links usable when pasted into the field.
  if (/^(https?:\/\/|[a-f0-9]{32}\.)/i.test(value.trimStart())) return {value, caret};
  const compact = value.replace(/[^a-z0-9]/gi, '').slice(0, 12).toUpperCase();
  const before = Math.min(compact.length, value.slice(0, caret).replace(/[^a-z0-9]/gi, '').length);
  return {
    value: compact.match(/.{1,4}/g)?.join('-') ?? '',
    caret: before + Math.floor(Math.max(0, before - 1) / 4),
  };
}

export function matchStorage(storage, key) {
  function read(item) {
    try { return JSON.parse(storage.getItem(item)); }
    catch { return null; }
  }
  function write(item, value) {
    try { storage.setItem(item, JSON.stringify(value)); }
    catch { /* The match can still run without storage. */ }
  }
  return {
    last: read(key) ?? {},
    saveLast(match, details) { write(key, {id: match.id, ...details}); },
    seen(id) {
      const revision = read(`${key}-seen-${id}`);
      return Number.isSafeInteger(revision) && revision >= 0 ? revision : null;
    },
    finish(id, revision) {
      if (revision > (this.seen(id) ?? -1)) write(`${key}-seen-${id}`, revision);
    },
  };
}

export function matchCommand(view, cell) {
  const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
  return view.choice
    ? {id, type: 'choose', round: view.round, cell, choice: view.choice.id}
    : {id, type: 'commit', round: view.round, cell};
}
