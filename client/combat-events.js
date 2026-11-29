// Don't replay combat older than the longest HUD wound animation.
export const COMBAT_WINDOW = 0.9;

export function createCombatEvents(now = () => performance.now()) {
  let latestId = 0;
  let previousPlayers = [];
  let pending = [];

  function discard() { pending = []; }

  return {
    observe({ time, players, shots }, active) {
      if (!active) discard();
      else if (pending[0]?.time < time - COMBAT_WINDOW) {
        pending = pending.filter((event) => event.time >= time - COMBAT_WINDOW);
      }
      const first = shots.findIndex((shot) => shot.id > latestId);
      if (first !== -1) {
        latestId = shots.at(-1).id;
        if (active) {
          const receivedAt = now();
          const deaths = new Map();
          for (let i = first; i < shots.length; i++) {
            const shot = shots[i];
            if (shot.kill && !deaths.has(shot.hit)) deaths.set(shot.hit, shot.id);
          }
          for (let i = first; i < shots.length; i++) {
            const shot = shots[i];
            const targets = deaths.get(shot.hit) >= shot.id ? previousPlayers : players;
            const struck = targets.find((p) => p.id === shot.hit);
            // A shot from a traded frag can follow its shooter's death in this packet.
            const shooters = deaths.has(shot.player) ? previousPlayers : players;
            const shooterLife = shooters.find((p) => p.id === shot.player)?.life;
            pending.push({ time, receivedAt, shot, struck, shooterLife });
          }
        }
      }
      previousPlayers = players;
    },
    take() {
      const cutoff = now() - COMBAT_WINDOW * 1000;
      const events = pending.filter((event) => event.receivedAt >= cutoff);
      discard();
      return events;
    },
    discard,
    reset() {
      discard();
      latestId = 0;
      previousPlayers = [];
    },
  };
}
