import { generateName, NAME_LENGTH, normalizeName } from '../shared/names.js';

function storedName(value) {
  try {
    if (value === undefined) return localStorage.getItem('player-name');
    localStorage.setItem('player-name', value);
  } catch (error) {
    if (error.name !== 'SecurityError' && error.name !== 'QuotaExceededError') throw error;
    console.warn('Could not access the saved player name.', error);
  }
}

export function initNameField() {
  const input = document.querySelector('#player-name');
  input.value = normalizeName(storedName() || '') || generateName();
  function limitInput(event) {
    if (event.isComposing) return;
    const characters = Array.from(input.value);
    if (characters.length > NAME_LENGTH) input.value = characters.slice(0, NAME_LENGTH).join('');
  }
  input.addEventListener('input', limitInput);
  input.addEventListener('compositionend', limitInput);
  input.disabled = false;
}

export function playerName() {
  const input = document.querySelector('#player-name');
  const name = normalizeName(input.value) || generateName();
  input.value = name;
  storedName(name);
  return name;
}

let latestPlayers = [];
let latestId;
let lastRendered = '';

export function initScoreboard() {
  const score = document.querySelector('#score');
  const board = document.querySelector('#scoreboard');
  const overlay = document.querySelector('#overlay');
  const toggle = () => {
    if (!overlay.classList.contains('hidden')) return;
    board.hidden = !board.hidden;
    score.setAttribute('aria-expanded', String(!board.hidden));
    if (!board.hidden) renderScoreboard(latestPlayers, latestId);
  };
  score.addEventListener('click', (event) => {
    event.stopPropagation();
    toggle();
  });
  score.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Tab' && overlay.classList.contains('hidden')) {
      event.preventDefault();
      if (!event.repeat) toggle();
    }
  });
  let pressed = false;
  function poll() {
    const next = Array.from(navigator.getGamepads()).some((pad) => pad?.buttons[8]?.pressed);
    if (next && !pressed) toggle();
    pressed = next;
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);
}

export function renderScoreboard(players, id) {
  const board = document.querySelector('#scoreboard');
  latestPlayers = players;
  latestId = id;
  if (!players.length) {
    board.hidden = true;
    document.querySelector('#score').setAttribute('aria-expanded', 'false');
    lastRendered = '';
    board.querySelector('tbody').replaceChildren();
    return;
  }
  if (board.hidden) return;
  const entries = players.map(player =>
    [player.id, player.name, `${player.kills} / ${player.deaths}`, player.pingMs ?? '—']);
  const signature = JSON.stringify([entries, id]);
  if (signature === lastRendered) return;
  lastRendered = signature;
  board.querySelector('tbody').replaceChildren(...entries.map(([playerId, ...cells]) => {
    const row = document.createElement('tr');
    if (playerId === id) row.className = 'self';
    for (const value of cells) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  }));
}
