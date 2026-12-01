/*
 * Psychedelic toon layer: a wallpaper in three depth layers (far, mid, near)
 * that shift with the pointer for parallax. Stars drift across it and snakes
 * slither across it; eyes, melting smileys, flowers, dancing mushrooms and
 * skulls sprouting mushrooms and flowers stay put and watch the pointer. Also
 * the jittery cartoon cursor, and tap-to-open for portals on touch screens.
 *
 * Everything here is decoration. Without this script the page still works; the
 * native cursor is only hidden once the custom one exists.
 *
 * Body motion (snakes, cursor boil) runs "on twos" at 12 fps, the way a 90s TV
 * cartoon was shot, so the jitter is a choice, not a dropped frame.
 */
(() => {
  "use strict";

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canHover = matchMedia("(hover: hover)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const TICK_MS = 1000 / 12;
  const CLICKABLE = "a[href], button, [role='button'], summary, label, select, .portal";

  const PAD = 48; // how far each layer overhangs the screen: `#psych-bg .layer` inset
  const PARALLAX = 34; // px the nearest layer shifts at the screen's edge
  const LAYERS = [
    { name: "far", depth: 0.25 },
    { name: "mid", depth: 0.55 },
    { name: "near", depth: 1 },
  ];

  const C = {
    ink: "#0a0a0a",
    white: "#f6efe6",
    yellow: "#ffc21a",
    purple: "#c65ee8",
    blue: "#0a6cff",
    red: "#f23b3b",
    green: "#8ad17a",
    orange: "#ff8a1c",
    pink: "#ff7eb6",
  };

  const pointer = { x: innerWidth / 2, y: innerHeight / 2 };

  // Seeded so the same window size always draws the same wallpaper.
  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const f = (n) => Math.round(n * 10) / 10;
  const pick = (r, list) => list[Math.floor(r() * list.length)];

  function weighted(r, table) {
    const total = table.reduce((sum, [, w]) => sum + w, 0);
    let roll = r() * total;
    for (const [name, w] of table) {
      roll -= w;
      if (roll < 0) return name;
    }
    return table[0][0];
  }

  function sparklePath(s) {
    const k = f(s * 0.16);
    return `M0,${-s} Q${k},${-k} ${s},0 Q${k},${k} 0,${s} Q${-k},${k} ${-s},0 Q${-k},${-k} 0,${-s}Z`;
  }

  // Shapes drawn once as a fat ink silhouette and again filled on top, so the
  // overlapping parts merge into one inked outline: the cel look.
  function inked(shapes, fill, weight) {
    return (
      `<g fill="${C.ink}" stroke="${C.ink}" stroke-width="${weight}" stroke-linejoin="round">${shapes}</g>` +
      `<g fill="${fill}">${shapes}</g>`
    );
  }

  // A thick ink line with a coloured core: stems, arms.
  function tube(d, color, outer, inner) {
    const cap = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';
    return (
      `<path d="${d}" ${cap} stroke="${C.ink}" stroke-width="${outer}"/>` +
      `<path d="${d}" ${cap} stroke="${color}" stroke-width="${inner}"/>`
    );
  }

  const delay = (r, period) => `style="animation-delay:${f(-r() * period)}s"`;

  // Two blinking eyes that look at the pointer, for any face.
  function face(r, { dx, y, rx, ry, mx, my, reach }) {
    return (
      `<g class="tracker" data-mx="${mx}" data-my="${my}" data-reach="${reach}">` +
      `<g class="pupil"><g class="blinker">` +
      `<ellipse cx="${-dx}" cy="${y}" rx="${rx}" ry="${ry}" fill="${C.ink}"/>` +
      `<ellipse cx="${dx}" cy="${y}" rx="${rx}" ry="${ry}" fill="${C.ink}"/>` +
      `</g></g></g>`
    );
  }

  let clipId = 0;

  // Every motif is drawn around (0,0) and fits a ~150 unit box. A `.tracker`
  // group looks at the pointer by moving its `.pupil` child up to data-mx/my.
  const motifs = {
    eye() {
      const id = `psych-eye-${clipId++}`;
      const lens = "M-72,0 Q0,-62 72,0 Q0,62 -72,0Z";
      return (
        `<g class="tracker" data-mx="30" data-my="13" data-reach="220">` +
        `<clipPath id="${id}"><path d="${lens}"/></clipPath>` +
        `<path d="${lens}" fill="${C.white}"/>` +
        `<g clip-path="url(#${id})">` +
        `<g class="pupil"><circle r="27" fill="${C.yellow}" stroke="${C.ink}" stroke-width="5"/>` +
        `<circle r="13" fill="${C.ink}"/><path d="${sparklePath(8)}" fill="${C.purple}"/></g>` +
        `<rect class="lid" x="-80" y="-40" width="160" height="80" fill="${C.red}"/>` +
        `</g>` +
        `<path d="${lens}" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linejoin="round"/>` +
        `</g>`
      );
    },

    // Drips sag longer and longer, a drop lets go, the drip snaps back. The
    // drip and its drop share an animation delay, so they stay in step.
    smiley(r) {
      let shapes = '<circle r="56"/>';
      let drops = "";
      for (const x of [-32, -6, 24]) {
        const h = 30 + r() * 25;
        const sync = delay(r, 4.8);
        shapes += `<rect class="drip" ${sync} x="${x - 9}" y="24" width="18" height="${f(h)}" rx="9"/>`;
        drops +=
          `<g transform="translate(${x} ${f(24 + h * 1.9 - 4)})"><g class="drop" ${sync}>` +
          `<circle r="8" fill="${C.ink}"/><circle r="4.5" fill="${C.yellow}"/></g></g>`;
      }
      return (
        drops +
        inked(shapes, C.yellow, 11) +
        face(r, { dx: 19, y: -14, rx: 6.5, ry: 12, mx: 9, my: 7, reach: 260 }) +
        `<path d="M-32,8 Q-10,38 4,30 Q20,24 32,8" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/>`
      );
    },

    flower(r) {
      let petals = "";
      for (let i = 0; i < 8; i++) {
        petals += `<ellipse cy="-42" rx="17" ry="27" transform="rotate(${i * 45})"/>`;
      }
      return (
        `<g class="spin">${inked(petals, pick(r, [C.green, C.blue, C.purple, C.pink]), 10)}</g>` +
        `<circle r="27" fill="${C.orange}" stroke="${C.ink}" stroke-width="5"/>` +
        face(r, { dx: 9, y: -5, rx: 4.5, ry: 4.5, mx: 5, my: 4, reach: 240 }) +
        `<path d="M-11,7 Q0,17 11,7" fill="none" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>`
      );
    },

    sparkle(r) {
      const fill = pick(r, [C.purple, C.blue, C.red, C.green, C.yellow]);
      return (
        `<g class="twinkle" ${delay(r, 1.5)}>` +
        `<path d="${sparklePath(38)}" fill="${fill}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
        `</g>`
      );
    },

    // Hops, squashes and sways, waving both arms.
    mushroom(r) {
      const cap = pick(r, [C.red, C.purple, C.blue]);
      return (
        `<g class="dance" ${delay(r, 0.9)}>` +
        `<g class="arm arm-l">${tube("M-18,28 Q-36,22 -44,4", C.white, 11, 5)}</g>` +
        `<g class="arm arm-r">${tube("M18,28 Q36,22 44,4", C.white, 11, 5)}</g>` +
        `<ellipse cx="-13" cy="64" rx="11" ry="6" fill="${C.ink}"/><ellipse cx="13" cy="64" rx="11" ry="6" fill="${C.ink}"/>` +
        `<path d="M-20,0 Q-28,44 -20,62 L20,62 Q28,44 20,0Z" fill="${C.white}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
        face(r, { dx: 8, y: 22, rx: 3.5, ry: 6, mx: 4, my: 3, reach: 220 }) +
        `<path d="M-8,38 Q0,46 8,38" fill="none" stroke="${C.ink}" stroke-width="3.5" stroke-linecap="round"/>` +
        `<path d="M-64,4 Q-60,-58 0,-60 Q60,-58 64,4 Q0,-10 -64,4Z" fill="${cap}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
        `<circle cx="-26" cy="-28" r="9" fill="${C.white}"/><circle cx="10" cy="-40" r="7" fill="${C.white}"/>` +
        `<circle cx="30" cy="-16" r="8" fill="${C.white}"/><circle cx="-2" cy="-14" r="5" fill="${C.white}"/>` +
        `</g>`
      );
    },

    // A skull with a mushroom growing out of one eye socket and a flower out of
    // the other, both swaying from the socket.
    skull(r) {
      const bone = pick(r, [C.white, C.purple]);
      const head =
        '<path d="M-54,6 C-62,-66 62,-66 54,6 C54,18 44,24 40,28 L-40,28 C-44,24 -54,18 -54,6Z"/>' +
        '<rect x="-32" y="18" width="64" height="32" rx="9"/>';
      let petals = "";
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        petals += `<circle cx="${f(28 + Math.cos(a) * 10)}" cy="${f(-70 + Math.sin(a) * 10)}" r="8"/>`;
      }
      const mushroom =
        `<g class="sprout" ${delay(r, 2.4)}>` +
        tube("M-22,-4 Q-34,-34 -26,-58", C.white, 13, 7) +
        `<path d="M-48,-54 Q-46,-84 -26,-86 Q-6,-84 -4,-54 Q-26,-62 -48,-54Z" fill="${C.red}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/>` +
        `<circle cx="-34" cy="-70" r="4.5" fill="${C.white}"/><circle cx="-18" cy="-76" r="3.5" fill="${C.white}"/>` +
        `</g>`;
      const flower =
        `<g class="sprout" ${delay(r, 2.4)}>` +
        tube("M22,-4 Q36,-34 28,-64", C.green, 10, 5) +
        `<ellipse cx="38" cy="-34" rx="9" ry="4.5" transform="rotate(-30 38 -34)" fill="${C.green}" stroke="${C.ink}" stroke-width="3"/>` +
        inked(petals, pick(r, [C.pink, C.yellow, C.blue]), 6) +
        `<circle cx="28" cy="-70" r="6.5" fill="${C.orange}" stroke="${C.ink}" stroke-width="3"/>` +
        `</g>`;
      return (
        inked(head, bone, 10) +
        `<ellipse cx="-22" cy="-4" rx="14" ry="16" fill="${C.ink}"/><ellipse cx="22" cy="-4" rx="14" ry="16" fill="${C.ink}"/>` +
        `<path d="M0,14 L-7,25 L7,25Z" fill="${C.ink}"/>` +
        `<path d="M-16,30 V48 M0,30 V48 M16,30 V48" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>` +
        mushroom +
        flower
      );
    },

    snake(r) {
      const [body, stripe] = pick(r, [
        [C.red, C.yellow],
        [C.purple, C.orange],
        [C.green, C.yellow],
        [C.blue, C.pink],
      ]);
      const tongue = body === C.red ? C.pink : C.red;
      const line = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';
      return (
        `<g class="snake" data-phase="${f(r() * 6.28)}" data-speed="${f(0.6 + r() * 0.4)}">` +
        `<path class="s-path" ${line} stroke="${C.ink}" stroke-width="32"/>` +
        `<path class="s-path" ${line} stroke="${body}" stroke-width="22"/>` +
        `<path class="s-path" fill="none" stroke-linejoin="round" stroke="${stripe}" stroke-width="22" stroke-dasharray="9 15"/>` +
        `<g class="s-head">` +
        `<path class="tongue" d="M18,2 H34 L40,-4 M34,2 L40,8" ${line} stroke="${tongue}" stroke-width="3.5"/>` +
        `<ellipse rx="24" ry="18" fill="${body}" stroke="${C.ink}" stroke-width="5"/>` +
        `<g class="tracker" data-mx="3.5" data-my="3.5" data-reach="200" transform="translate(7,-6)">` +
        `<circle r="8.5" fill="${C.white}" stroke="${C.ink}" stroke-width="3"/>` +
        `<g class="pupil"><g class="blinker"><circle r="4" fill="${C.ink}"/></g></g>` +
        `</g>` +
        `</g>` +
        `</g>`
      );
    },
  };

  // The motifs that stay put, in the middle layer.
  const ANCHORED = [
    ["eye", 2],
    ["smiley", 3],
    ["flower", 2],
    ["mushroom", 3],
    ["skull", 3],
  ];
  const DOT_COLORS = [C.purple, C.blue, C.red, C.green, C.yellow, C.orange, C.pink];

  const bg = { root: null, layers: [], drifters: [], trackers: [], snakes: [] };

  function jit(r, inner) {
    const style = `animation-delay:${f(-r() * 2)}s;animation-duration:${f(0.42 + r() * 0.3)}s`;
    return `<g class="jit" style="${style}">${inner}</g>`;
  }

  function place(x, y, rot, sx, sy) {
    return `translate(${f(x)} ${f(y)}) rotate(${f(rot)}) scale(${sx.toFixed(2)} ${sy.toFixed(2)})`;
  }

  // A drifter moves across its layer at (vx, vy) px/s and wraps round the edges;
  // `wave` makes it wander up and down as it goes (the snakes).
  function drifter(list, spec, inner) {
    list.push({ wave: 0, phase: 0, ...spec });
    const d = list[list.length - 1];
    return `<g class="drifter" transform="${place(d.x, d.y, d.rot, d.sx, d.s)}">${inner}</g>`;
  }

  function buildBackground() {
    const sw = innerWidth;
    const sh = innerHeight;
    const w = sw + PAD * 2;
    const h = sh + PAD * 2;
    const unit = Math.min(sw, sh) < 640 ? 0.72 : 1;
    const r = rng(1991);
    const html = { far: "", mid: "", near: "" };
    const specs = { far: [], mid: [], near: [] };
    clipId = 0;

    // Far: a slow field of tiny stars and dots.
    const farCount = Math.round((w * h) / 14000);
    for (let i = 0; i < farCount; i++) {
      const spec = {
        x: r() * w,
        y: r() * h,
        vx: -10 * (0.6 + r() * 0.8),
        vy: (r() - 0.5) * 6,
        rot: r() * 90,
        sx: 1,
        s: 1,
      };
      let inner;
      if (r() < 0.4) {
        spec.s = spec.sx = unit * (0.12 + r() * 0.1);
        inner = motifs.sparkle(r);
      } else {
        inner = `<circle r="${f(2 + r() * 3)}" fill="${pick(r, DOT_COLORS)}"/>`;
      }
      html.far += drifter(specs.far, spec, inner);
    }

    // Mid: the motifs that stay put, on a loose staggered grid...
    const cell = (sw < 640 ? 160 : 220) * unit;
    const rows = Math.ceil(h / (cell * 0.9)) + 1;
    const cols = Math.ceil(w / cell) + 1;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = (col + (row % 2) * 0.5) * cell + (r() - 0.5) * cell * 0.3;
        const y = row * cell * 0.9 + (r() - 0.5) * cell * 0.3;
        const kind = weighted(r, ANCHORED);
        const s = (cell / 220) * (0.6 + r() * 0.3);
        const rot = (r() - 0.5) * (kind === "skull" || kind === "mushroom" ? 24 : 50);
        html.mid += `<g transform="${place(x, y, rot, s, s)}">${jit(r, motifs[kind](r))}</g>`;
      }
    }
    // ...and stars drifting a little faster in front of them.
    const midCount = Math.round((w * h) / 60000);
    for (let i = 0; i < midCount; i++) {
      const s = unit * (0.3 + r() * 0.22);
      html.mid += drifter(
        specs.mid,
        { x: r() * w, y: r() * h, vx: -20 * (0.6 + r() * 0.8), vy: (r() - 0.5) * 10, rot: r() * 90, sx: s, s },
        motifs.sparkle(r),
      );
    }

    // Near: big stars, and snakes slithering across the screen.
    const nearCount = Math.max(3, Math.round(sw / 320));
    for (let i = 0; i < nearCount; i++) {
      const s = unit * (0.55 + r() * 0.4);
      html.near += drifter(
        specs.near,
        { x: r() * w, y: r() * h, vx: -36 * (0.7 + r() * 0.6), vy: (r() - 0.5) * 14, rot: r() * 90, sx: s, s },
        jit(r, motifs.sparkle(r)),
      );
    }
    const snakeCount = Math.max(2, Math.round(sw / 420));
    for (let i = 0; i < snakeCount; i++) {
      const dir = r() < 0.5 ? 1 : -1;
      const s = unit * (0.8 + r() * 0.35);
      html.near += drifter(
        specs.near,
        {
          x: r() * w,
          y: (0.08 + r() * 0.84) * h,
          vx: dir * (45 + r() * 35) * s,
          vy: 0,
          rot: (r() - 0.5) * 16,
          sx: dir * s,
          s,
          wave: 24 * s,
          phase: r() * 6.28,
        },
        jit(r, motifs.snake(r)),
      );
    }

    const root = document.createElement("div");
    root.id = "psych-bg";
    root.setAttribute("aria-hidden", "true");
    root.innerHTML = LAYERS.map(
      (L) =>
        `<div class="layer layer-${L.name}">` +
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" focusable="false">${html[L.name]}</svg>` +
        `</div>`,
    ).join("");

    if (bg.root) bg.root.replaceWith(root);
    else document.body.prepend(root);
    bg.root = root;

    bg.layers = LAYERS.map((L, i) => ({ el: root.children[i], depth: L.depth }));
    bg.drifters = [];
    LAYERS.forEach((L, i) => {
      const els = root.children[i].querySelectorAll(".drifter");
      specs[L.name].forEach((d, k) => bg.drifters.push({ ...d, el: els[k], w, h }));
    });
    bg.trackers = Array.from(root.querySelectorAll(".tracker"), (el) => ({
      el,
      pupil: el.querySelector(".pupil"),
      mx: Number(el.getAttribute("data-mx")),
      my: Number(el.getAttribute("data-my")),
      reach: Number(el.getAttribute("data-reach")),
    }));
    bg.snakes = Array.from(root.querySelectorAll(".snake"), (el) => ({
      paths: el.querySelectorAll(".s-path"),
      head: el.querySelector(".s-head"),
      phase: Number(el.getAttribute("data-phase")),
      speed: Number(el.getAttribute("data-speed")),
    }));

    drawSnakes(clock());
    lookAtPointer();
  }

  function drift(d, dt, t) {
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    const m = 140 * Math.abs(d.s);
    if (d.x < -m) d.x = d.w + m;
    else if (d.x > d.w + m) d.x = -m;
    if (d.y < -m) d.y = d.h + m;
    else if (d.y > d.h + m) d.y = -m;
    const y = d.wave ? d.y + Math.sin(t * 0.6 + d.phase) * d.wave : d.y;
    d.el.setAttribute("transform", place(d.x, y, d.rot, d.sx, d.s));
  }

  const SNAKE_LEN = 150;
  const SNAKE_POINTS = 18;

  // The wave runs from head to tail, the way a snake pushes itself along.
  function drawSnake(s, t) {
    const pts = [];
    for (let i = 0; i <= SNAKE_POINTS; i++) {
      const u = i / SNAKE_POINTS;
      const amp = 22 * (1 - 0.45 * u); // the tail thrashes, the head steadies
      const y = amp * Math.sin(u * Math.PI * 2.4 + t * s.speed * Math.PI * 2 + s.phase);
      pts.push([f(-SNAKE_LEN / 2 + SNAKE_LEN * u), f(y)]);
    }
    const d = "M" + pts.map((p) => p.join(",")).join(" L");
    for (const path of s.paths) path.setAttribute("d", d);
    const [hx, hy] = pts[SNAKE_POINTS];
    const [px, py] = pts[SNAKE_POINTS - 1];
    const angle = (Math.atan2(hy - py, hx - px) * 180) / Math.PI;
    s.head.setAttribute("transform", `translate(${hx},${hy}) rotate(${f(angle)})`);
  }

  function drawSnakes(t) {
    for (const s of bg.snakes) drawSnake(s, t);
  }

  function lookAtPointer() {
    for (const tr of bg.trackers) {
      const m = tr.el.getScreenCTM();
      if (!m) continue;
      // The pointer in the eye's own (rotated, scaled, flipped) coordinates.
      const p = new DOMPoint(pointer.x, pointer.y).matrixTransform(m.inverse());
      const d = Math.hypot(p.x, p.y) || 1;
      const k = Math.min(1, d / tr.reach) / d;
      tr.pupil.setAttribute("transform", `translate(${f(p.x * k * tr.mx)} ${f(p.y * k * tr.my)})`);
    }
  }

  function blinkSomeone() {
    if (document.hidden || !bg.trackers.length) return;
    const tr = bg.trackers[Math.floor(Math.random() * bg.trackers.length)];
    tr.el.classList.add("blink");
    setTimeout(() => tr.el.classList.remove("blink"), 170);
  }

  // --- the cursor ---------------------------------------------------------

  const ARROW_PATH = "M6,4 L6,38 L15,30 L21,44 L29,40.5 L23,27.5 L35,27.5 Z";
  const ARROW =
    `<path d="${ARROW_PATH}" transform="translate(2.5 2.5)" fill="${C.purple}" stroke="${C.purple}" stroke-width="3.5" stroke-linejoin="round"/>` +
    `<path d="${ARROW_PATH}" fill="${C.yellow}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>` +
    `<path d="M9.5,12 V25" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`;

  // A white cartoon glove, index finger up.
  const GLOVE =
    '<rect x="12" y="2" width="8.5" height="26" rx="4.25"/>' +
    '<rect x="19" y="15" width="7" height="13" rx="3.5"/>' +
    '<rect x="25" y="16.5" width="7" height="13" rx="3.5"/>' +
    '<rect x="31" y="18.5" width="6" height="12" rx="3"/>' +
    '<rect x="11" y="21" width="26" height="19" rx="8"/>' +
    '<rect x="3.5" y="24" width="13" height="7.5" rx="3.75" transform="rotate(-20 10 27.75)"/>' +
    '<rect x="13" y="37" width="22" height="9" rx="2.5"/>';
  const HAND =
    `<g transform="translate(2.5 2.5)" fill="${C.purple}" stroke="${C.purple}" stroke-width="5" stroke-linejoin="round">${GLOVE}</g>` +
    `<g fill="${C.ink}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round">${GLOVE}</g>` +
    `<g fill="#fff">${GLOVE}</g>` +
    `<rect x="13" y="37" width="22" height="9" rx="2.5" fill="${C.yellow}"/>` +
    `<path d="M13,37 H35 M26,19.5 V24 M32,21.5 V25.5 M20.5,23 V27.5" stroke="${C.ink}" stroke-width="1.8" stroke-linecap="round"/>`;

  // Where on the 48x48 drawing the click lands.
  const HOTSPOT = { arrow: [6, 4], hand: [16, 1] };

  const cursor = { el: null, wobble: null, noise: null, mode: "arrow" };

  function buildCursor() {
    const el = document.createElement("div");
    el.id = "toon-cursor";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" focusable="false">` +
      `<defs><filter id="toon-boil" x="-15%" y="-15%" width="130%" height="130%">` +
      `<feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="2" seed="1" result="noise"/>` +
      `<feDisplacementMap in="SourceGraphic" in2="noise" scale="3" xChannelSelector="R" yChannelSelector="G"/>` +
      `</filter></defs>` +
      `<g class="cur-wobble"${reduceMotion ? "" : ' filter="url(#toon-boil)"'}>` +
      `<g class="cur-arrow">${ARROW}</g><g class="cur-hand">${HAND}</g>` +
      `</g></svg>`;
    document.body.appendChild(el);
    cursor.el = el;
    cursor.wobble = el.querySelector(".cur-wobble");
    cursor.noise = el.querySelector("feTurbulence");
    document.documentElement.classList.add("toon-cursor");
  }

  function placeCursor() {
    if (!cursor.el) return;
    const [hx, hy] = HOTSPOT[cursor.mode];
    cursor.el.style.transform = `translate3d(${pointer.x - hx}px, ${pointer.y - hy}px, 0)`;
  }

  // Line boil: a fresh noise seed and a small tilt every frame of the twos.
  function boilCursor() {
    if (!cursor.el) return;
    cursor.noise.setAttribute("seed", String(1 + Math.floor(Math.random() * 97)));
    const [hx, hy] = HOTSPOT[cursor.mode];
    cursor.wobble.setAttribute("transform", `rotate(${f((Math.random() - 0.5) * 7)} ${hx} ${hy})`);
  }

  function setCursorMode(target) {
    const mode = target instanceof Element && target.closest(CLICKABLE) ? "hand" : "arrow";
    if (mode === cursor.mode) return;
    cursor.mode = mode;
    cursor.el.classList.toggle("is-hand", mode === "hand");
  }

  // --- portals on touch screens -------------------------------------------

  // With no hover, the first tap opens a portal and the next one uses what is
  // inside; tapping anywhere else shuts it again.
  function wirePortalTaps() {
    const all = document.querySelectorAll(".portal");
    document.addEventListener("click", (e) => {
      const portal = e.target instanceof Element ? e.target.closest(".portal") : null;
      if (portal && portal.classList.contains("is-open")) return;
      for (const p of all) p.classList.remove("is-open");
      if (portal) {
        e.preventDefault();
        portal.classList.add("is-open");
      }
    });
  }

  // --- wiring -------------------------------------------------------------

  const t0 = performance.now();
  const clock = () => (performance.now() - t0) / 1000;

  let pointerMoved = false;
  addEventListener(
    "pointermove",
    (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointerMoved = true;
      if (cursor.el) {
        const isMouse = e.pointerType === "mouse";
        cursor.el.classList.toggle("is-live", isMouse);
        if (isMouse) setCursorMode(e.target);
      }
    },
    { passive: true },
  );

  addEventListener("pointerdown", () => cursor.el && cursor.el.classList.add("is-down"));
  addEventListener("pointerup", () => cursor.el && cursor.el.classList.remove("is-down"));
  document.addEventListener("mouseout", (e) => {
    if (!e.relatedTarget && cursor.el) cursor.el.classList.remove("is-live");
  });

  let resizeTimer = 0;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(buildBackground, 200);
  });

  // Each portal fidgets on its own schedule instead of all at once.
  for (const portal of document.querySelectorAll(".portal")) {
    portal.style.setProperty("--d", `${(-Math.random() * 9).toFixed(2)}s`);
  }

  buildBackground();
  if (finePointer) buildCursor();
  if (!canHover) wirePortalTaps();

  // Smooth drift and parallax every display frame.
  const sway = { x: 0, y: 0 };
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!reduceMotion) {
      const t = clock();
      for (const d of bg.drifters) drift(d, dt, t);
      // Lean towards the pointer, plus a slow idle sway so depth shows without one.
      const tx = (pointer.x / innerWidth - 0.5) * 2 + Math.sin(t / 4) * 0.25;
      const ty = (pointer.y / innerHeight - 0.5) * 2 + Math.cos(t / 5) * 0.2;
      sway.x += (tx - sway.x) * 0.06;
      sway.y += (ty - sway.y) * 0.06;
      for (const L of bg.layers) {
        const k = -PARALLAX * L.depth;
        L.el.style.transform = `translate3d(${f(sway.x * k)}px, ${f(sway.y * k)}px, 0)`;
      }
    }
    if (pointerMoved) {
      pointerMoved = false;
      placeCursor();
      lookAtPointer();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  if (!reduceMotion) {
    setInterval(() => {
      if (document.hidden) return;
      drawSnakes(clock());
      lookAtPointer();
      boilCursor();
    }, TICK_MS);
    setInterval(blinkSomeone, 260);
  }
})();
