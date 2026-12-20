import {CARDS, PHASES, attackArea} from './game-state.js';
import {describeEvent} from './game-log.js';

const cardFollowups = new Set([
  'consume', 'dice', 'choice', 'damage', 'heal', 'hold', 'block',
  'eliminate', 'freeze', 'disarm', 'portal-stay', 'control-stay',
]);

const areaDescriptions = {
  grenade: 'One-card blast radius', bomb: 'Two-card blast radius', nuke: 'Board-wide blast',
  laser: 'The beam crosses its row and column', mine: 'The mine detonates',
};

const timing = {
  phase: 550, reveal: 940, move: 730, stay: 480, roll: 700, rollSpread: 500, diceResult: 960, card: 930, blank: 600,
  placement: 900, consume: 800, attack: 710, missile: 900, result: 1080, travel: 980,
  deal: 140, dealLimit: 900, dealSettle: 180,
};

function applyToDisplay(display, event) {
  const player = display.players[event.player];
  const target = display.players[event.target];
  switch (event.type) {
    case 'card': display.board[event.cell] = null; break;
    case 'move': player.pos = event.to; break;
    case 'hold': player.held.push(event.card); break;
    case 'consume': {
      const index = player.held.indexOf(event.card);
      if (index >= 0) player.held.splice(index, 1);
      break;
    }
    case 'damage': player.hp -= event.amount; break;
    case 'heal': player.hp += event.amount; break;
    case 'eliminate': player.hp = 0; player.held = []; break;
    case 'disarm': target.held = []; break;
    case 'skip': display.board[player.pos] = null; break;
    case 'freeze':
      if (event.effective && !event.preservesMine) display.board[target.pos] = null;
      break;
    case 'portal':
      display.board[event.to] = null;
      player.pos = event.to;
      break;
    case 'control':
      display.board[event.from] = null;
      target.pos = event.to;
      break;
  }
}

function resultText(event, players) {
  const player = players[event.player]?.name;
  switch (event.type) {
    case 'damage': return `${player} −${event.amount} HP`;
    case 'heal': return `${player} +${event.amount} HP`;
    case 'block': return `${player} blocked with Shield`;
    case 'eliminate': return event.reason === 'disconnect' ? `${player} disconnected` : `${player} eliminated`;
    case 'hold': return `${CARDS[event.card].name} ready`;
    case 'consume': return event.card === 'rage' ? 'Rage used' : '';
    case 'choice':
      if (event.choiceType === 'control') return `${players[event.target].name} is under Mind Control`;
      return `${player} ${player === 'You' ? 'choose' : 'chooses'} a portal exit`;
    default: return describeEvent(event, players);
  }
}

function affectedCells(events, players) {
  return [...new Set(events.flatMap(event => {
    if (['damage', 'heal', 'block', 'eliminate', 'hold'].includes(event.type)) return [players[event.player].pos];
    if (['freeze', 'disarm', 'choice'].includes(event.type) && event.target !== undefined) return [players[event.target].pos];
    return [];
  }))];
}

// Project the resolved events into temporary board views for display.
export function buildPlayback(before, after, events, timeScale = 1, visualRandom = Math.random) {
  const display = {
    board: [...before.board],
    players: structuredClone(before.players),
    phase: before.phase,
  };
  const frames = [];
  let visiblePhase = before.phase;
  let previousDice = [];
  let pendingArrival;
  const name = id => display.players[id].name;
  const actor = (id, second, third) => name(id) + ' ' + (name(id) === 'You' ? second : third);
  const apply = event => applyToDisplay(display, event);

  function frame(cue) {
    frames.push({
      ...cue,
      duration: cue.duration * timeScale,
      view: {
        round: before.round, stage: 'playback', ready: [], winner: null, choice: null, legal: [],
        board: [...display.board], players: structuredClone(display.players),
        phase: cue.phase === undefined ? display.phase : cue.phase,
      },
    });
  }

  function introducePhase(phase) {
    if (!PHASES[phase] || phase === visiblePhase) return;
    visiblePhase = phase;
    frame({kind: 'phase', phase, title: `${PHASES[phase]} phase`, duration: timing.phase});
  }

  function movePieces(destinations) {
    const moves = destinations.map(({player, to}) => ({type: 'move', player, from: display.players[player].pos, to}));
    moves.forEach(apply);
    return moves.some(({from, to}) => from !== to) ? moves : [];
  }

  function rollDice(rolls, held, cue, spoken) {
    const offsets = rolls.map(() => Math.round(visualRandom() * timing.rollSpread));
    const first = Math.min(...offsets);
    frame({
      ...cue, kind: 'dice', duration: timing.roll + Math.max(...offsets) - first, spoken,
      dice: [...held, ...rolls.map(({player}, index) => ({
        player, value: null, delay: (offsets[index] - first) * timeScale,
      }))],
    });
  }

  function dice(event, cardCue) {
    if (event.reason === 'category') introducePhase(event.phase);
    const titles = {
      collision: 'Contested move', fallback: 'Contested return', 'displacement-order': 'Placement priority',
      category: `${PHASES[event.phase] ?? 'Cards'} roll to go first`, target: 'Roll for target', parity: 'Attacker rolls first',
    };
    const rules = {
      collision: 'High roll keeps the cell', fallback: 'High roll takes the cell',
      'displacement-order': 'High roll places first', category: 'High roll acts first',
      target: 'Low roll is targeted',
    };
    const cue = {
      title: cardCue?.title ?? titles[event.reason],
      statement: cardCue?.statement,
      card: cardCue?.card, actor: cardCue?.actor,
      cardCell: cardCue?.cardCell,
      focus: cardCue?.focus ?? (event.cell === undefined ? [] : [event.cell]),
      phase: event.phase,
    };
    const reroll = event.attempt > 1;
    const rolling = new Set(event.rolls.map(roll => roll.player));
    const held = reroll ? previousDice.filter(die => !rolling.has(die.player)) : [];
    const heldDice = held.map(die => ({...die, held: true}));
    let rolls = event.rolls;
    let resultCue = cue;
    let rule = rules[event.reason];
    let spoken;
    if (event.reason === 'parity') {
      const [attacker, ...opponents] = event.rolls;
      rollDice([attacker], [], cue, `${actor(attacker.player, 'roll', 'rolls')} first.`);
      heldDice.push({...attacker, held: true, reference: true});
      rolls = opponents;
      rule = `Players who rolled ${attacker.value % 2 ? 'odd' : 'even'} are hit`;
      resultCue = {...cue, statement: rule};
      spoken = `${name(attacker.player)} rolled ${attacker.value}. ${rule}.`;
    }
    rollDice(rolls, heldDice, {...resultCue, title: reroll && !cardCue ? 'Rerolling the tie' : cue.title},
      spoken ?? `${reroll ? 'Rerolling' : 'Rolling'}. ${rule}.`);
    const marked = new Set(event.marked);
    frame({
      ...resultCue, kind: 'dice-result', duration: timing.diceResult,
      dice: [
        ...heldDice,
        ...rolls.map(die => ({
          ...die, marked: marked.has(die.player), tied: event.reroll && marked.has(die.player),
        })),
      ],
      spoken: `${describeEvent(event, display.players)} ${event.reroll ? 'Tied players roll again.' : rule + '.'}`,
    });
    previousDice = [...held, ...event.rolls];
  }

  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    switch (event.type) {
      case 'phase':
        display.phase = event.phase;
        introducePhase(event.phase);
        break;
      case 'reveal':
        frame({
          kind: 'reveal', title: 'Moves revealed', duration: timing.reveal,
          claims: event.moves, spoken: describeEvent(event, display.players),
        });
        pendingArrival = event.moves;
        break;
      case 'dice': {
        if (event.reason === 'collision' && pendingArrival) {
          const motion = movePieces(pendingArrival);
          pendingArrival = null;
          frame({kind: 'move', title: 'Pieces move', duration: timing.move, motion});
        }
        if (event.reason === 'fallback' && event.attempt === 1) {
          const motion = movePieces(event.rolls.map(({player}) => ({player, to: event.cell})));
          if (motion.length) frame({kind: 'move', title: 'Contested return', duration: timing.move, motion});
        }
        dice(event);
        break;
      }
      case 'move': {
        const moves = [event];
        while (events[index + 1]?.type === 'move') moves.push(events[++index]);
        const motion = movePieces(moves);
        if (motion.length || pendingArrival) {
          frame({
            kind: 'move', title: motion.length ? 'Pieces move' : 'Everyone stays',
            duration: motion.length ? timing.move : timing.stay, motion,
          });
        }
        pendingArrival = null;
        break;
      }
      case 'choice': {
        if (event.choiceType !== 'displace' || after.choice?.id !== event.id) break;
        const motion = movePieces(after.players.map(player => ({player: player.id, to: player.pos})));
        if (motion.length) frame({kind: 'move', title: 'Pieces settle', duration: timing.move, motion});
        break;
      }
      case 'displace':
        frame({
          kind: 'travel', actor: event.player, title: `${actor(event.player, 'place', 'places')} ${name(event.target)}`,
          statement: `Places ${name(event.target)}`,
          spoken: describeEvent(event, display.players), focus: [event.from], affected: [event.to], duration: timing.placement,
          motion: movePieces([{player: event.target, to: event.to}]),
        });
        break;
      case 'consume':
        apply(event);
        frame({
          kind: 'result', title: `${actor(event.player, 'use', 'uses')} ${CARDS[event.card].name}`,
          statement: `Uses ${CARDS[event.card].name}`, card: event.card, actor: event.player,
          focus: [display.players[event.player].pos], duration: timing.consume,
        });
        break;
      case 'card': {
        const {card, cell, player} = event;
        const info = CARDS[card];
        const blank = card === 'blank';
        const results = [];
        const rolls = [];
        for (let followup = events[index + 1]; followup && cardFollowups.has(followup.type); followup = events[index + 1]) {
          if (followup.type === 'dice' && !['target', 'parity'].includes(followup.reason)) break;
          index++;
          if (followup.type === 'dice') rolls.push(followup);
          else results.push(followup);
        }
        const boosted = results.some(result => result.type === 'consume' && result.card === 'rage' && result.player === player);
        const attack = boosted ? `${info.name} + Rage` : info.name;
        const cue = {
          title: blank ? `${actor(player, 'land', 'lands')} on Blank` : `${actor(player, 'play', 'plays')} ${attack}`,
          statement: info.phase === 3 ? `Attacks with ${attack}!` : blank ? 'Lands on Blank' : `Plays ${info.name}`,
          card, cardCell: cell, actor: player, focus: [cell],
        };
        apply(event);
        frame({kind: 'card', ...cue, duration: blank ? timing.blank : timing.card});
        for (const roll of rolls) dice(roll, cue);
        if (info.phase === 3 || card === 'mine') {
          const impacts = results.filter(result => result.type === 'damage' || result.type === 'block');
          const area = attackArea(card, cell);
          if (area || impacts.length) {
            frame({
              kind: 'effect', ...cue, duration: card === 'missile' ? timing.missile : timing.attack,
              detail: areaDescriptions[card] ?? `Targeting ${impacts.map(impact => name(impact.player)).join(', ')}`,
              area: area ?? [], affected: affectedCells(impacts, display.players),
              transfer: card === 'pilfer' && results.some(result => result.type === 'heal'),
            });
          }
        }
        results.forEach(apply);
        const audience = results.map(result => resultText(result, display.players)).filter(Boolean);
        if (info.phase === 3 && !results.some(result => ['damage', 'block'].includes(result.type))) {
          audience.push('No opponents hit');
        }
        if (card === 'health' && !results.length) audience.push('Already at full health');
        if (!audience.length) break;
        const blocked = results.some(result => result.type === 'block');
        frame({
          kind: 'result', ...cue, statement: blocked ? `Shield blocks ${info.name}` : cue.statement,
          detail: audience.join(' · '), duration: timing.result, results,
          affected: affectedCells(results, display.players),
        });
        break;
      }
      case 'portal':
      case 'control': {
        const player = event.type === 'portal' ? event.player : event.target;
        const card = event.type === 'portal' ? 'portal' : 'control';
        apply(event);
        frame({
          kind: 'travel', card, actor: event.player,
          cardCell: display.players[event.player].pos,
          title: card === 'portal' ? `${actor(player, 'take', 'takes')} the portal` : `${actor(event.player, 'move', 'moves')} ${name(player)}`,
          statement: card === 'portal' ? 'Takes the portal' : `Moves ${name(player)}`,
          focus: [event.from], affected: [event.to], duration: timing.travel,
          motion: [{player, from: event.from, to: event.to}],
          spoken: describeEvent(event, display.players),
        });
        break;
      }
      case 'skip':
        apply(event);
        frame({
          kind: 'result', card: event.card, actor: event.player, title: `${actor(event.player, 'are', 'is')} frozen`,
          cardCell: display.players[event.player].pos,
          detail: `${CARDS[event.card].name} is discarded`, focus: [display.players[event.player].pos], duration: timing.result,
        });
        break;
      case 'refill': {
        const interval = Math.min(timing.deal, timing.dealLimit / event.cells.length);
        for (const [index, cell] of event.cells.entries()) {
          display.board[cell] = after.board[cell];
          const settle = index === event.cells.length - 1 ? timing.dealSettle : 0;
          frame({kind: 'refill', title: 'Dealing cards', phase: null, affected: [cell], duration: interval + settle});
        }
        break;
      }
    }
  }
  return frames;
}
