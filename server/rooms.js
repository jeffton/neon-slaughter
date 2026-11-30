import { Game } from './game.js';

export const ROOM_SEATS = 8;

const size = room => room.inputs.size;
const smallestFirst = (a, b) => size(a) - size(b) || a.roomId - b.roomId;
const largestFirst = (a, b) => size(b) - size(a) || a.roomId - b.roomId;
const hasSeat = room => size(room) < ROOM_SEATS;
const roomsNeeded = players => Math.ceil(players / ROOM_SEATS);

export class Matches {
  constructor({ firstGame = new Game(), createGame = () => new Game() } = {}) {
    this.firstGame = firstGame;
    this.createGame = createGame;
    this.rooms = new Set();
    this.byPlayer = new Map();
    this.lastMove = new Map();
    this.tick = firstGame.tick;
    this.lastRoom = 0;
    this.lastMembership = 0;
  }

  openRoom() {
    const room = this.rooms.size ? this.createGame() : this.firstGame;
    room.tick = this.tick;
    room.roomId = ++this.lastRoom;
    room.botsEnabled = false;
    this.rooms.add(room);
    return room;
  }

  admit(room, id, profile) {
    room.join(id, profile);
    const player = room.players.get(id);
    player.membership = ++this.lastMembership;
    this.byPlayer.set(id, room);
    return player;
  }

  remove(room, id) {
    room.leave(id);
    this.byPlayer.delete(id);
    if (!size(room)) this.rooms.delete(room);
  }

  move(id, destination) {
    const source = this.byPlayer.get(id);
    const { name, kills, deaths, look, ack } = source.players.get(id);
    const { rewindTicks } = source.inputs.get(id);
    this.remove(source, id);
    const player = this.admit(destination, id, { name, kills, deaths, look });
    Object.assign(player, { ack, ackTick: destination.tick });
    destination.inputs.get(id).rewindTicks = rewindTicks;
    this.lastMove.set(id, player.membership);
  }

  syncSolo(enabled) {
    for (const room of this.rooms) {
      room.botsEnabled = enabled;
      room.syncBots();
    }
  }

  keepRooms(count) {
    return [...this.rooms].sort(largestFirst).slice(0, count);
  }

  moveCandidates(rooms) {
    return rooms.flatMap(room => [...room.inputs.keys()].map(id => room.players.get(id))).sort((a, b) =>
      Number(Boolean(b.respawnAt)) - Number(Boolean(a.respawnAt))
      || (this.lastMove.get(a.id) ?? 0) - (this.lastMove.get(b.id) ?? 0));
  }

  split() {
    const transferCount = this.byPlayer.size === ROOM_SEATS ? 3 : 1;
    const players = this.moveCandidates([...this.rooms]);
    const source = this.byPlayer.get(players[0].id);
    const destination = this.openRoom();
    for (const player of players.filter(p => this.byPlayer.get(p.id) === source).slice(0, transferCount)) {
      this.move(player.id, destination);
    }
    return destination;
  }

  join(id, name) {
    if (this.byPlayer.has(id)) return this.byPlayer.get(id);
    if (this.byPlayer.size === 1) this.syncSolo(false);
    const required = roomsNeeded(this.byPlayer.size + 1);
    const room = this.keepRooms(required).filter(hasSeat).sort(smallestFirst)[0]
      ?? (this.rooms.size ? this.split() : this.openRoom());
    this.admit(room, id, { name });
    if (this.byPlayer.size === 1) this.syncSolo(true);
    return room;
  }

  leave(id) {
    this.leaveMany([id]);
  }

  leaveMany(ids) {
    for (const id of ids) {
      const room = this.byPlayer.get(id);
      if (!room) continue;
      this.remove(room, id);
      this.lastMove.delete(id);
    }
    if (this.byPlayer.size === 1) {
      this.syncSolo(true);
      return;
    }
    this.repairSingletons();
  }

  repairSingletons() {
    const keep = this.keepRooms(roomsNeeded(this.byPlayer.size));
    for (const room of this.rooms) {
      if (size(room) !== 1 || keep.includes(room)) continue;
      const destination = keep.find(candidate => size(candidate) === 1) ?? keep.find(hasSeat);
      this.move(room.inputs.keys().next().value, destination);
    }
    for (const room of keep) {
      if (size(room) !== 1) continue;
      const donors = keep.filter(candidate => size(candidate) > 2);
      this.move(this.moveCandidates(donors)[0].id, room);
    }
  }

  drain(keep, donors, deaths, states) {
    for (const source of donors) {
      const ready = [...source.inputs.keys()].filter(id => deaths.has(id));
      for (const id of ready) {
        const passengers = size(source) === 2 ? [...source.inputs.keys()] : [id];
        for (const passenger of passengers) {
          const destination = keep.find(hasSeat);
          this.move(passenger, destination);
          states.set(destination, null);
        }
        if (!size(source)) {
          states.delete(source);
          break;
        }
        states.set(source, null);
      }
    }
  }

  step() {
    this.tick++;
    const keep = this.keepRooms(roomsNeeded(this.byPlayer.size));
    const donors = [...this.rooms].filter(room => !keep.includes(room)).sort(smallestFirst);
    const before = new Map(donors.flatMap(room => [...room.inputs.keys()].map(id => {
      const { deaths, respawnAt } = room.players.get(id);
      return [id, { deaths, respawnAt }];
    })));
    const states = new Map([...this.rooms].map(room => [room, room.step()]));
    const deaths = new Set([...before].filter(([id, old]) => {
      const current = this.byPlayer.get(id).players.get(id);
      return old.respawnAt || current.respawnAt || current.deaths > old.deaths;
    }).map(([id]) => id));
    this.drain(keep, donors, deaths, states);
    for (const [room, state] of states) if (!state) states.set(room, room.snapshot());
    return states;
  }
}
