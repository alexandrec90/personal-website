/*
 * Psychedelic toon layer: a boiling background of hand-inked motifs (eyes that
 * follow the pointer and blink, undulating snakes, melting smileys, spinning
 * flowers, mushrooms, sparkles) and a jittery cartoon cursor.
 *
 * Everything here is decoration. Without this script the page still reads and
 * works; the native cursor is only hidden once the custom one exists.
 *
 * Motion runs "on twos" at 12 fps, the way a 90s TV cartoon was shot, so the
 * jitter is a choice, not a dropped frame.
 */
(() => {
  "use strict";

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const TICK_MS = 1000 / 12;
  const CLICKABLE = "a[href], button, [role='button'], summary, label, select";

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

  const mouse = { x: innerWidth / 2, y: innerHeight * 0.4 };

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

    smiley(r) {
      let shapes = '<circle r="56"/>';
      for (const x of [-32, -6, 24]) {
        shapes += `<rect x="${x - 9}" y="24" width="18" height="${f(40 + r() * 45)}" rx="9"/>`;
      }
      return (
        inked(shapes, C.yellow, 11) +
        `<g class="tracker" data-mx="9" data-my="7" data-reach="260">` +
        `<g class="pupil"><g class="blinker">` +
        `<ellipse cx="-19" cy="-14" rx="6.5" ry="12" fill="${C.ink}"/>` +
        `<ellipse cx="19" cy="-14" rx="6.5" ry="12" fill="${C.ink}"/>` +
        `</g></g>` +
        `<path d="M-32,8 Q0,44 32,8" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/>` +
        `</g>`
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
        `<g class="tracker" data-mx="5" data-my="4" data-reach="240">` +
        `<g class="pupil"><g class="blinker">` +
        `<circle cx="-9" cy="-5" r="4.5" fill="${C.ink}"/><circle cx="9" cy="-5" r="4.5" fill="${C.ink}"/>` +
        `</g></g>` +
        `<path d="M-11,7 Q0,17 11,7" fill="none" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>` +
        `</g>`
      );
    },

    sparkle(r) {
      const fill = pick(r, [C.purple, C.blue, C.red, C.green]);
      return (
        `<g class="twinkle" style="animation-delay:${f(-r() * 2)}s">` +
        `<path d="${sparklePath(38)}" fill="${fill}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
        `</g>`
      );
    },

    mushroom(r) {
      const cap = pick(r, [C.red, C.purple, C.white]);
      const dot = cap === C.white ? C.red : C.white;
      return (
        `<path d="M-18,0 Q-26,44 -20,62 L20,62 Q26,44 18,0Z" fill="${C.white}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
        `<path d="M-64,4 Q-60,-58 0,-60 Q60,-58 64,4 Q0,-10 -64,4Z" fill="${cap}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
        `<circle cx="-26" cy="-28" r="9" fill="${dot}"/><circle cx="10" cy="-40" r="7" fill="${dot}"/>` +
        `<circle cx="30" cy="-16" r="8" fill="${dot}"/><circle cx="-2" cy="-14" r="5" fill="${dot}"/>`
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
        `<g class="snake" data-phase="${f(r() * 6.28)}" data-speed="${f(0.35 + r() * 0.3)}">` +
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

  const MOTIF_WEIGHTS = [
    ["eye", 3],
    ["smiley", 3],
    ["flower", 3],
    ["snake", 3],
    ["mushroom", 2],
    ["sparkle", 3],
  ];
  const DOT_COLORS = [C.purple, C.blue, C.red, C.green, C.yellow, C.orange];

  const bg = { root: null, trackers: [], snakes: [] };

  function jit(r, inner) {
    const style = `animation-delay:${f(-r() * 2)}s;animation-duration:${f(0.42 + r() * 0.3)}s`;
    return `<g class="jit" style="${style}">${inner}</g>`;
  }

  function buildBackground() {
    const w = innerWidth;
    const h = innerHeight;
    const cell = w < 640 ? 150 : 200;
    const unit = cell / 200;
    const r = rng(1991);
    const cols = Math.ceil(w / cell) + 1;
    const rows = Math.ceil(h / (cell * 0.92)) + 1;
    let back = "";
    let front = "";
    clipId = 0;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = (col + (row % 2) * 0.5) * cell + (r() - 0.5) * cell * 0.3;
        const y = row * cell * 0.92 + (r() - 0.5) * cell * 0.3;
        const kind = weighted(r, MOTIF_WEIGHTS);
        const s = unit * (0.72 + r() * 0.3);
        const flip = kind === "snake" && r() < 0.5 ? -1 : 1;
        const rot = (r() - 0.5) * (kind === "eye" ? 20 : 60);
        const place = `translate(${f(x)} ${f(y)}) rotate(${f(rot)}) scale(${(s * flip).toFixed(2)} ${s.toFixed(2)})`;
        front += `<g transform="${place}">${jit(r, motifs[kind](r))}</g>`;

        // Confetti between the motifs: dots and little sparkles.
        for (let k = 0; k < 3; k++) {
          const dx = f(x + (r() - 0.5) * cell);
          const dy = f(y + (r() - 0.5) * cell);
          const color = pick(r, DOT_COLORS);
          if (r() < 0.3) {
            const small = (unit * (0.22 + r() * 0.18)).toFixed(2);
            back += `<g transform="translate(${dx} ${dy}) scale(${small})">${motifs.sparkle(r)}</g>`;
          } else {
            back += `<circle cx="${dx}" cy="${dy}" r="${f(unit * (4 + r() * 6))}" fill="${color}"/>`;
          }
        }
      }
    }

    const root = document.createElement("div");
    root.id = "psych-bg";
    root.setAttribute("aria-hidden", "true");
    root.innerHTML =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" focusable="false">` +
      `<g>${back}</g><g>${front}</g></svg>`;

    if (bg.root) bg.root.replaceWith(root);
    else document.body.prepend(root);
    bg.root = root;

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

  const SNAKE_LEN = 150;
  const SNAKE_POINTS = 18;

  function drawSnake(s, t) {
    const pts = [];
    for (let i = 0; i <= SNAKE_POINTS; i++) {
      const u = i / SNAKE_POINTS;
      const amp = 22 * (1 - 0.45 * u); // the tail thrashes, the head steadies
      const y = amp * Math.sin(u * Math.PI * 2.4 - t * s.speed * Math.PI * 2 + s.phase);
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
      const p = new DOMPoint(mouse.x, mouse.y).matrixTransform(m.inverse());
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
    cursor.el.style.transform = `translate3d(${mouse.x - hx}px, ${mouse.y - hy}px, 0)`;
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

  // --- wiring -------------------------------------------------------------

  const t0 = performance.now();
  const clock = () => (performance.now() - t0) / 1000;

  let framePending = false;
  function onFrame() {
    framePending = false;
    placeCursor();
    lookAtPointer();
  }

  addEventListener(
    "pointermove",
    (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      if (cursor.el) {
        const isMouse = e.pointerType === "mouse";
        cursor.el.classList.toggle("is-live", isMouse);
        if (isMouse) setCursorMode(e.target);
      }
      if (!framePending) {
        framePending = true;
        requestAnimationFrame(onFrame);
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

  // Each mouth mutters on its own schedule instead of all at once.
  for (const mouth of document.querySelectorAll(".mouth")) {
    mouth.style.setProperty("--d", `${(-Math.random() * 9).toFixed(2)}s`);
  }

  buildBackground();
  if (finePointer) buildCursor();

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
