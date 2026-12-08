/* ==========================================================================
   galaxy.js — Fondo de galaxia con p5.js (modo instancia, no ensucia el scope global)

   - Partículas en órbita lenta (brazos espirales + estrellas sueltas) con parpadeo.
   - Reaccionan al cursor: se apartan suavemente, brillan y se conectan con líneas tenues.
   - Los 5 enlaces de contacto (#contact-menu .social-link) son los "cuerpos grandes":
     flotan, se inclinan hacia el cursor, tienen halo y pequeños satélites.
     El texto y los enlaces siguen siendo HTML real (legibles, clicables, accesibles).
   - Los colores salen de las variables CSS, así que siguen al botón de tema.
   - Respeta prefers-reduced-motion y baja la cantidad de partículas si va lento.
   - Si p5 no carga, la página funciona igual (solo sin fondo animado).
   ========================================================================== */
(function () {
  'use strict';

  const container = document.getElementById('galaxy');
  if (!container || typeof p5 === 'undefined') return;

  const TAU = Math.PI * 2;
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  const ORB_RANGE = 340; // distancia a la que los orbes "sienten" el cursor

  /* ---------- Colores (leídos de las variables CSS, siguen al tema) ---------- */
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const rgb = (c) => 'rgb(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ')';
  const rgba = (c, a) => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')';

  function hexToRgb(hex, fallback) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || '').trim());
    if (!m) return fallback;
    let h = m[1];
    if (h.length === 3) h = h.split('').map((ch) => ch + ch).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  let palette = [[242, 215, 182], [217, 129, 102], [150, 165, 215]]; // color actual (se anima)
  let paletteTarget = palette.map((c) => c.slice());

  function readTheme() {
    const css = getComputedStyle(root);
    const main = hexToRgb(css.getPropertyValue('--color-bg'), [242, 215, 182]);      // = color del texto
    const accent = hexToRgb(css.getPropertyValue('--color-accent'), [217, 129, 102]);
    const cool = hexToRgb(css.getPropertyValue('--color-accent-dark'), [84, 103, 152]);
    paletteTarget = [main, accent, mix(main, cool, 0.55)];
  }
  readTheme();
  palette = paletteTarget.map((c) => c.slice());
  new MutationObserver(readTheme).observe(root, { attributes: true, attributeFilter: ['class'] });

  /* ---------- Estado ---------- */
  let W = window.innerWidth;
  let H = window.innerHeight;
  let ctx = null;
  let stars = [];
  let buckets = [[], [], []]; // estrellas agrupadas por color (menos cambios de estilo al dibujar)
  let nebulae = [];
  let orbs = [];
  let slowFrames = 0;
  const mouse = { x: -9999, y: -9999, active: false };
  const par = { x: 0, y: 0 }; // paralaje suave

  window.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; }, { passive: true });
  window.addEventListener('pointerdown', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; }, { passive: true });
  window.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') mouse.active = false; }, { passive: true });
  window.addEventListener('pointercancel', () => { mouse.active = false; }, { passive: true });
  document.addEventListener('mouseleave', () => { mouse.active = false; });
  window.addEventListener('blur', () => { mouse.active = false; });

  /* ---------- Construcción ---------- */
  function rebucket() {
    buckets = [[], [], []];
    stars.forEach((s) => buckets[s.ci].push(s));
  }

  function build() {
    const R = Math.hypot(W, H) * 0.55;
    const count = Math.round(Math.min(isTouch ? 90 : 170, Math.max(55, (W * H) / 9500)));
    stars = [];
    for (let i = 0; i < count; i++) {
      const z = 0.25 + Math.random() * 0.75;               // "profundidad": más z = más cerca/brillante
      const r = Math.pow(Math.random(), 0.8) * R;
      const arm = (i % 2) * Math.PI;                       // dos brazos espirales
      const a = Math.random() < 0.3
        ? Math.random() * TAU                              // estrellas sueltas del campo
        : arm + (r / R) * 3.4 + (Math.random() - 0.5) * 0.8;
      const pick = Math.random();
      stars.push({
        r, a, z,
        omega: (0.03 / (1 + r / 240)) * (0.6 + z * 0.8),   // rotación diferencial (el centro gira más rápido)
        size: 0.5 + z * z * 1.9,
        alpha: 0.3 + z * 0.55,
        tw: Math.random() * TAU,
        twSpeed: 0.6 + Math.random() * 1.6,
        ci: pick < 0.62 ? 0 : (pick < 0.86 ? 1 : 2),
        ox: 0, oy: 0, vx: 0, vy: 0, glow: 0, x: 0, y: 0, vis: true
      });
    }
    rebucket();

    const big = Math.max(W, H);
    nebulae = [
      { r: R * 0.30, a: 0.6, omega: 0.010, size: big * 0.34, ci: 1 },
      { r: R * 0.55, a: 2.7, omega: 0.007, size: big * 0.40, ci: 2 },
      { r: R * 0.42, a: 4.6, omega: 0.009, size: big * 0.30, ci: 1 }
    ];
  }

  function collectOrbs() {
    orbs = Array.from(document.querySelectorAll('#contact-menu .social-link')).map((el, i) => {
      const o = {
        el,
        phase: i * 1.9 + 0.7,
        speed: 0.32 + (i % 3) * 0.07,
        tx: 0, ty: 0, cx: 0, cy: 0, w: 0, h: 0,
        glow: 0, hover: false, visible: false,
        sats: []
      };
      for (let k = 0; k < 3; k++) {
        o.sats.push({ a: Math.random() * TAU, w: (0.35 + Math.random() * 0.5) * (k % 2 ? -1 : 1), s: 1.5 + Math.random() * 1.5 });
      }
      const on = () => { o.hover = true; };
      const off = () => { o.hover = false; };
      el.addEventListener('pointerenter', on);
      el.addEventListener('pointerleave', off);
      el.addEventListener('focus', on);
      el.addEventListener('blur', off);
      return o;
    });
  }

  /* ---------- Orbes de contacto (los 5 "cuerpos grandes") ---------- */
  function updateOrbs(dt, t) {
    if (!orbs.length) return;
    // Primero se leen todas las medidas y después se escribe (evita recalcular layout varias veces).
    const rects = orbs.map((o) => o.el.getBoundingClientRect());
    const amp = reduceMotion ? 0 : (isTouch ? 6 : 10);
    const k = Math.min(1, 4 * dt);

    orbs.forEach((o, i) => {
      const r = rects[i];
      o.w = r.width;
      o.h = r.height;
      o.cx = r.left + r.width / 2 - o.tx; // posición "natural" (sin el desplazamiento aplicado)
      o.cy = r.top + r.height / 2 - o.ty;
      o.visible = r.width > 0 && r.bottom > -200 && r.top < H + 200;

      let gx = Math.sin(t * o.speed + o.phase) * amp;
      let gy = Math.cos(t * o.speed * 0.8 + o.phase * 1.3) * amp * 0.8;
      let near = 0;
      if (mouse.active) {
        const dx = mouse.x - o.cx;
        const dy = mouse.y - o.cy;
        const d = Math.hypot(dx, dy);
        if (d < ORB_RANGE) {
          near = 1 - d / ORB_RANGE;
          if (!reduceMotion && d > 0.5) {
            // Se inclinan un poco hacia el cursor (nunca huyen, para que siempre sean clicables)
            const pull = near * 14 * Math.min(1, d / 70);
            gx += (dx / d) * pull;
            gy += (dy / d) * pull;
          }
        }
      }
      o.tx += (gx - o.tx) * k;
      o.ty += (gy - o.ty) * k;
      o.glow += ((o.hover ? 1 : near * 0.6) - o.glow) * Math.min(1, 6 * dt);
    });

    if (!reduceMotion) {
      orbs.forEach((o) => { o.el.style.translate = o.tx.toFixed(2) + 'px ' + o.ty.toFixed(2) + 'px'; });
    }
  }

  function drawOrbHalos() {
    const accent = palette[1];
    orbs.forEach((o) => {
      if (!o.visible) return;
      const x = o.cx + o.tx;
      const y = o.cy + o.ty;
      const rx = o.w * 0.62 + 60;
      const ry = o.h * 0.5 + 55;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, rgba(accent, 0.18 + o.glow * 0.22));
      g.addColorStop(0.55, rgba(accent, 0.07 + o.glow * 0.08));
      g.addColorStop(1, rgba(accent, 0));
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, TAU);
      ctx.fill();
      ctx.restore();
    });
  }

  function drawOrbSatellites(dt) {
    orbs.forEach((o, idx) => {
      if (!o.visible) return;
      const x = o.cx + o.tx;
      const y = o.cy + o.ty;
      o.sats.forEach((s, k) => {
        s.a += s.w * dt * (reduceMotion ? 0.25 : 1);
        const sx = x + Math.cos(s.a) * (o.w * 0.5 + 22 + k * 6);
        const sy = y + Math.sin(s.a) * (o.h * 0.5 + 22 + k * 6);
        const col = palette[(idx + k) % 2 === 0 ? 1 : 0];
        ctx.fillStyle = rgb(col);
        ctx.globalAlpha = 0.12 + o.glow * 0.2;
        ctx.beginPath();
        ctx.arc(sx, sy, s.s * 3.2, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.7 + o.glow * 0.3;
        ctx.beginPath();
        ctx.arc(sx, sy, s.s, 0, TAU);
        ctx.fill();
      });
    });
  }

  /* ---------- Sketch de p5 ---------- */
  const sketch = (p) => {
    p.setup = () => {
      W = window.innerWidth;
      H = window.innerHeight;
      p.pixelDensity(Math.min(window.devicePixelRatio || 1, 2));
      p.createCanvas(W, H);
      ctx = p.drawingContext;
      build();
      collectOrbs();
    };

    p.windowResized = () => {
      const oldW = W;
      W = window.innerWidth;
      H = window.innerHeight;
      p.resizeCanvas(W, H);
      // En móvil la barra del navegador cambia solo la altura: no hace falta regenerar nada.
      if (Math.abs(W - oldW) > 80) build();
    };

    p.draw = () => {
      const rawDt = p.deltaTime || 16;
      const dt = Math.min(rawDt, 50) / 1000;
      const t = p.millis() / 1000;
      const cx = W / 2;
      const cy = H / 2;
      const speed = reduceMotion ? 0.25 : 1;

      p.clear();

      // Colores: transición suave al cambiar de tema
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) palette[i][j] += (paletteTarget[i][j] - palette[i][j]) * 0.06;
      }

      // Paralaje muy leve respecto al cursor
      const targetPx = mouse.active && !reduceMotion ? ((mouse.x - cx) / cx) * -16 : 0;
      const targetPy = mouse.active && !reduceMotion ? ((mouse.y - cy) / cy) * -16 : 0;
      par.x += (targetPx - par.x) * Math.min(1, 2 * dt);
      par.y += (targetPy - par.y) * Math.min(1, 2 * dt);

      updateOrbs(dt, t);

      /* --- Nebulosas (manchas de color muy suaves) --- */
      ctx.globalAlpha = 1;
      nebulae.forEach((n) => {
        n.a += n.omega * dt * speed;
        const x = cx + Math.cos(n.a) * n.r + par.x * 0.3;
        const y = cy + Math.sin(n.a) * n.r + par.y * 0.3;
        const col = palette[n.ci];
        const g = ctx.createRadialGradient(x, y, 0, x, y, n.size);
        g.addColorStop(0, rgba(col, 0.09));
        g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g;
        ctx.fillRect(x - n.size, y - n.size, n.size * 2, n.size * 2);
      });

      drawOrbHalos();

      /* --- Física de las estrellas --- */
      const interact = mouse.active && !reduceMotion;
      const CR = isTouch ? 110 : 160;
      const CR2 = CR * CR;
      const damp = 1 - Math.min(1, 3.4 * dt);
      const near = [];

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.a += s.omega * dt * speed;
        const bx = cx + Math.cos(s.a) * s.r + par.x * s.z;
        const by = cy + Math.sin(s.a) * s.r + par.y * s.z;

        let push = 0;
        if (interact) {
          const dx = bx + s.ox - mouse.x;
          const dy = by + s.oy - mouse.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < CR2) {
            const d = Math.sqrt(d2) || 1;
            push = 1 - d / CR;
            const f = push * push * 1100 * dt;
            s.vx += (dx / d) * f;
            s.vy += (dy / d) * f;
          }
        }
        // Resorte que las devuelve a su órbita + amortiguación
        s.vx += -s.ox * 7 * dt;
        s.vy += -s.oy * 7 * dt;
        s.vx *= damp;
        s.vy *= damp;
        s.ox += s.vx * dt;
        s.oy += s.vy * dt;

        s.glow += (push - s.glow) * Math.min(1, 7 * dt);
        s.x = bx + s.ox;
        s.y = by + s.oy;
        s.vis = s.x > -20 && s.x < W + 20 && s.y > -20 && s.y < H + 20;
        if (s.vis && s.glow > 0.3) near.push(s);
      }

      /* --- Dibujo de estrellas (brillo sutil + halo) --- */
      for (let ci = 0; ci < 3; ci++) {
        ctx.fillStyle = rgb(palette[ci]);
        const list = buckets[ci];
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (!s.vis) continue;
          const tw = 0.75 + 0.25 * Math.sin(t * s.twSpeed + s.tw);
          const a = Math.min(1, s.alpha * tw + s.glow * 0.5);
          const rad = s.size * (1 + s.glow * 0.7);

          ctx.globalAlpha = 0.07 + s.glow * 0.18;
          ctx.beginPath();
          ctx.arc(s.x, s.y, rad * 3.2, 0, TAU);
          ctx.fill();
          if (s.glow > 0.08) {
            ctx.globalAlpha = s.glow * 0.08;
            ctx.beginPath();
            ctx.arc(s.x, s.y, rad * 6.5, 0, TAU);
            ctx.fill();
          }
          ctx.globalAlpha = a;
          ctx.beginPath();
          ctx.arc(s.x, s.y, rad, 0, TAU);
          ctx.fill();
        }
      }

      /* --- Líneas tenues entre estrellas cercanas al cursor --- */
      if (near.length > 1) {
        ctx.strokeStyle = rgb(palette[0]);
        ctx.lineWidth = 0.8;
        for (let i = 0; i < near.length; i++) {
          for (let j = i + 1; j < near.length; j++) {
            const dx = near[i].x - near[j].x;
            const dy = near[i].y - near[j].y;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d < 100) {
              ctx.globalAlpha = (1 - d / 100) * 0.35 * Math.min(near[i].glow, near[j].glow);
              ctx.beginPath();
              ctx.moveTo(near[i].x, near[i].y);
              ctx.lineTo(near[j].x, near[j].y);
              ctx.stroke();
            }
          }
        }
      }

      drawOrbSatellites(dt);
      ctx.globalAlpha = 1;

      /* --- Rendimiento: si va lento, se reducen partículas (una vez, sin que se note) --- */
      if (p.frameCount > 30) {
        if (rawDt > 30) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1);
        if (slowFrames > 40 && stars.length > 50) {
          stars = stars.filter((_, i) => i % 4 !== 0);
          rebucket();
          slowFrames = 0;
        }
      }
    };
  };

  new p5(sketch, container);
})();
