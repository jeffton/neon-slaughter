import "./death-blink.css";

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
  let lastDeaths;

  function cancel() {
    for (const animation of active) animation.cancel();
    active = [];
  }

  function shutter(lid, rest) {
    return lid.animate(
      [
        { transform: rest, easing: "cubic-bezier(.52, .12, .8, .4)" },
        { transform: "translateY(0)", offset: 0.25 },
        {
          transform: "translateY(0)",
          offset: 0.38,
          easing: "cubic-bezier(.09, .71, .22, 1)",
        },
        { transform: rest },
      ],
      180,
    );
  }

  function play() {
    cancel();
    if (reduced.matches) {
      active = [shade.animate([{ opacity: 0.24 }, { opacity: 0 }], 70)];
    } else {
      active = [
        shutter(upper, "translateY(-100%)"),
        shutter(lower, "translateY(100%)"),
      ];
    }
  }

  return {
    observe(deaths, playing) {
      if (playing && deaths > lastDeaths) play();
      lastDeaths = deaths;
    },
    cancel,
    reset() {
      cancel();
      lastDeaths = undefined;
    },
  };
}
