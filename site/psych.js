/*
 * Psychedelic toon layer: a wallpaper in three depth layers (far, mid, near)
 * that shift with the pointer for parallax. Stars, dots and snakes drift across
 * it; eyes, melting smileys, flowers, swaying mushrooms and skulls sprouting
 * mushrooms and flowers stay put and watch the pointer. Also the jittery
 * cartoon cursor, and tap-to-open for portals on touch screens.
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

  // Shapes drawn once as a fat ink silhouette and again filled on top, so the
  // overlapping parts merge into one inked outline: the cel look.
  function inked(shapes, fill, weight) {
    return (
      `<g fill="${C.ink}" stroke="${C.ink}" stroke-width="${weight}" stroke-linejoin="round">${shapes}</g>` +
      `<g fill="${fill}">${shapes}</g>`
    );
  }

  // A thick ink line with a coloured core: stems.
  function tube(d, color, outer, inner) {
    const cap = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';
    return (
      `<path d="${d}" ${cap} stroke="${C.ink}" stroke-width="${outer}"/>` +
      `<path d="${d}" ${cap} stroke="${color}" stroke-width="${inner}"/>`
    );
  }

  // =========================================================================
  // The fixed motifs: one SVG in the mid layer, changed only on the twos.
  // Each is drawn around (0,0) in a ~150 unit box. A `.tracker` sits at its
  // motif's origin and looks at the pointer by moving its `.pupil`.
  // =========================================================================

  let clipId = 0;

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

    // Shape and drips are rebuilt every frame by meltFrame().
    smiley(r) {
      const drips = [24, -4, -30].map((x) => ({
        x,
        hw: 8 + r() * 2,
        base: 30 + r() * 8,
        max: 70 + r() * 30,
        period: 3.5 + r() * 2.5,
        off: r() * 6,
      }));
      const data = JSON.stringify({ drips, sagPeriod: 7 + r() * 5, sagOff: r() * 12 });
      let drops = "";
      for (let i = 0; i < drips.length; i++) {
        drops += `<path class="m-drop" d="${DROP}" fill="${C.yellow}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round" opacity="0"/>`;
      }
      return (
        `<g class="melt" data-melt='${data}'>` +
        drops +
        `<path class="m-shape" fill="${C.ink}" stroke="${C.ink}" stroke-width="11" stroke-linejoin="round"/>` +
        `<path class="m-shape" fill="${C.yellow}"/>` +
        `<path class="m-shine" d="M-34,-26 Q-26,-42 -8,-46" fill="none" stroke="#fff" stroke-opacity="0.7" stroke-width="6" stroke-linecap="round"/>` +
        `<g class="tracker" data-mx="9" data-my="7" data-reach="260"><g class="pupil"><g class="blinker">` +
        `<ellipse class="m-eye" cx="-19" cy="-14" rx="6.5" ry="12" fill="${C.ink}"/>` +
        `<ellipse class="m-eye" cx="19" cy="-14" rx="6.5" ry="12" fill="${C.ink}"/>` +
        `</g></g></g>` +
        `<path class="m-smile" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/>` +
        `</g>`
      );
    },

    flower(r) {
      let petals = "";
      for (let i = 0; i < 8; i++) {
        petals += `<ellipse cy="-42" rx="17" ry="27" transform="rotate(${i * 45})"/>`;
      }
      // Hypnotised: a spiral in each eye, the two turning opposite ways.
      const eye = (cx, cls) =>
        `<circle cx="${cx}" cy="-5" r="9.5" fill="${C.white}" stroke="${C.ink}" stroke-width="3"/>` +
        `<g class="${cls}"><path d="${spiralPath(cx, -5, 7.5)}" fill="none" stroke="${C.blue}" stroke-width="2.4" stroke-linecap="round"/></g>`;
      return (
        `<g class="spin">${inked(petals, pick(r, [C.green, C.blue, C.purple, C.pink]), 10)}</g>` +
        `<circle r="27" fill="${C.orange}" stroke="${C.ink}" stroke-width="5"/>` +
        eye(-10, "spiral") +
        eye(10, "spiral spiral-back") +
        `<path d="M-11,9 Q0,20 11,9" fill="${C.red}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>`
      );
    },

    // A clump of thin, tall mushrooms whose stems undulate like snakes; the
    // stems and caps are placed every frame by stalkFrame().
    mushroom(r) {
      const n = 2 + Math.floor(r() * 2);
      let stalks = "";
      for (let i = 0; i < n; i++) {
        const data = {
          x: (i - (n - 1) / 2) * 24 + (r() - 0.5) * 8,
          h: 90 + r() * 55,
          amp: 7 + r() * 7,
          phase: r() * 6.28,
          speed: 0.35 + r() * 0.35,
          lean: (r() - 0.5) * 0.5,
        };
        const cap = pick(r, [C.red, C.purple, C.blue, C.orange]);
        const width = (0.7 + r() * 0.45).toFixed(2);
        stalks +=
          `<g class="stalk" data-stalk='${JSON.stringify(data)}'>` +
          `<path class="st-path" fill="none" stroke="${C.ink}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>` +
          `<path class="st-path" fill="none" stroke="${C.white}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>` +
          `<g class="st-cap"><g transform="scale(${width} 1)">` +
          `<path d="M-26,4 Q-28,-20 -8,-34 Q0,-46 8,-34 Q28,-20 26,4 Q0,-6 -26,4Z" fill="${cap}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/>` +
          `<circle cx="-11" cy="-14" r="4.5" fill="${C.white}"/><circle cx="7" cy="-24" r="3.5" fill="${C.white}"/><circle cx="14" cy="-8" r="3" fill="${C.white}"/>` +
          `</g></g>` +
          `</g>`;
      }
      return stalks + `<path d="M-62,66 Q-30,48 0,52 Q30,48 62,66Z" fill="${C.green}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>`;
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
        `<g class="sprout" style="${gridDelay(r, 2)}">` +
        tube("M-22,-4 Q-34,-34 -26,-58", C.white, 11, 5) +
        `<path d="M-46,-54 Q-44,-84 -26,-88 Q-8,-84 -6,-54 Q-26,-62 -46,-54Z" fill="${C.red}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/>` +
        `<circle cx="-33" cy="-70" r="4.5" fill="${C.white}"/><circle cx="-19" cy="-77" r="3.5" fill="${C.white}"/>` +
        `</g>`;
      const flower =
        `<g class="sprout" style="${gridDelay(r, 2)}">` +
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
  };

  const ANCHORED = [
    ["eye", 2],
    ["smiley", 3],
    ["flower", 2],
    ["mushroom", 3],
    ["skull", 3],
  ];
  // How far each kind may tilt. Smileys stay nearly upright so they drip down.
  const TILT = { eye: 20, smiley: 12, flower: 50, mushroom: 16, skull: 24 };

  // --- melting smileys -------------------------------------------------------

  const R = 56;
  const DROP = "M0,-20 C5,-11 9,-4 9,1 A9,9 0 0 1 -9,1 C-9,-4 -5,-11 0,-20Z";

  // How far one drip hangs and how it is shaped at time t. It sags slowly,
  // its neck pinches and its bulb swells, then the bulb lets go as a drop and
  // the drip springs back with a wobble.
  const RELEASE = 0.82;
  function dripState(d, t) {
    const c = (((t + d.off) % d.period) + d.period) % d.period / d.period;
    if (c < RELEASE) {
      const k = c / RELEASE;
      const grow = k * k * (3 - 2 * k) * 0.35 + Math.pow(k, 3) * 0.65;
      return { len: d.base + (d.max - d.base) * grow, neck: 0.75 - 0.55 * k, bulb: 1.1 + 0.45 * k, fall: -1 };
    }
    const k = (c - RELEASE) / (1 - RELEASE);
    const back = Math.pow(1 - k, 3) + Math.sin(k * Math.PI * 3) * 0.12 * (1 - k);
    return { len: d.base + (d.max - d.base) * 0.25 * back, neck: 0.75, bulb: 1.1, fall: k * (1 - RELEASE) * d.period };
  }

  const lowerY = (x, sag) => Math.sqrt(Math.max(0, R * R - x * x)) * (1 + sag);

  // The face's outline: a slightly jelly-wobbling top, a sagging bottom, and a
  // liquid drip (pinched neck, round bulb) hanging from it at each drip's x.
  function meltPath(drips, states, sag, t) {
    const N = 28;
    let d = `M${R},0`;
    let lastX = R;
    let di = 0;
    for (let i = 1; i <= N; i++) {
      const x = R * Math.cos((i * Math.PI) / N);
      while (di < drips.length && x <= drips[di].x + drips[di].hw) {
        const dr = drips[di];
        const st = states[di];
        const xr = dr.x + dr.hw;
        const xl = dr.x - dr.hw;
        const yr = lowerY(xr, sag);
        const yl = lowerY(xl, sag);
        const b = dr.hw * st.bulb;
        const tip = Math.max(yr, yl) + st.len;
        const cy = tip - b;
        const nk = dr.hw * st.neck;
        d +=
          ` L${f(xr)},${f(yr)}` +
          ` C${f(dr.x + dr.hw * 0.9)},${f(yr + st.len * 0.3)} ${f(dr.x + nk)},${f(cy - b * 1.4)} ${f(dr.x + b)},${f(cy)}` +
          ` A${f(b)},${f(b)} 0 0 1 ${f(dr.x - b)},${f(cy)}` +
          ` C${f(dr.x - nk)},${f(cy - b * 1.4)} ${f(dr.x - dr.hw * 0.9)},${f(yl + st.len * 0.3)} ${f(xl)},${f(yl)}`;
        lastX = xl;
        di++;
      }
      if (x < lastX) d += ` L${f(x)},${f(lowerY(x, sag))}`;
    }
    for (let i = 1; i < N; i++) {
      const th = Math.PI + (i * Math.PI) / N;
      const wob = R * (1 + 0.025 * Math.sin(th * 3 + t * 2.2));
      d += ` L${f(wob * Math.cos(th))},${f(wob * Math.sin(th))}`;
    }
    return d + "Z";
  }

  function meltFrame(m, t) {
    const sag = 0.18 + 0.14 * (0.5 - 0.5 * Math.cos(((t + m.sagOff) / m.sagPeriod) * Math.PI * 2));
    const states = m.drips.map((d) => dripState(d, t));
    const d = meltPath(m.drips, states, sag, t);
    for (const el of m.shapes) el.setAttribute("d", d);
    // The face slides down as it melts.
    const droop = (sag - 0.18) * 30;
    for (const eye of m.eyes) {
      eye.setAttribute("cy", f(-14 + droop * 0.6));
      eye.setAttribute("ry", f(12 + droop * 0.5));
    }
    m.smile.setAttribute(
      "d",
      `M-32,${f(8 + droop * 0.5)} Q-12,${f(38 + droop)} 4,${f(30 + droop)} Q20,${f(24 + droop)} 32,${f(8 + droop * 1.2)}`,
    );
    m.drips.forEach((dr, i) => {
      const st = states[i];
      const drop = m.drops[i];
      if (st.fall < 0) {
        drop.setAttribute("opacity", "0");
        return;
      }
      // Released from where the bulb hung at its fullest, then falling faster.
      const yStart = Math.max(lowerY(dr.x + dr.hw, sag), lowerY(dr.x - dr.hw, sag)) + dr.max - dr.hw * 1.55;
      const fallen = 380 * st.fall * st.fall + 20 * st.fall;
      const stretch = 1 + Math.min(0.6, st.fall * 0.9);
      const size = (dr.hw * 1.55) / 9; // DROP's bulb has radius 9; match the bulb that let go
      drop.setAttribute("transform", `translate(${f(dr.x)} ${f(yStart + fallen)}) scale(${size.toFixed(2)} ${(size * stretch).toFixed(2)})`);
      drop.setAttribute("opacity", fallen > 110 ? "0" : "1");
    });
  }

  // --- undulating mushrooms --------------------------------------------------

  const STALK_POINTS = 14;
  function stalkFrame(s, t) {
    const pts = [];
    for (let i = 0; i <= STALK_POINTS; i++) {
      const u = i / STALK_POINTS;
      // The wave climbs the stem, base still, top swinging, like a snake on end.
      const wave = s.amp * u * Math.sin(u * Math.PI * 2.2 - t * s.speed * Math.PI * 2 + s.phase);
      pts.push([f(s.x + s.lean * s.h * u + wave), f(60 - s.h * u)]);
    }
    const d = "M" + pts.map((p) => p.join(",")).join(" L");
    for (const el of s.paths) el.setAttribute("d", d);
    const [hx, hy] = pts[STALK_POINTS];
    const [px, py] = pts[STALK_POINTS - 1];
    const angle = (Math.atan2(hy - py, hx - px) * 180) / Math.PI + 90;
    s.cap.setAttribute("transform", `translate(${hx},${hy}) rotate(${f(angle)})`);
  }

  // =========================================================================
  // The drifters: dots, stars and snakes, drawn on a canvas per layer.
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

  function drawSnake(ctx, dpr, sn, t, tick, layerOrigin) {
    const pts = [];
    for (let i = 0; i <= SNAKE_POINTS; i++) {
      const u = i / SNAKE_POINTS;
      const amp = 22 * (1 - 0.45 * u); // the tail thrashes, the head steadies
      // The wave runs from head to tail, the way a snake pushes itself along.
      pts.push([-SNAKE_LEN / 2 + SNAKE_LEN * u, amp * Math.sin(u * Math.PI * 2.4 + t * sn.speed * Math.PI * 2 + sn.phase)]);
    }
    const y = sn.y + Math.sin(t * 0.6 + sn.phase) * sn.wave;
    const wobble = hash(tick * 3 + sn.seed) * 0.03;
    aim(ctx, dpr, sn.x, y, sn.rot + wobble, sn.dir * sn.s, sn.s);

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
    const [lx, ly] = pointerOffset(ctx, dpr, layerOrigin, 3.5, 200);
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    if (sn.blinkUntil > tick) ctx.ellipse(lx, ly, 4.5, 1.2, 0, 0, Math.PI * 2);
    else ctx.arc(lx, ly, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // =========================================================================
  // Flyers: now and then something crosses the screen on the near layer.
  // Each is drawn facing +x around (0,0), about 120 units across.
  // =========================================================================

  const RAINBOW = [C.red, C.orange, C.yellow, C.green, C.blue, C.purple];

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
    const pts = [{ x: fl.x - fl.dir * 24 * fl.s, y }, ...fl.trail];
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
    // An orange tabby flying on a rainbow, paws paddling.
    cat(ctx, fl, tick, look) {
      const paddle = tick % 2 ? 3 : -3;
      line(ctx, "M-30,-2 Q-48,-8 -46,-26", C.ink, 10);
      line(ctx, "M-30,-2 Q-48,-8 -46,-26", C.orange, 5);
      [-22, -10, 4, 16].forEach((x, i) => blob(ctx, ell(x + (i % 2 ? paddle : -paddle), 15, 4.5, 6.5), C.orange, 3));
      blob(ctx, ell(-4, 0, 30, 16), C.orange);
      line(ctx, "M-18,-14 Q-14,-6 -18,2 M-6,-15 Q-2,-6 -6,3 M6,-14 Q10,-6 6,2", "#c8641a", 3);
      blob(ctx, new Path2D("M17,-17 L21,-37 L31,-22Z"), C.orange, 3);
      blob(ctx, new Path2D("M31,-22 L42,-37 L44,-15Z"), C.orange, 3);
      blob(ctx, ell(30, -6, 18, 17), C.orange);
      const [lx, ly] = look(1.6, 300);
      for (const ex of [25, 36]) {
        blob(ctx, ell(ex, -10, 4.5, 5.5), C.white, 2);
        ctx.fillStyle = C.ink;
        ctx.fill(ell(ex + lx, -10 + ly, 2.2, 3));
      }
      blob(ctx, new Path2D("M29,-3 L33,-3 L31,0Z"), C.pink, 1.5);
      line(ctx, "M23,1 Q31,9 39,1", C.ink, 2.5);
      line(ctx, "M18,-2 H7 M18,2 L8,6 M43,-2 H54 M43,2 L53,6", C.ink, 1.8);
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

  const FLYER_SPEED = { cat: 230, ufo: 170, cloud: 70, eyeball: 140 };
  const FLYER_SIZE = { cat: 1, ufo: 1, cloud: 1.3, eyeball: 0.9 };

  function spawnFlyer() {
    const kinds = Object.keys(FLYERS);
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const dir = Math.random() < 0.5 ? 1 : -1;
    const s = bg.unit * FLYER_SIZE[kind];
    bg.flyers.push({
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
    FLYERS[fl.kind](ctx, fl, tick, (max, reach) => pointerOffset(ctx, dpr, origin, max, reach));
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
    snakes: [],
    flyers: [],
    unit: 1,
    trackers: [],
    melts: [],
    stalks: [],
  };

  function jit(r, inner) {
    return `<g class="jit" style="${gridDelay(r, 8 / FPS)}">${inner}</g>`;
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
    Object.assign(bg, { w, h, dpr, unit, snakes: [], flyers: [] });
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
    const snakeCount = Math.max(2, Math.round(sw / 420));
    for (let i = 0; i < snakeCount; i++) {
      const dir = r() < 0.5 ? 1 : -1;
      const s = unit * (0.8 + r() * 0.35);
      const [body, stripe] = pick(r, SNAKE_PALETTES);
      bg.snakes.push({
        x: r() * w,
        y: (0.08 + r() * 0.84) * h,
        vx: dir * (45 + r() * 35) * s,
        dir,
        s,
        rot: (r() - 0.5) * 0.28,
        wave: 24 * s,
        phase: r() * 6.28,
        speed: 0.6 + r() * 0.4,
        body,
        stripe,
        off: Math.floor(r() * 26),
        seed: r() * 1000,
        blinkUntil: 0,
      });
    }

    // The fixed motifs on a loose staggered grid.
    const cell = (sw < 640 ? 160 : 220) * unit;
    const rows = Math.ceil(h / (cell * 0.9)) + 1;
    const cols = Math.ceil(w / cell) + 1;
    const placements = [];
    let svg = "";
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = (col + (row % 2) * 0.5) * cell + (r() - 0.5) * cell * 0.3;
        const y = row * cell * 0.9 + (r() - 0.5) * cell * 0.3;
        const kind = weighted(r, ANCHORED);
        const s = (cell / 220) * (0.6 + r() * 0.3);
        const rot = (r() - 0.5) * TILT[kind];
        placements.push({ x, y, rot: (rot * Math.PI) / 180, s });
        svg += `<g class="motif" data-i="${placements.length - 1}" transform="${place(x, y, rot, s)}">${jit(r, motifs[kind](r))}</g>`;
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
      blinkUntil: 0,
    }));
    bg.melts = Array.from(root.querySelectorAll(".melt"), (el) => ({
      ...JSON.parse(el.getAttribute("data-melt")),
      shapes: el.querySelectorAll(".m-shape"),
      drops: el.querySelectorAll(".m-drop"),
      eyes: el.querySelectorAll(".m-eye"),
      smile: el.querySelector(".m-smile"),
    }));
    bg.stalks = Array.from(root.querySelectorAll(".stalk"), (el) => ({
      ...JSON.parse(el.getAttribute("data-stalk")),
      paths: el.querySelectorAll(".st-path"),
      cap: el.querySelector(".st-cap"),
    }));

    animateMotifs(toonTime());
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
        // Where the layer's canvas origin is on screen, for the snakes' eyes.
        const origin = { x: layer.shift.x - PAD, y: layer.shift.y - PAD };
        for (const sn of bg.snakes) {
          sn.x += sn.vx * dt;
          wrap(sn, 130 * sn.s);
          drawSnake(ctx, dpr, sn, t, tick, origin);
        }
        for (const fl of bg.flyers) {
          fl.x += fl.vx * dt;
          drawFlyer(ctx, dpr, fl, t, tick, origin);
        }
        // Gone once it, and the cat's whole rainbow, is off the far side.
        bg.flyers = bg.flyers.filter((fl) => (fl.dir > 0 ? fl.x < bg.w + 800 : fl.x > -800));
      }
    }
  }

  function animateMotifs(t) {
    for (const m of bg.melts) meltFrame(m, t);
    for (const s of bg.stalks) stalkFrame(s, t);
  }

  // Each eye's pupil leans towards the pointer, worked out from where its
  // motif was placed rather than by asking the browser for its position.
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
      tr.pupil.setAttribute("transform", `translate(${f(lx * k * tr.mx)} ${f(ly * k * tr.my)})`);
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
    if (bg.snakes.length && Math.random() < 0.15) {
      bg.snakes[Math.floor(Math.random() * bg.snakes.length)].blinkUntil = tickN + 2;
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
      animateMotifs(toonTime());
      lookAtPointer();
      blinkSomeone();
      boilCursor();
    }, 1000 / FPS);
  }
})();
