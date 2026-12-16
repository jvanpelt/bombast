export function animateBeat(board, frame) {
  if (!board || !frame || !Element.prototype.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cells = board.querySelectorAll('.tile');
  const overlay = board.querySelector('.fx');
  const bounds = overlay.getBoundingClientRect();
  const center = cell => {
    const box = cells[cell].getBoundingClientRect();
    return {x:box.left + box.width / 2 - bounds.left, y:box.top + box.height / 2 - bounds.top};
  };
  for (const {from: start, to: end} of frame.motion ?? []) {
    const piece = cells[end].querySelector('.piece');
    if (!piece) continue;
    if (frame.card === 'portal') {
      piece.animate([
        {opacity:0, transform:'scale(.2)'}, {opacity:1, transform:'scale(1.08)'}, {transform:'scale(1)'},
      ], {duration:420, easing:'ease-out'});
    } else {
      const from = center(start);
      const to = center(end);
      piece.animate([
        {transform:`translate(${from.x - to.x}px, ${from.y - to.y}px)`},
        {transform:'translate(0, 0)'},
      ], {duration:360, easing:'ease-out'});
    }
  }

  const signals = new Map();
  for (const event of frame.results ?? []) {
    if (!['damage','heal','block'].includes(event.type)) continue;
    const group = signals.get(event.player) ?? {damage:0, gain:0, blocked:false};
    if (event.type === 'damage') group.damage += event.amount;
    if (event.type === 'heal') group.gain += event.amount;
    if (event.type === 'block') group.blocked = true;
    signals.set(event.player, group);
  }
  for (const [player, signal] of signals) {
    const {x, y} = center(frame.view.players[player].pos);
    const label = document.createElement('span');
    label.className = 'effect-value';
    label.textContent = [signal.damage && `−${signal.damage}`, signal.gain && `+${signal.gain}`, signal.blocked && 'Blocked']
      .filter(Boolean).join(' ');
    label.style.left = x+'px';
    label.style.top = y+'px';
    overlay.append(label);
    label.animate([
      {transform:'translate(-50%, -30%)', opacity:0},
      {transform:'translate(-50%, -65%)', opacity:1, offset:.2},
      {transform:'translate(-50%, -130%)', opacity:1, offset:.8},
      {transform:'translate(-50%, -150%)', opacity:0},
    ], {duration:580,delay:frame.card === 'missile' ? 170 : 40,fill:'both',easing:'ease-out'}).finished.then(() => label.remove()).catch(() => {});
  }
}
