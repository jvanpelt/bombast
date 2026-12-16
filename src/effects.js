import {CARDS} from './game-state.js';

function pieceCenter(piece, bounds) {
  const rect = piece.getBoundingClientRect();
  return {x: rect.left - bounds.left + rect.width / 2, y: rect.top - bounds.top + rect.height / 2};
}

export function captureMotionOrigins(board, motion) {
  const origins = new Map();
  if (!board || !motion?.length) return origins;
  const bounds = board.getBoundingClientRect();
  for (const {player} of motion) {
    const piece = board.querySelector(`.board-piece[data-player="${player}"]`);
    if (piece) origins.set(player, pieceCenter(piece, bounds));
  }
  return origins;
}

function boardGeometry(board) {
  const overlay = board.querySelector('.fx');
  const cells = board.querySelectorAll('.tile');
  const bounds = overlay.getBoundingClientRect();
  return {
    overlay, bounds,
    piece: cell => cells[cell].querySelector('.piece'),
    playerPiece: (cell, player) => cells[cell].querySelector(`.board-piece[data-player="${player}"]`),
    tile(cell) {
      const rect = cells[cell].getBoundingClientRect();
      const left = rect.left - bounds.left;
      const top = rect.top - bounds.top;
      return {left, top, width:rect.width, height:rect.height, x:left + rect.width / 2, y:top + rect.height / 2};
    },
  };
}

function effect(field, className, styles) {
  const node = document.createElement('span');
  node.className = className;
  Object.assign(node.style, styles);
  field.overlay.append(node);
  return node;
}

function ring(field, cell, tone) {
  const {x, y, width} = field.tile(cell);
  effect(field, `effect-ring ${tone}`, {left:x+'px', top:y+'px', width:(width-5)+'px'});
}

function label(field, cell, text, tone) {
  const tile = field.tile(cell);
  const node = effect(field, `effect-value ${tone}`, {});
  node.textContent = text;
  const inset = node.offsetWidth / 2 + 2;
  const x = Math.max(inset, Math.min(field.bounds.width - inset, tile.x));
  const y = tile.top > 18 ? tile.top : tile.top + tile.height - 3;
  node.style.left = x+'px';
  node.style.top = y+'px';
}

function trail(field, from, to, tone, animate, projectile) {
  const origin = field.tile(from);
  const target = field.tile(to);
  const x = target.x - origin.x;
  const y = target.y - origin.y;
  effect(field, `effect-trail ${tone}`, {
    left:origin.x+'px', top:origin.y+'px', width:Math.hypot(x,y)+'px', transform:`rotate(${Math.atan2(y,x)}rad)`,
  });
  if (animate && projectile) {
    const dot = effect(field, `effect-shot ${tone}`, {left:origin.x+'px', top:origin.y+'px'});
    dot.animate([
      {transform:'translate(-50%, -50%)'},
      {transform:`translate(calc(${x}px - 50%), calc(${y}px - 50%))`},
    ], {duration:projectile, fill:'forwards', easing:'ease-in'});
  }
}

function drawArea(field, frame, origin) {
  const source = field.tile(origin);
  if (frame.card === 'laser') {
    const horizontal = effect(field, 'laser-beam horizontal', {
      top:source.y+'px', transformOrigin:source.x+'px center',
    });
    const vertical = effect(field, 'laser-beam vertical', {
      left:source.x+'px', transformOrigin:'center '+source.y+'px',
    });
    horizontal.style.width = field.bounds.width+'px';
    vertical.style.height = field.bounds.height+'px';
    return;
  }
  const tiles = frame.area.map(cell => field.tile(cell));
  const left = Math.min(...tiles.map(tile => tile.left));
  const top = Math.min(...tiles.map(tile => tile.top));
  const right = Math.max(...tiles.map(tile => tile.left + tile.width));
  const bottom = Math.max(...tiles.map(tile => tile.top + tile.height));
  effect(field, `blast-field blast-${frame.card}`, {
    left:left+'px', top:top+'px', width:(right-left)+'px', height:(bottom-top)+'px',
    transformOrigin:`${source.x-left}px ${source.y-top}px`,
  });
}

function showAttack(field, frame, animate, timeScale) {
  const [origin] = frame.focus;
  if (frame.area.length) drawArea(field, frame, origin);
  for (const target of frame.affected) {
    ring(field, target, 'target-ring');
    if (frame.card === 'missile') trail(field, origin, target, 'weapon-trail', animate, 640 * timeScale);
    if (frame.card === 'pilfer') {
      trail(field, origin, target, 'pilfer-trail', false);
      if (frame.transfer) trail(field, target, origin, 'transfer-trail', animate, 510 * timeScale);
    }
  }
}

function showMovement(field, frame, animate, timeScale, origins) {
  for (const {player, from, to} of frame.motion ?? []) {
    if (frame.card === 'portal') {
      ring(field, from, 'portal-ring');
      ring(field, to, 'portal-ring');
    }
    if (frame.card === 'control') {
      trail(field, from, to, 'control-trail', false);
      ring(field, to, 'control-ring');
    }
    const piece = field.playerPiece(to, player);
    if (!animate || !piece) continue;
    const start = origins?.get(player) ?? field.tile(from);
    const end = pieceCenter(piece, field.bounds);
    if (frame.card !== 'portal' && start.x === end.x && start.y === end.y) continue;
    const animation = frame.card === 'portal'
      ? [{opacity:0, transform:'scale(.2)'}, {opacity:1, transform:'scale(1.08)'}, {transform:'scale(1)'}]
      : [{transform:`translate(${start.x-end.x}px, ${start.y-end.y}px)`}, {transform:'translate(0, 0)'}];
    piece.animate(animation, {duration:530 * timeScale, easing:'ease-out'});
  }
}

function showResults(field, frame, animate, timeScale) {
  const signals = new Map();
  for (const event of frame.results ?? []) {
    switch (event.type) {
      case 'damage': signals.set(event.player, {text:`−${event.amount} HP`, tone:'damage'}); break;
      case 'heal': signals.set(event.player, {text:`+${event.amount} HP`, tone:'healing'}); break;
      case 'block': signals.set(event.player, {text:'Blocked', tone:'shielded'}); break;
      case 'eliminate': signals.get(event.player).text += ' · Out'; break;
      case 'freeze':
        if (event.effective) signals.set(event.target, {text:'Frozen', tone:'frozen'});
        break;
      case 'disarm': signals.set(event.target, {text:'Disarmed', tone:'frozen'}); break;
    }
  }
  for (const [player, {text, tone}] of signals) {
    const cell = frame.view.players[player].pos;
    ring(field, cell, tone);
    label(field, cell, text, tone);
    if (tone === 'damage' && animate) {
      field.piece(cell)?.animate([
        {transform:'translateX(0)'}, {transform:'translateX(4px)'}, {transform:'translateX(-3px)'}, {transform:'translateX(0)'},
      ], {duration:300 * timeScale});
    }
  }
}

export function animateBeat(board, frame, timeScale = 1, origins) {
  if (!board || !frame) return;
  const animate = Boolean(Element.prototype.animate) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const field = boardGeometry(board);
  if (frame.kind === 'card' && frame.card !== 'blank') {
    const [cell] = frame.focus;
    label(field, cell, CARDS[frame.card].name, 'card-callout');
  }
  if (frame.kind === 'effect') showAttack(field, frame, animate, timeScale);
  showMovement(field, frame, animate, timeScale, origins);
  showResults(field, frame, animate, timeScale);
}
