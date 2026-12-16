export function inviteLink(code) {
  if (!code) return '';
  const url = new URL(location.href);
  url.hash = new URLSearchParams({join: code});
  return url.href;
}

export function matchCommand(view, cell) {
  const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
  return view.choice
    ? {id, type: 'choose', round: view.round, cell, choice: view.choice.id}
    : {id, type: 'commit', round: view.round, cell};
}
