import assert from 'node:assert/strict';
import test from 'node:test';
import { ARENA_DURATION_TICKS, Game } from './game.js';
import { Matches, ROOM_SEATS } from './rooms.js';

const entries = room => [...room.inputs.keys()];
const sizes = matches => [...matches.rooms].map(room => room.inputs.size).sort((a, b) => a - b);
const occupant = (matches, id) => matches.byPlayer.get(id).players.get(id);

function fixture() {
  const createGame = () => new Game({ random: () => 0 });
  return new Matches({ firstGame: createGame(), createGame });
}

function joinRange(matches, from, through) {
  for (let i = from; i <= through; i++) matches.join(`p${i}`, `Fighter ${i}`);
}

function kill(matches, id) {
  const room = matches.byPlayer.get(id);
  room.damage(room.players.get(id), 100);
}

function verify(matches) {
  const total = matches.byPlayer.size;
  const assigned = new Set();
  for (const room of matches.rooms) {
    const ids = entries(room);
    assert.ok(ids.length >= (total === 1 ? 1 : 2) && ids.length <= ROOM_SEATS);
    assert.equal(room.brains.size, total === 1 ? 2 : 0);
    for (const id of ids) {
      assert.ok(!assigned.has(id));
      assert.equal(matches.byPlayer.get(id), room);
      assigned.add(id);
    }
  }
  assert.equal(assigned.size, total);
}

function drainAll(matches) {
  while (matches.rooms.size > Math.ceil(matches.byPlayer.size / ROOM_SEATS)) {
    for (const room of matches.rooms) kill(matches, entries(room)[0]);
    const previous = [...matches.byPlayer].map(([id, room]) => [id, room]);
    const state = matches.step();
    assert.ok(previous.some(([id, room]) => matches.byPlayer.get(id) !== room));
    verify(matches);
    for (const [room, snapshot] of state) assert.deepEqual(snapshot, room.snapshot());
  }
}

test('ninth admits with three incumbent moves, prefers a death and preserves the session', () => {
  const matches = fixture();
  joinRange(matches, 1, 8);
  const original = matches.byPlayer.get('p1');
  const player = occupant(matches, 'p8');
  const oldMembership = player.membership;
  const look = player.look;
  player.kills = 7;
  player.ack = 42;
  original.inputs.get('p8').rewindTicks = 8;
  kill(matches, 'p8');
  original.inputs.get('p8').pending = { seq: 43, jump: true, fire: true };

  const next = matches.join('p9', 'Fighter 9');
  assert.deepEqual(sizes(matches), [4, 5]);
  assert.equal(entries(original).length, 5);
  assert.equal(matches.byPlayer.get('p8'), next);
  const moved = occupant(matches, 'p8');
  assert.deepEqual([moved.name, moved.kills, moved.deaths, moved.look, moved.ack, moved.hp], ['Fighter 8', 7, 1, look, 42, 100]);
  assert.ok(moved.membership > oldMembership);
  assert.equal(next.inputs.get('p8').pending, null);
  assert.equal(next.inputs.get('p8').rewindTicks, 8);
  assert.equal(original.inputs.has('p8'), false);
  verify(matches);
});

test('later full split moves one player, and solo bots are global', () => {
  const matches = fixture();
  joinRange(matches, 1, 1);
  verify(matches);
  joinRange(matches, 2, 16);
  verify(matches);
  const prior = new Map(matches.byPlayer);
  joinRange(matches, 17, 17);
  assert.deepEqual(sizes(matches), [2, 7, 8]);
  assert.equal([...prior].filter(([id, room]) => matches.byPlayer.get(id) !== room).length, 1);
  verify(matches);

  for (let i = 2; i <= 17; i++) {
    matches.leave(`p${i}`);
    verify(matches);
  }
  const previousId = [...matches.rooms][0].roomId;
  matches.leave('p1');
  assert.equal(matches.rooms.size, 0);
  const fresh = matches.join('p1', 'Rejoined');
  assert.equal(fresh, matches.firstGame);
  assert.ok(fresh.roomId > previousId);
  assert.equal(occupant(matches, 'p1').kills, 0);
  verify(matches);
});

test('smallest room drains at deaths, moving its final pair together without resetting the receiver', () => {
  const matches = fixture();
  joinRange(matches, 1, 9);
  const donor = matches.byPlayer.get('p9');
  const receiver = [...matches.rooms].find(room => room !== donor);
  const incumbents = new Map(entries(receiver).map(id => [id, occupant(matches, id).membership]));
  const donorIds = entries(donor).filter(id => id !== 'p9');
  matches.leave('p9');
  assert.deepEqual(sizes(matches), [3, 5]);
  assert.equal(matches.step().size, 2);
  const clock = receiver.arenaStartedAt;
  kill(matches, donorIds[0]);
  const drained = matches.step();
  assert.deepEqual(sizes(matches), [2, 6]);
  assert.deepEqual(drained.get(donor).players.map(p => p.id), donorIds.slice(1));
  assert.equal(drained.get(receiver).players.length, 6);
  kill(matches, donorIds[1]);
  const merged = matches.step();
  assert.deepEqual(sizes(matches), [8]);
  assert.deepEqual([...merged.keys()], [receiver]);
  assert.equal(receiver.arenaStartedAt, clock);
  for (const [id, membership] of incumbents) assert.equal(occupant(matches, id).membership, membership);
  for (const id of donorIds) assert.equal(matches.byPlayer.get(id), receiver);
});

test('a join cancels a pending drain, and a later singleton uses a spare seat', () => {
  const matches = fixture();
  joinRange(matches, 1, 9);
  const small = matches.byPlayer.get('p9');
  matches.leave('p9');
  const before = new Map(matches.byPlayer);
  const first = entries(small)[0];
  kill(matches, first);
  assert.equal(matches.join('new', 'New'), small);
  matches.step();
  for (const [id, room] of before) assert.equal(matches.byPlayer.get(id), room);
  assert.deepEqual(sizes(matches), [4, 5]);

  joinRange(matches, 10, 17);
  const tiny = matches.byPlayer.get('p17');
  assert.deepEqual(sizes(matches), [2, 7, 8]);
  joinRange(matches, 18, 18);
  assert.equal(matches.byPlayer.get('p18'), tiny);
  for (const id of entries(tiny).filter(id => id !== 'p17')) matches.leave(id);
  assert.equal(matches.rooms.has(tiny), false);
  verify(matches);
});

test('a ninth arrival after a partial drain does not undo an earlier transfer', () => {
  const matches = fixture();
  joinRange(matches, 1, 9);
  const donor = matches.byPlayer.get('p9');
  matches.leave('p9');
  const transferred = entries(donor)[0];
  kill(matches, transferred);
  matches.step();
  assert.deepEqual(sizes(matches), [2, 6]);
  const before = new Map(matches.byPlayer);
  assert.equal(matches.join('replacement', 'Replacement'), donor);
  matches.step();
  assert.deepEqual(sizes(matches), [3, 6]);
  for (const [id, room] of before) assert.equal(matches.byPlayer.get(id), room);
});

test('a singleton borrows one dead player when every other room is full', () => {
  const matches = fixture();
  joinRange(matches, 1, 24);
  const [tiny, donor] = matches.rooms;
  const [stay, leave, ...others] = entries(tiny);
  for (const id of others) matches.leave(id);
  const dead = entries(donor).at(-1);
  kill(matches, dead);
  matches.leave(leave);
  assert.equal(matches.byPlayer.get(stay), tiny);
  assert.equal(matches.byPlayer.get(dead), tiny);
  assert.deepEqual(sizes(matches), [2, 7, 8]);
  verify(matches);
});

test('a departure sweep repairs the singleton after all vacancies are known', () => {
  const matches = fixture();
  joinRange(matches, 1, 24);
  const [small, vacant, full] = matches.rooms;
  const [departing, survivor, ...others] = entries(small);
  matches.leaveMany(others);
  const extraDepartures = entries(vacant).slice(0, 2);
  const dead = entries(full).at(-1);
  kill(matches, dead);
  const before = new Map([...matches.byPlayer].map(([id]) => [id, occupant(matches, id).membership]));
  const fullLife = full.life;

  matches.leaveMany([departing, ...extraDepartures]);

  assert.deepEqual(sizes(matches), [7, 8]);
  assert.equal(matches.byPlayer.get(survivor), vacant);
  assert.deepEqual([...matches.byPlayer.keys()].filter(id => occupant(matches, id).membership !== before.get(id)), [survivor]);
  assert.equal(full.life, fullLife);
  assert.ok(occupant(matches, dead).respawnAt);
  verify(matches);
});

test('two donor singletons move directly into the retained room', () => {
  const matches = fixture();
  joinRange(matches, 1, 24);
  const [keep, ...donors] = matches.rooms;
  const retained = entries(keep).slice(0, 6);
  const transferred = donors.map(room => entries(room)[0]);
  const keepLife = keep.life;
  const donorLives = donors.map(room => room.life);

  matches.leaveMany([...entries(keep).slice(6), ...donors.flatMap(room => entries(room).slice(1))]);

  assert.deepEqual([...matches.rooms], [keep]);
  assert.deepEqual(entries(keep), [...retained, ...transferred]);
  assert.equal(keep.life, keepLife + 2);
  assert.deepEqual(donors.map(room => room.life), donorLives);
  verify(matches);
});

test('a retained singleton takes a donor singleton without borrowing from the full room', () => {
  const matches = fixture();
  joinRange(matches, 1, 24);
  const [full, keep, donor] = matches.rooms;
  const [stays, ...leavingKeep] = entries(keep);
  const [moves, ...leavingDonor] = entries(donor);
  const membership = occupant(matches, stays).membership;
  const fullLife = full.life;

  matches.leaveMany([...leavingKeep, ...leavingDonor]);

  assert.deepEqual([...matches.rooms], [full, keep]);
  assert.deepEqual(entries(keep), [stays, moves]);
  assert.equal(occupant(matches, stays).membership, membership);
  assert.equal(full.life, fullLife);
  verify(matches);
});

test('one sweep leaves a single survivor in place and starts only their solo bots', () => {
  const matches = fixture();
  joinRange(matches, 1, 9);
  const survivor = 'p9';
  const room = matches.byPlayer.get(survivor);
  const membership = occupant(matches, survivor).membership;
  const other = [...matches.rooms].find(candidate => candidate !== room);
  const otherLife = other.life;
  const roomLife = room.life;

  matches.leaveMany([...entries(room).filter(id => id !== survivor), ...entries(other)]);

  assert.equal(matches.byPlayer.get(survivor), room);
  assert.equal(occupant(matches, survivor).membership, membership);
  assert.equal(room.life, roomLife + room.botCount);
  assert.equal(other.life, otherLife);
  verify(matches);
});

test('a death that rotates only the donor still qualifies for migration', () => {
  const matches = fixture();
  joinRange(matches, 1, 9);
  const donor = matches.byPlayer.get('p9');
  const receiver = [...matches.rooms].find(room => room !== donor);
  matches.leave('p9');
  const id = entries(donor)[0];
  const oldEpoch = donor.arenaEpoch;
  donor.arenaStartedAt = donor.tick - ARENA_DURATION_TICKS;
  donor.players.get(id).y = -10;
  const states = matches.step();
  assert.equal(donor.arenaEpoch, oldEpoch + 1);
  assert.equal(matches.byPlayer.get(id), receiver);
  assert.equal(occupant(matches, id).deaths, 1);
  assert.deepEqual(states.get(receiver), receiver.snapshot());
});

test('randomized churn keeps every human assigned exactly once and converges after deaths', () => {
  const matches = fixture();
  let seed = 147;
  const next = n => {
    seed = (Math.imul(1_664_525, seed) + 1_013_904_223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  };
  for (let i = 0; i < 350; i++) {
    const ids = [...matches.byPlayer.keys()];
    const decision = next(8);
    if (decision < 4 || !ids.length) matches.join(`round-${i}`, `Fighter ${i}`);
    else if (decision < 6) matches.leave(ids[next(ids.length)]);
    else if (decision === 6) matches.leaveMany([ids[next(ids.length)], ids[next(ids.length)]]);
    else kill(matches, ids[next(ids.length)]);
    if (next(3) === 0) matches.step();
    verify(matches);
  }
  drainAll(matches);
});
