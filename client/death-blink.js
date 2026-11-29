import "./death-blink.css";

const closingMs = 130;
const openingMs = 92;
const open = ["translateY(-100%)", "translateY(100%)"];
const nearlyShut = ["translateY(-20%)", "translateY(20%)"];
const shut = ["translateY(0)", "translateY(0)"];

export function createDeathBlink(game) {
  const layer = document.createElement("div");
  layer.className = "death-blink";
  layer.setAttribute("aria-hidden", "true");
  layer.innerHTML =
    '<div class="death-blink-upper"></div><div class="death-blink-lower"></div><div class="death-blink-shade"></div>';
  game.append(layer);
  const [upper, lower, shade] = layer.children;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let active = [];
  let phase = "open";
  let lastDeaths;
  let dead = false;
  let spawnPending = false;

  function clearAnimations() {
    for (const animation of active) animation.cancel();
    active = [];
  }

  function cancel() {
    clearAnimations();
    phase = "open";
    spawnPending = false;
  }

  function lids(from, to, duration, easing, fill = "both") {
    clearAnimations();
    active = [upper, lower].map((lid, index) =>
      lid.animate([{ transform: from[index] }, { transform: to[index] }], {
        duration,
        easing,
        fill,
      }),
    );
  }

  function close() {
    cancel();
    if (reduced.matches) {
      phase = "dim";
      active = [
        shade.animate([{ opacity: 0.48 }, { opacity: 0.48 }], {
          duration: 0,
          fill: "both",
        }),
      ];
    } else {
      phase = "closing";
      lids(open, nearlyShut, closingMs, "cubic-bezier(.42, .1, .72, 1)");
    }
  }

  function present() {
    if (!spawnPending) return !dead;
    if (phase === "dim") {
      cancel();
      active = [shade.animate([{ opacity: 0.48 }, { opacity: 0 }], 70)];
      return true;
    }
    phase = "open";
    spawnPending = false;
    lids(shut, open, openingMs, "cubic-bezier(.12, .68, .24, 1)", "backwards");
    return true;
  }

  return {
    observe({ deaths, respawnAt }, playing) {
      const died = deaths > lastDeaths;
      const spawned = !respawnAt && (dead || died);
      dead = Boolean(respawnAt);
      lastDeaths = deaths;
      if (died && playing) close();
      if (spawned && phase !== "open") spawnPending = true;
      return { died, spawned };
    },
    present,
    fall() {
      if (phase !== "closing") return 0;
      return 0.3 * (active[0].effect.getComputedTiming().progress ?? 0);
    },
    cancel,
    reset() {
      cancel();
      dead = false;
      lastDeaths = undefined;
    },
  };
}
