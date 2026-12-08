/*
 * Psychedelic toon layer: a wallpaper in three depth layers (far, mid, near)
 * that shift with the pointer for parallax. Stars and dots drift across it;
 * eyes, no two alike, stay put and watch the pointer; now and then something
 * crosses the screen (a pop-tart cat, a UFO, a snake...). Also the jittery
 * cartoon cursor, tap-to-open for portals on touch screens, and no selecting
 * or dragging anything.
 *
 * Everything here is decoration. Without this script the page still works; the
 * native cursor is only hidden once the custom one exists.
 *
 * How it stays fast:
 *  - everything that drifts is drawn on canvases, one per layer, every frame;
 *  - the fixed motifs are one SVG that changes only "on twos", 12 times a
 *    second, the way a 90s TV cartoon was shot (the jitter is the look). The
 *    CSS animations inside it step on the same 1/12 s grid (style.css);
 *  - parallax moves whole layers with composited transforms, and nothing reads
 *    layout back: eye directions are worked out from the known placements.
 */
(() => {
  "use strict";

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canHover = matchMedia("(hover: hover)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const FPS = 12;
  const CLICKABLE = "a[href], button, [role='button'], summary, label, select, .portal";

  const PAD = 48; // how far each layer overhangs the screen: `#psych-bg .layer` inset
  const PARALLAX = 34; // px the nearest layer shifts at the screen's edge
  const DEPTH = { far: 0.25, mid: 0.55, near: 1 };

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
  const DOT_COLORS = [C.purple, C.blue, C.red, C.green, C.yellow, C.orange, C.pink];
  const STAR_COLORS = [C.purple, C.blue, C.red, C.green, C.yellow];

  const pointer = { x: innerWidth / 2, y: innerHeight / 2 };
  let tickN = 0; // frames of the twos since load
  const toonTime = () => tickN / FPS;

  // Seeded so the same window size always draws the same wallpaper.
  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // A repeatable "random" number in [-0.5, 0.5) for a frame and a thing.
  function hash(n) {
    const s = Math.sin(n * 12.9898) * 43758.5453;
    return s - Math.floor(s) - 0.5;
  }

  const f = (n) => Math.round(n * 10) / 10;
  const pick = (r, list) => list[Math.floor(r() * list.length)];
  // A negative animation delay on the 1/12 s grid, so CSS steps land on the twos.
  const gridDelay = (r, periodS) => `animation-delay:${(-Math.floor(r() * periodS * FPS) / FPS).toFixed(3)}s`;

  function sparklePath(s) {
    const k = f(s * 0.16);
    return `M0,${-s} Q${k},${-k} ${s},0 Q${k},${k} 0,${s} Q${-k},${k} ${-s},0 Q${-k},${-k} 0,${-s}Z`;
  }

  // An Archimedean spiral of `turns` turns around (cx, cy), out to radius `rMax`.
  function spiralPath(cx, cy, rMax, turns = 1.75) {
    const n = 26;
    let d = "";
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * turns * Math.PI * 2;
      const rad = 0.6 + (rMax - 0.6) * (i / n);
      d += `${i ? " L" : "M"}${f(cx + rad * Math.cos(th))},${f(cy + rad * Math.sin(th))}`;
    }
    return d;
  }

  // =========================================================================
  // The fixed motifs: eyes, one SVG in the mid layer, changed only on the
  // twos. Each is drawn around (0,0) in a ~150 unit box. A `.tracker` sits at
  // its eye's centre and looks at the pointer by moving its `.pupil`.
  //
  // No two eyes alike: each rolls its own shape, white, iris, pupil, veins,
  // lashes, lids, mood (wide awake, sleepy, twitchy) and how hard it jitters.
  // =========================================================================

  let clipId = 0;

  const IRIS_COLORS = [C.yellow, C.blue, C.green, C.purple, C.pink, C.orange, C.red];
  const LID_COLORS = [C.red, C.purple, C.blue, C.green, C.orange, C.pink, "#c8a27a"];
  const SCLERA = [
    [C.white, 6],
    ["#fff6b0", 1], // jaundiced
    ["#ffd6e4", 1], // pink and sore
    ["#d8f5ff", 1], // icy
  ];

  function weighted(r, table) {
    const total = table.reduce((sum, [, w]) => sum + w, 0);
    let roll = r() * total;
    for (const [name, w] of table) {
      roll -= w;
      if (roll < 0) return name;
    }
    return table[0][0];
  }

  // A point and its outward normal on the quadratic edge from (-w,0) through
  // control (0,cy) to (w,0), at t in [0, 1].
  function edgeAt(w, cy, t) {
    const x = -w * (1 - t) * (1 - t) + w * t * t;
    const y = 2 * (1 - t) * t * cy;
    const dx = 2 * w * (1 - t) + 2 * w * t;
    const dy = 2 * cy * (1 - 2 * t);
    const n = (Math.hypot(dx, dy) || 1) / (Math.sign(cy) || -1); // top edge (cy < 0) points up, bottom down
    return { x, y, nx: -dy / n, ny: dx / n };
  }

  // Lashes fanning out of one edge. `curl` bends them, `len` is their length.
  function lashes(w, cy, count, len, curl, weight) {
    let d = "";
    for (let i = 0; i < count; i++) {
      const t = 0.14 + (0.72 * i) / Math.max(1, count - 1);
      const p = edgeAt(w, cy, t);
      // Lean outwards from the middle, the way lashes splay.
      const lean = (t - 0.5) * 0.9;
      const ex = p.x + (p.nx + lean) * len;
      const ey = p.y + p.ny * len;
      const cx = p.x + p.nx * len * 0.6 - p.ny * curl * (t < 0.5 ? -1 : 1);
      const cyc = p.y + p.ny * len * 0.6;
      d += `M${f(p.x)},${f(p.y)} Q${f(cx)},${f(cyc)} ${f(ex)},${f(ey)} `;
    }
    return `<path d="${d}" fill="none" stroke="${C.ink}" stroke-width="${weight}" stroke-linecap="round"/>`;
  }

  // Bloodshot: wiggly red lines creeping in from the corners.
  function veins(r, w, count) {
    let d = "";
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      let x = side * (w - 4);
      let y = (r() - 0.5) * 16;
      d += `M${f(x)},${f(y)}`;
      const steps = 3 + Math.floor(r() * 3);
      for (let j = 0; j < steps; j++) {
        x -= side * (6 + r() * 8);
        y += (r() - 0.5) * 14;
        d += ` L${f(x)},${f(y)}`;
      }
    }
    return `<path d="${d}" fill="none" stroke="${C.red}" stroke-width="${f(1.6 + r())}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }

  // What sits in the middle of the iris.
  const PUPILS = {
    round: (r) => `<circle r="${f(10 + r() * 6)}" fill="${C.ink}"/><circle cx="-5" cy="-6" r="3.5" fill="#fff"/>`,
    pinprick: () => `<circle r="4" fill="${C.ink}"/><circle cx="-6" cy="-7" r="2.5" fill="#fff"/>`,
    dilated: () => `<circle class="core throb" r="20" fill="${C.ink}"/><circle cx="-8" cy="-9" r="4" fill="#fff"/>`,
    slit: () => `<ellipse rx="${f(3.5)}" ry="22" fill="${C.ink}"/>`,
    star: (r, iris) => `<path d="${sparklePath(15)}" fill="${C.ink}"/><circle r="3" fill="${iris === C.yellow ? C.purple : C.yellow}"/>`,
    spiral: (r) =>
      `<g class="${r() < 0.5 ? "spiral" : "spiral spiral-back"}"><path d="${spiralPath(0, 0, 22, 2.5)}" fill="none" stroke="${C.ink}" stroke-width="3.6" stroke-linecap="round"/></g>`,
    target: () => `<circle r="19" fill="${C.ink}"/><circle r="13" fill="${C.white}"/><circle r="7" fill="${C.ink}"/>`,
    heart: () => `<path d="M0,10 C-16,-2 -12,-16 0,-8 C12,-16 16,-2 0,10Z" fill="${C.ink}"/>`,
    cross: () => `<path d="M-12,-3 H-3 V-12 H3 V-3 H12 V3 H3 V12 H-3 V3 H-12Z" fill="${C.ink}"/>`,
  };
  const PUPIL_KINDS = [
    ["round", 5],
    ["pinprick", 2],
    ["dilated", 2],
    ["slit", 3],
    ["star", 2],
    ["spiral", 3],
    ["target", 2],
    ["heart", 1],
    ["cross", 1],
  ];

  // An iris: a solid disc, or one with a ring, rays or a swirl through it.
  function iris(r, color, rad) {
    const other = pick(r, IRIS_COLORS.filter((c) => c !== color));
    const style = weighted(r, [
      ["plain", 3],
      ["ring", 2],
      ["rays", 2],
      ["swirl", 2],
    ]);
    let inner = "";
    if (style === "ring") inner = `<circle r="${f(rad * 0.72)}" fill="none" stroke="${other}" stroke-width="5"/>`;
    if (style === "rays") {
      let d = "";
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        d += `M${f(Math.cos(a) * rad * 0.45)},${f(Math.sin(a) * rad * 0.45)} L${f(Math.cos(a) * rad * 0.9)},${f(Math.sin(a) * rad * 0.9)} `;
      }
      inner = `<path d="${d}" stroke="${other}" stroke-width="2.6" stroke-linecap="round"/>`;
    }
    if (style === "swirl") {
      inner = `<g class="${r() < 0.5 ? "spiral" : "spiral spiral-back"}"><path d="${spiralPath(0, 0, rad * 0.95, 1.6)}" fill="none" stroke="${other}" stroke-width="4" stroke-linecap="round"/></g>`;
    }
    return `<circle r="${f(rad)}" fill="${color}" stroke="${C.ink}" stroke-width="5"/>` + inner;
  }

  const motifs = {
    eye(r) {
      const id = `psych-eye-${clipId++}`;
      const round = r() < 0.18;
      const w = round ? 56 : 72;
      const h = round ? 112 : 38 + r() * 34; // control height: the lens is half as tall
      const lens = round ? "M-56,0 A56,56 0 1 1 56,0 A56,56 0 1 1 -56,0Z" : `M-${w},0 Q0,${f(-h)} ${w},0 Q0,${f(h)} -${w},0Z`;
      const half = round ? 56 : h / 2;

      const mood = weighted(r, [
        ["normal", 5],
        ["sleepy", 3],
        ["wide", 2],
        ["twitchy", 2],
      ]);
      const lidColor = pick(r, LID_COLORS);
      const rest = { normal: 0.15 + r() * 0.2, sleepy: 0.5 + r() * 0.15, wide: 0, twitchy: 0.05 + r() * 0.15 }[mood];
      const lowRest = mood === "sleepy" ? 0.12 + r() * 0.1 : r() < 0.4 ? 0.1 + r() * 0.12 : 0;

      const irisColor = pick(r, IRIS_COLORS);
      const irisR = Math.min(half * 0.95, 22 + r() * 12);
      const pupilKind = weighted(r, PUPIL_KINDS);
      const pupil = PUPILS[pupilKind](r, irisColor);
      const pupilScale = (irisR / 30).toFixed(2);

      // Where the lids cover, as rects scaled from their own edge by CSS.
      const top = `y="${f(-half - 4)}" width="${w * 2 + 16}" height="${f(half * 2 + 8)}" x="${-w - 8}"`;
      const lids =
        `<rect class="lid" style="--rest:${rest.toFixed(2)}" ${top} fill="${lidColor}"/>` +
        (lowRest ? `<rect class="lid lid-low" style="--rest:${lowRest.toFixed(2)}" ${top} fill="${lidColor}"/>` : "") +
        `<rect class="lid-shut" ${top} fill="${lidColor}"/>`;

      const lashKind = round ? "none" : weighted(r, [
        ["none", 3],
        ["top", 3],
        ["both", 2],
        ["long", 2],
      ]);
      let lashSvg = "";
      if (lashKind !== "none") {
        const long = lashKind === "long";
        lashSvg += lashes(w, -h, long ? 5 : 6 + Math.floor(r() * 3), long ? 30 : 13, long ? 10 : 3, long ? 4.5 : 3.5);
        if (lashKind === "both") lashSvg += lashes(w, h, 5, 8, 2, 3);
      }
      const sclera = weighted(r, SCLERA);
      const bloodshot = mood === "sleepy" || r() < 0.3 ? veins(r, w, 3 + Math.floor(r() * 5)) : "";
      const classes = ["tracker", mood, mood === "sleepy" && r() < 0.7 ? "dozing" : ""].join(" ");
      const dart = mood === "twitchy" ? 6 : 0;

      return (
        `<g class="${classes}" data-mx="${f(w * 0.4)}" data-my="${f(half * 0.4)}" data-reach="220" data-dart="${dart}" data-droop="${mood === "sleepy" ? 1 : 0}">` +
        `<clipPath id="${id}"><path d="${lens}"/></clipPath>` +
        `<path d="${lens}" fill="${sclera}"/>` +
        `<g clip-path="url(#${id})">` +
        bloodshot +
        `<g class="pupil">${iris(r, irisColor, irisR)}<g transform="scale(${pupilScale})">${pupil}</g></g>` +
        lids +
        `</g>` +
        lashSvg +
        `<path d="${lens}" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linejoin="round"/>` +
        `</g>`
      );
    },
  };

  // How far an eye may tilt.
  const TILT = 24;

  // =========================================================================
  // The drifters: dots and stars, drawn on a canvas per layer.
  // =========================================================================

  const SPARKLE = typeof Path2D === "function" ? new Path2D(sparklePath(38)) : null;
  // Twinkle: three poses, each held for six frames of the twos.
  const TWINKLE = [
    [1, 0],
    [0.78, 0.21],
    [1.12, -0.1],
  ];

  // Point the canvas at a thing: device pixels, then position, turn and scale.
  function aim(ctx, dpr, x, y, angle, sx, sy) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    ctx.setTransform(dpr * c * sx, dpr * s * sx, -dpr * s * sy, dpr * c * sy, dpr * x, dpr * y);
  }

  function drawStar(ctx, dpr, st, tick) {
    const [k, spin] = TWINKLE[Math.floor(((tick + st.off) % 18) / 6)];
    const jx = hash(tick * 7 + st.seed) * 2;
    const jy = hash(tick * 13 + st.seed) * 2;
    aim(ctx, dpr, st.x + jx, st.y + jy, st.rot + spin, st.s * k, st.s * k);
    ctx.fillStyle = st.color;
    ctx.fill(SPARKLE);
    ctx.stroke(SPARKLE);
  }

  const SNAKE_LEN = 150;
  const SNAKE_POINTS = 18;
  const SNAKE_PALETTES = [
    [C.red, C.yellow],
    [C.purple, C.orange],
    [C.green, C.yellow],
    [C.blue, C.pink],
  ];

  // A striped snake slithering along, facing +x; its eye watches the pointer.
  function drawSnake(ctx, sn, t, tick, look) {
    const pts = [];
    for (let i = 0; i <= SNAKE_POINTS; i++) {
      const u = i / SNAKE_POINTS;
      const amp = 22 * (1 - 0.45 * u); // the tail thrashes, the head steadies
      // The wave runs from head to tail, the way a snake pushes itself along.
      pts.push([-SNAKE_LEN / 2 + SNAKE_LEN * u, amp * Math.sin(u * Math.PI * 2.4 + t * sn.speed * Math.PI * 2 + sn.phase)]);
    }

    const body = new Path2D();
    body.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) body.lineTo(pts[i][0], pts[i][1]);
    ctx.lineCap = "round";
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 32;
    ctx.stroke(body);
    ctx.strokeStyle = sn.body;
    ctx.lineWidth = 22;
    ctx.stroke(body);
    ctx.setLineDash([9, 15]);
    ctx.lineCap = "butt";
    ctx.strokeStyle = sn.stripe;
    ctx.stroke(body);
    ctx.setLineDash([]);
    ctx.lineCap = "round";

    const [hx, hy] = pts[SNAKE_POINTS];
    const [px, py] = pts[SNAKE_POINTS - 1];
    ctx.translate(hx, hy);
    ctx.rotate(Math.atan2(hy - py, hx - px));

    // Tongue flicks out now and then.
    const flick = (tick + sn.off) % 26;
    if (flick >= 20 && flick < 24 && flick !== 22) {
      ctx.strokeStyle = sn.body === C.red ? C.pink : C.red;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(18, 2);
      ctx.lineTo(34, 2);
      ctx.lineTo(40, -4);
      ctx.moveTo(34, 2);
      ctx.lineTo(40, 8);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = sn.body;
    ctx.fill();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 5;
    ctx.stroke();

    // The eye looks at the pointer: find it in the head's own coordinates.
    ctx.translate(7, -6);
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.stroke();
    const [lx, ly] = look(3.5, 200);
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    if ((tick + sn.off) % 40 < 2) ctx.ellipse(lx, ly, 4.5, 1.2, 0, 0, Math.PI * 2);
    else ctx.arc(lx, ly, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // =========================================================================
  // Flyers: now and then something crosses the screen on the near layer.
  // Each is drawn facing +x around (0,0), about 120 units across.
  // =========================================================================

  const RAINBOW = [C.red, C.orange, C.yellow, C.green, C.blue, C.purple];
  const CAT_GREY = "#a3a3ad";
  const POPTART_SPRINKLES = [
    [-28, -10, 0.4, C.red],
    [-18, -2, -0.8, C.purple],
    [-26, 8, 1.2, C.red],
    [-10, -11, 1.4, C.blue],
    [-12, 8, 0.2, C.red],
    [-2, -4, -0.3, C.purple],
    [2, 9, 0.9, C.blue],
    [-20, -12, 2.1, C.red],
  ];

  function ell(cx, cy, rx, ry) {
    const p = new Path2D();
    p.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    return p;
  }

  // Fill a shape, then outline it in ink.
  function blob(ctx, shape, fill, weight = 4) {
    ctx.fillStyle = fill;
    ctx.fill(shape);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = weight;
    ctx.stroke(shape);
  }

  function line(ctx, d, color, weight) {
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke(new Path2D(d));
  }

  // Where the pointer is from the current drawing origin, as an offset of at
  // most `max` units: for eyes that look at it.
  function pointerOffset(ctx, dpr, origin, max, reach) {
    const p = ctx
      .getTransform()
      .inverse()
      .transformPoint(new DOMPoint((pointer.x - origin.x) * dpr, (pointer.y - origin.y) * dpr));
    const d = Math.hypot(p.x, p.y) || 1;
    const k = (Math.min(1, d / reach) * max) / d;
    return [p.x * k, p.y * k];
  }

  // A six-band rainbow behind the cat, stepping up and down on the twos.
  function drawRainbow(ctx, dpr, fl, y, tick) {
    if (fl.lastTick !== tick) {
      fl.lastTick = tick;
      fl.trail.unshift({ x: fl.x, y });
      if (fl.trail.length > 30) fl.trail.pop();
    }
    const pts = [{ x: fl.x - fl.dir * 34 * fl.s, y }, ...fl.trail];
    const band = 7 * fl.s;
    const stroke = (dy) => {
      ctx.beginPath();
      pts.forEach((p, j) => {
        const step = (j + tick) % 2 ? 3 * fl.s : -3 * fl.s;
        if (j) ctx.lineTo(p.x, p.y + dy + step);
        else ctx.moveTo(p.x, p.y + dy + step);
      });
      ctx.stroke();
    };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = "butt";
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = band * 6 + 6;
    stroke(0);
    RAINBOW.forEach((color, i) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = band;
      stroke((i - 2.5) * band);
    });
    ctx.lineCap = "round";
  }

  const FLYERS = {
    // A grey cat whose body is a toaster pastry (crust, pink frosting,
    // sprinkles), flying on a rainbow, stubby legs paddling, tail wagging.
    cat(ctx, fl, tick, look) {
      const paddle = tick % 2 ? 3 : -3;
      const wag = tick % 4 < 2 ? 0 : 6;
      line(ctx, `M-38,4 Q-50,${-2 + wag} -58,${-8 + wag}`, C.ink, 11);
      line(ctx, `M-38,4 Q-50,${-2 + wag} -58,${-8 + wag}`, CAT_GREY, 6);
      [-32, -20, 4, 16].forEach((x, i) => blob(ctx, ell(x + (i % 2 ? paddle : -paddle), 20, 5, 6), CAT_GREY, 3));

      const crust = new Path2D();
      crust.roundRect(-40, -22, 54, 42, 7);
      blob(ctx, crust, "#f5c27a", 4);
      const frosting = new Path2D();
      frosting.roundRect(-35, -17, 44, 32, 9);
      blob(ctx, frosting, "#ff9ce0", 2);
      // Sprinkles: little dashes, same every frame so they read as sugar, not noise.
      for (const [x, y, a, c] of POPTART_SPRINKLES) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        line(ctx, "M-2.5,0 H2.5", c, 2.6);
        ctx.restore();
      }

      blob(ctx, new Path2D("M10,-14 L13,-32 L24,-20Z"), CAT_GREY, 3);
      blob(ctx, new Path2D("M30,-20 L41,-32 L42,-12Z"), CAT_GREY, 3);
      ctx.fillStyle = C.pink;
      ctx.fill(new Path2D("M14,-17 L15,-27 L20,-19Z"));
      ctx.fill(new Path2D("M33,-19 L39,-27 L39,-15Z"));
      blob(ctx, ell(26, 0, 19, 16), CAT_GREY);
      const [lx, ly] = look(1.4, 300);
      for (const ex of [19, 33]) {
        ctx.fillStyle = C.ink;
        ctx.fill(ell(ex + lx, -3 + ly, 3.4, 3.8));
        ctx.fillStyle = "#fff";
        ctx.fill(ell(ex + lx - 1, -4.5 + ly, 1.3, 1.3));
      }
      ctx.fillStyle = "rgba(255, 126, 182, 0.85)";
      ctx.fill(ell(14, 5, 3.6, 2.4));
      ctx.fill(ell(38, 5, 3.6, 2.4));
      ctx.fillStyle = C.ink;
      ctx.fill(ell(26, 2, 1.6, 1.2));
      line(ctx, "M21,6 Q23.5,9 26,6 Q28.5,9 31,6", C.ink, 2);
    },

    snake(ctx, fl, tick, look, t) {
      drawSnake(ctx, fl, t, tick, look);
    },

    // A flying saucer with a one-eyed pilot, running lights, now and then a beam.
    ufo(ctx, fl, tick, look) {
      if ((tick + fl.off) % 60 < 22) {
        ctx.fillStyle = "rgba(255, 194, 26, 0.35)";
        ctx.fill(new Path2D("M-18,8 L18,8 L48,120 L-48,120Z"));
      }
      blob(ctx, new Path2D("M-24,-6 C-24,-40 24,-40 24,-6Z"), "rgba(150, 215, 255, 0.85)");
      blob(ctx, ell(0, -14, 10, 11), C.green, 2.5);
      const [lx, ly] = look(2, 300);
      blob(ctx, ell(0, -16, 5, 5.5), C.white, 1.5);
      ctx.fillStyle = C.ink;
      ctx.fill(ell(lx, -16 + ly, 2.4, 2.8));
      blob(ctx, ell(0, 0, 56, 15), "#cfd6e6");
      line(ctx, "M-50,3 Q0,15 50,3", "#7d8aa8", 3);
      [-36, -18, 0, 18, 36].forEach((x, i) => blob(ctx, ell(x, 6, 4, 4), RAINBOW[(i + tick) % RAINBOW.length], 1.5));
    },

    // A billowy cloud, smiling, breathing in and out.
    cloud(ctx, fl, tick) {
      const breath = tick % 12 < 6 ? 1 : 1.04;
      ctx.scale(breath, 2 - breath);
      const puffs = new Path2D();
      for (const [x, y, r] of [
        [-52, 16, 14],
        [-40, 4, 22],
        [-16, -12, 26],
        [12, -18, 28],
        [38, -6, 24],
        [52, 12, 16],
      ]) {
        puffs.moveTo(x + r, y);
        puffs.arc(x, y, r, 0, Math.PI * 2);
      }
      puffs.moveTo(58, 16);
      puffs.ellipse(0, 16, 58, 14, 0, 0, Math.PI * 2);
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 10;
      ctx.stroke(puffs);
      ctx.fillStyle = C.white;
      ctx.fill(puffs, "nonzero");
      line(ctx, "M-14,0 Q-9,-7 -4,0 M10,0 Q15,-7 20,0", C.ink, 3);
      line(ctx, "M-8,8 Q3,20 14,8", C.ink, 3);
      ctx.fillStyle = "rgba(255, 126, 182, 0.7)";
      ctx.fill(ell(-19, 8, 5.5, 3.2));
      ctx.fill(ell(25, 8, 5.5, 3.2));
    },

    // An eyeball on flapping bat wings, watching the pointer.
    eyeball(ctx, fl, tick, look) {
      const wing = new Path2D("M-12,-2 L-44,-30 L-38,-16 L-52,-12 L-40,-2 L-50,6 L-14,6Z");
      const down = tick % 4 < 2;
      for (const side of [1, -1]) {
        ctx.save();
        ctx.scale(side, down ? -0.7 : 1);
        blob(ctx, wing, C.purple, 3);
        ctx.restore();
      }
      blob(ctx, ell(0, 0, 19, 19), C.white);
      line(ctx, "M-17,4 Q-12,2 -9,6 M15,-8 Q11,-6 9,-10", C.red, 1.5);
      const [lx, ly] = look(7, 260);
      blob(ctx, ell(lx, ly, 9, 9), C.blue, 2);
      ctx.fillStyle = C.ink;
      ctx.fill(ell(lx, ly, 4.5, 4.5));
    },
  };

  const FLYER_SPEED = { cat: 230, snake: 110, ufo: 170, cloud: 70, eyeball: 140 };
  const FLYER_SIZE = { cat: 1.1, snake: 0.95, ufo: 1, cloud: 1.3, eyeball: 0.9 };

  function spawnFlyer() {
    const kinds = Object.keys(FLYERS);
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const dir = Math.random() < 0.5 ? 1 : -1;
    const s = bg.unit * FLYER_SIZE[kind];
    const [body, stripe] = SNAKE_PALETTES[Math.floor(Math.random() * SNAKE_PALETTES.length)];
    bg.flyers.push({
      body,
      stripe,
      speed: 0.6 + Math.random() * 0.4,
      kind,
      dir,
      s,
      x: dir > 0 ? -160 : bg.w + 160,
      y: bg.h * (0.15 + Math.random() * 0.6),
      vx: dir * FLYER_SPEED[kind] * bg.unit,
      phase: Math.random() * 6,
      off: Math.floor(Math.random() * 60),
      trail: [],
      lastTick: -1,
    });
  }

  function drawFlyer(ctx, dpr, fl, t, tick, origin) {
    const y = fl.y + Math.sin(t * 2 + fl.phase) * 14 * fl.s;
    if (fl.kind === "cat") drawRainbow(ctx, dpr, fl, y, tick);
    aim(ctx, dpr, fl.x, y, Math.sin(t * 3 + fl.phase) * 0.06, fl.dir * fl.s, fl.s);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    FLYERS[fl.kind](ctx, fl, tick, (max, reach) => pointerOffset(ctx, dpr, origin, max, reach), t);
  }

  // =========================================================================
  // Building and running the wallpaper.
  // =========================================================================

  const bg = {
    root: null,
    w: 0,
    h: 0,
    dpr: 1,
    layers: {}, // name -> { el, canvas, ctx, shift: {x, y} }
    dots: { far: [], mid: [], near: [] },
    stars: { far: [], mid: [], near: [] },
    flyers: [],
    unit: 1,
    trackers: [],
  };

  // How hard an eye shakes: most a little, some a lot, a sleepy few lazily.
  function jit(r, inner) {
    const how = inner.includes("sleepy") ? "jit jit-lazy" : r() < 0.25 ? "jit jit-hard" : "jit";
    return `<g class="${how}" style="${gridDelay(r, 8 / FPS)}">${inner}</g>`;
  }

  function place(x, y, rot, s) {
    return `translate(${f(x)} ${f(y)}) rotate(${f(rot)}) scale(${s.toFixed(3)})`;
  }

  function scatterDrifters(r, name, w, h, { dots, stars, speed, starScale, dotSize }) {
    for (let i = 0; i < dots; i++) {
      bg.dots[name].push({
        x: r() * w,
        y: r() * h,
        vx: -speed * (0.6 + r() * 0.8),
        vy: (r() - 0.5) * speed * 0.4,
        r: dotSize[0] + r() * (dotSize[1] - dotSize[0]),
        color: pick(r, DOT_COLORS),
        seed: r() * 1000,
      });
    }
    for (let i = 0; i < stars; i++) {
      bg.stars[name].push({
        x: r() * w,
        y: r() * h,
        vx: -speed * (0.6 + r() * 0.8),
        vy: (r() - 0.5) * speed * 0.4,
        rot: r() * Math.PI,
        s: starScale[0] + r() * (starScale[1] - starScale[0]),
        color: pick(r, STAR_COLORS),
        off: Math.floor(r() * 18),
        seed: r() * 1000,
      });
    }
  }

  function buildBackground() {
    const sw = innerWidth;
    const sh = innerHeight;
    const w = sw + PAD * 2;
    const h = sh + PAD * 2;
    const unit = Math.min(sw, sh) < 640 ? 0.72 : 1;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const r = rng(1991);
    clipId = 0;
    Object.assign(bg, { w, h, dpr, unit, flyers: [] });
    bg.dots = { far: [], mid: [], near: [] };
    bg.stars = { far: [], mid: [], near: [] };

    // Drifters, slower the further away.
    const area = w * h;
    scatterDrifters(r, "far", w, h, {
      dots: Math.round(area / 16000),
      stars: Math.round(area / 30000),
      speed: 10,
      starScale: [0.1 * unit, 0.2 * unit],
      dotSize: [1.5, 3.5],
    });
    scatterDrifters(r, "mid", w, h, {
      dots: Math.round(area / 50000),
      stars: Math.round(area / 70000),
      speed: 20,
      starScale: [0.28 * unit, 0.48 * unit],
      dotSize: [3, 6],
    });
    scatterDrifters(r, "near", w, h, {
      dots: Math.round(area / 140000),
      stars: Math.max(3, Math.round(sw / 320)),
      speed: 36,
      starScale: [0.55 * unit, 0.9 * unit],
      dotSize: [6, 10],
    });
    // The eyes on a loose staggered grid, some cells left empty so they
    // watch from a starfield rather than tile the screen.
    const cell = (sw < 640 ? 160 : 220) * unit;
    const rows = Math.ceil(h / (cell * 0.9)) + 1;
    const cols = Math.ceil(w / cell) + 1;
    const placements = [];
    let svg = "";
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = (col + (row % 2) * 0.5) * cell + (r() - 0.5) * cell * 0.4;
        const y = row * cell * 0.9 + (r() - 0.5) * cell * 0.4;
        if (r() < 0.4) continue;
        const s = (cell / 220) * (0.45 + r() * 0.55);
        const rot = (r() - 0.5) * TILT;
        placements.push({ x, y, rot: (rot * Math.PI) / 180, s });
        svg += `<g class="motif" data-i="${placements.length - 1}" transform="${place(x, y, rot, s)}">${jit(r, motifs.eye(r))}</g>`;
      }
    }

    const canvas = (name) => `<canvas class="drift" data-layer="${name}" width="${Math.round(w * dpr)}" height="${Math.round(h * dpr)}"></canvas>`;
    const root = document.createElement("div");
    root.id = "psych-bg";
    root.setAttribute("aria-hidden", "true");
    root.innerHTML =
      `<div class="layer layer-far">${canvas("far")}</div>` +
      `<div class="layer layer-mid"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" focusable="false">${svg}</svg>${canvas("mid")}</div>` +
      `<div class="layer layer-near">${canvas("near")}</div>`;

    if (bg.root) bg.root.replaceWith(root);
    else document.body.prepend(root);
    bg.root = root;

    bg.layers = {};
    for (const name of ["far", "mid", "near"]) {
      const el = root.querySelector(`.layer-${name}`);
      const cv = el.querySelector("canvas");
      const ctx = cv.getContext("2d");
      ctx.lineJoin = "round";
      bg.layers[name] = { el, ctx, shift: { x: 0, y: 0 } };
    }

    bg.trackers = Array.from(root.querySelectorAll(".tracker"), (el) => ({
      el,
      pupil: el.querySelector(".pupil"),
      at: placements[Number(el.closest(".motif").getAttribute("data-i"))],
      mx: Number(el.getAttribute("data-mx")),
      my: Number(el.getAttribute("data-my")),
      reach: Number(el.getAttribute("data-reach")),
      dart: Number(el.getAttribute("data-dart")),
      droop: Number(el.getAttribute("data-droop")),
      seed: Math.random() * 1000,
      blinkUntil: 0,
    }));

    lookAtPointer();
    drawDrifters(0);
  }

  function wrap(d, margin) {
    if (d.x < -margin) d.x = bg.w + margin;
    else if (d.x > bg.w + margin) d.x = -margin;
    if (d.y < -margin) d.y = bg.h + margin;
    else if (d.y > bg.h + margin) d.y = -margin;
  }

  function drawDrifters(dt) {
    const { dpr } = bg;
    const tick = tickN;
    const t = toonTime();
    for (const name of ["far", "mid", "near"]) {
      const layer = bg.layers[name];
      const ctx = layer.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const d of bg.dots[name]) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        wrap(d, 12);
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x + hash(tick * 5 + d.seed), d.y + hash(tick * 11 + d.seed), d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 5;
      ctx.lineJoin = "round";
      for (const st of bg.stars[name]) {
        st.x += st.vx * dt;
        st.y += st.vy * dt;
        wrap(st, 50 * st.s);
        drawStar(ctx, dpr, st, tick);
      }

      if (name === "near") {
        // Where the layer's canvas origin is on screen, for the flyers' eyes.
        const origin = { x: layer.shift.x - PAD, y: layer.shift.y - PAD };
        for (const fl of bg.flyers) {
          fl.x += fl.vx * dt;
          drawFlyer(ctx, dpr, fl, t, tick, origin);
        }
        // Gone once it, and the cat's whole rainbow, is off the far side.
        bg.flyers = bg.flyers.filter((fl) => (fl.dir > 0 ? fl.x < bg.w + 800 : fl.x > -800));
      }
    }
  }

  // Each eye's pupil leans towards the pointer, worked out from where its
  // motif was placed rather than by asking the browser for its position.
  // Twitchy eyes dart about it; sleepy ones sag towards the floor.
  function lookAtPointer() {
    const shift = bg.layers.mid ? bg.layers.mid.shift : { x: 0, y: 0 };
    for (const tr of bg.trackers) {
      const { x, y, rot, s } = tr.at;
      const dx = pointer.x + PAD - shift.x - x;
      const dy = pointer.y + PAD - shift.y - y;
      const c = Math.cos(-rot);
      const sn = Math.sin(-rot);
      const lx = (dx * c - dy * sn) / s;
      const ly = (dx * sn + dy * c) / s;
      const d = Math.hypot(lx, ly) || 1;
      const k = Math.min(1, d / tr.reach) / d;
      let px = lx * k * tr.mx;
      let py = ly * k * tr.my;
      if (tr.dart) {
        px += hash(tickN * 7 + tr.seed) * tr.dart * 2;
        py += hash(tickN * 3 + tr.seed) * tr.dart;
      }
      if (tr.droop) py = py * 0.5 + tr.my * 0.45;
      tr.pupil.setAttribute("transform", `translate(${f(px)} ${f(py)})`);
    }
  }

  function blinkSomeone() {
    for (const tr of bg.trackers) {
      if (tr.blinkUntil === tickN) tr.el.classList.remove("blink");
    }
    if (tickN % 3 !== 0) return;
    if (bg.trackers.length) {
      const tr = bg.trackers[Math.floor(Math.random() * bg.trackers.length)];
      tr.el.classList.add("blink");
      tr.blinkUntil = tickN + 2;
    }
  }

  // =========================================================================
  // The cursor: big, white-haloed so it reads on any colour, and boiling.
  // =========================================================================

  const CURSOR_PX = 56; // drawn on a 48-unit grid, shown at this size
  const ARROW_PATH = "M6,4 L6,38 L15,30 L21,44 L29,40.5 L23,27.5 L35,27.5 Z";
  const ARROW =
    `<path d="${ARROW_PATH}" fill="#fff" stroke="#fff" stroke-width="9" stroke-linejoin="round"/>` +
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
    `<g fill="#fff" stroke="#fff" stroke-width="11" stroke-linejoin="round">${GLOVE}</g>` +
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
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${CURSOR_PX}" height="${CURSOR_PX}" focusable="false">` +
      `<defs><filter id="toon-boil" x="-20%" y="-20%" width="140%" height="140%">` +
      `<feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="2" seed="1" result="noise"/>` +
      `<feDisplacementMap in="SourceGraphic" in2="noise" scale="2.5" xChannelSelector="R" yChannelSelector="G"/>` +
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
    const k = CURSOR_PX / 48;
    const [hx, hy] = HOTSPOT[cursor.mode];
    cursor.el.style.transform = `translate3d(${pointer.x - hx * k}px, ${pointer.y - hy * k}px, 0)`;
  }

  // Line boil: a fresh noise seed and a small tilt every frame of the twos.
  function boilCursor() {
    if (!cursor.el) return;
    cursor.noise.setAttribute("seed", String(1 + Math.floor(Math.random() * 97)));
    const [hx, hy] = HOTSPOT[cursor.mode];
    cursor.wobble.setAttribute("transform", `rotate(${f((Math.random() - 0.5) * 6)} ${hx} ${hy})`);
  }

  function setCursorMode(target) {
    const mode = target instanceof Element && target.closest(CLICKABLE) ? "hand" : "arrow";
    if (mode === cursor.mode) return;
    cursor.mode = mode;
    cursor.el.classList.toggle("is-hand", mode === "hand");
    placeCursor();
  }

  // =========================================================================
  // Portals on touch screens.
  // =========================================================================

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

  // =========================================================================
  // Wiring.
  // =========================================================================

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

  // Nothing on the page is for selecting or dragging. A drag would also freeze
  // the cartoon cursor (the browser stops sending pointer moves) while its own
  // "can't drop here" sign follows the mouse. style.css sets user-select and
  // -webkit-user-drag too; these catch what CSS cannot.
  for (const type of ["dragstart", "selectstart"]) {
    document.addEventListener(type, (e) => e.preventDefault());
  }

  let resizeTimer = 0;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(buildBackground, 200);
  });

  // Each portal fidgets on its own schedule instead of all at once.
  for (const portal of document.querySelectorAll(".portal")) {
    portal.style.setProperty("--d", `${(-Math.random() * 9).toFixed(2)}s`);
  }

  if (!SPARKLE) return; // a browser this old gets the plain page

  buildBackground();
  if (finePointer) buildCursor();
  if (!canHover) wirePortalTaps();

  // Every display frame: the cursor, the drift, and the parallax lean.
  const sway = { x: 0, y: 0 };
  let last = performance.now();
  let nextFlyer = last + 2500;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (pointerMoved) placeCursor();
    if (!reduceMotion) {
      if (now > nextFlyer && !document.hidden) {
        if (bg.flyers.length < 2) spawnFlyer();
        nextFlyer = now + 5000 + Math.random() * 9000;
      }
      // Lean towards the pointer, plus a slow idle sway so depth shows without one.
      const t = now / 1000;
      const tx = (pointer.x / innerWidth - 0.5) * 2 + Math.sin(t / 4) * 0.25;
      const ty = (pointer.y / innerHeight - 0.5) * 2 + Math.cos(t / 5) * 0.2;
      sway.x += (tx - sway.x) * 0.06;
      sway.y += (ty - sway.y) * 0.06;
      for (const name of ["far", "mid", "near"]) {
        const layer = bg.layers[name];
        const k = -PARALLAX * DEPTH[name];
        layer.shift.x = f(sway.x * k);
        layer.shift.y = f(sway.y * k);
        layer.el.style.transform = `translate3d(${layer.shift.x}px, ${layer.shift.y}px, 0)`;
      }
      drawDrifters(dt);
    } else if (pointerMoved) {
      lookAtPointer();
      drawDrifters(0);
    }
    pointerMoved = false;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Every frame of the twos: the fixed motifs, the eyes, blinks, the cursor boil.
  if (!reduceMotion) {
    setInterval(() => {
      if (document.hidden) return;
      tickN++;
      lookAtPointer();
      blinkSomeone();
      boilCursor();
    }, 1000 / FPS);
  }
})();
