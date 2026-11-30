import { generateName, normalizeName } from '../shared/names.js';

export function initNameField() {
  const input = document.querySelector('#player-name');
  input.value = normalizeName(localStorage.getItem('player-name') || '') || generateName();
  return () => {
    const name = normalizeName(input.value) || generateName();
    input.value = name;
    localStorage.setItem('player-name', name);
    return name;
  };
}

export function renderScoreboard(players, id) {
  const board = document.querySelector('#scoreboard');
  board.replaceChildren();
  for (const player of players) {
    const row = document.createElement('div');
    if (player.id === id) row.className = 'self';
    const name = document.createElement('span');
    name.textContent = player.name;
    const score = document.createElement('span');
    score.textContent = `${player.kills} / ${player.deaths}`;
    row.append(name, score);
    board.append(row);
  }
}
