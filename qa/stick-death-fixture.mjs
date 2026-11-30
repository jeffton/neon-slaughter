import { WebSocket } from 'ws';
import { until } from './browser.mjs';
import { WEBSOCKET_PROTOCOL_VERSION } from '../shared/protocol.js';

export const stickArena = {
  id: 'dispatch',
  boxes: [{ x: 0, y: -1, z: 0, w: 24, h: 2, d: 24 }, { x: 0, y: 1.5, z: -5.82, w: 24, h: 3, d: 1 }],
  spawns: [{ x: 0, y: 0, z: -5, yaw: 0 }, { x: 0, y: 0, z: 0, yaw: 0 }],
  pads: [], navNodes: [],
};

export async function connectAttacker(host, game, victimId) {
  const socket = new WebSocket(`ws://${host}/socket?v=${WEBSOCKET_PROTOCOL_VERSION}`);
  let id;
  socket.on('message', data => {
    const msg = JSON.parse(data);
    if (msg.t === 'hello') id = msg.id;
  });
  await until('second actual WebSocket entered', () => id && game.players.get(id));
  game.players.get(id).weapon = 'lance';
  let seq = 0;
  const send = fire => socket.send(JSON.stringify({ t: 'input', seq: ++seq, life: game.players.get(id).life, roomId: game.roomId, arenaEpoch: game.arenaEpoch,
    yaw: 0, pitch: 0, x: 0, z: 0, jump: false, fire }));
  return {
    id,
    close: () => socket.terminate(),
    async fire(kill) {
      await until('attacker has recharged', () => game.tick >= game.players.get(id).readyAt);
      const event = game.event;
      send(true);
      const shot = await until('lance hits over real match transport', () => game.shots.find(s => s.id > event &&
        s.player === id && s.hit === victimId && s.kill === kill));
      send(false);
      return shot;
    },
  };
}
