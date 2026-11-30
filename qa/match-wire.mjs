import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { get } from 'node:http';
import { WebSocket } from 'ws';
import { until } from './browser.mjs';
import { WEBSOCKET_PROTOCOL_VERSION } from '../shared/protocol.js';

export const humans = state => state?.players.filter(player => !player.bot) ?? [];
export const member = (peer, id = peer.id) => peer.last?.players.find(player => player.id === id);
export const score = (peer, id = peer.id) => {
  const { kills, deaths } = member(peer, id);
  return [kills, deaths];
};

export function legacyAdmission(url) {
  return new Promise((resolve, reject) => {
    const request = get(new URL('/socket', url), { headers: {
      Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
    } }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on('error', reject);
    request.on('upgrade', (_, socket) => {
      socket.destroy();
      reject(new Error('Legacy client reached WebSocket admission'));
    });
  });
}

export async function openPeer(url, name) {
  const endpoint = new URL('/socket', url);
  endpoint.searchParams.set('v', String(WEBSOCKET_PROTOCOL_VERSION));
  endpoint.searchParams.set('name', name);
  const socket = new WebSocket(endpoint);
  const peer = {
    name, socket, frames: [],
    get last() { return this.frames.at(-1); },
    send(data) { socket.send(JSON.stringify(data)); },
    async close(hard = false) {
      if (socket.readyState === WebSocket.CLOSED) return;
      const closed = once(socket, 'close');
      if (hard) socket.terminate();
      else socket.close();
      await closed;
    },
  };
  socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (message.t === 'hello') peer.id = message.id;
    if (Array.isArray(message.players)) peer.frames.push(message);
  });
  await once(socket, 'open');
  return peer;
}

export function checkFrames(peers, seats, multiplayerTick) {
  for (const peer of peers) for (const frame of peer.frames ?? peer.snapshots) {
    const players = humans(frame);
    assert.ok(players.length <= seats, `${peer.name}: ${players.length} human seats at tick ${frame.tick}`);
    assert.ok(frame.roomId, `${peer.name}: missing match identity`);
    if (frame.tick >= multiplayerTick) {
      assert.ok(players.length >= 2, `${peer.name}: singleton match in multiplayer at tick ${frame.tick}`);
    }
    assert.equal(new Set(players.map(player => player.id)).size, players.length, 'unique human IDs');
    assert.equal(frame.players.filter(player => player.bot).length, players.length === 1 ? 2 : 0,
      `${peer.name}: unexpected bot count with ${players.length} humans`);
  }
}

export function groupsOf(peers) {
  const known = new Set(peers.map(peer => peer.id));
  const groups = new Map();
  for (const peer of peers) {
    const ids = humans(peer.last).map(player => player.id).sort();
    if (!ids.includes(peer.id) || ids.some(id => !known.has(id)) || !peer.last.roomId) return;
    const group = groups.get(peer.last.roomId) ?? [];
    groups.set(peer.last.roomId, [...group, peer]);
  }
  const settled = [...groups.values()];
  for (const group of settled) {
    const key = group.map(peer => peer.id).sort().join(',');
    if (group.some(peer => humans(peer.last).map(player => player.id).sort().join(',') !== key)) return;
  }
  return settled.sort((a, b) => b.length - a.length);
}

export async function settle(label, peers, predicate) {
  return until(label, () => {
    const groups = groupsOf(peers);
    return groups && predicate(groups) && groups;
  }, 25_000);
}
