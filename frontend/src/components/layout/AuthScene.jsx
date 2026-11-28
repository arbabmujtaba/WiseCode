import { useEffect, useRef } from 'react';
import './auth-scene.css';

// Animated 3D pieces for the login/signup screens. No 3D library: a 2D canvas
// with hand-rolled projection plus CSS 3D transforms.
//
// Performance rules (keep the scene at 60 fps):
// - Only animate transform/opacity; never animate filters, gradients or background-position.
// - Pointer motion writes style.transform on the few elements that move, never inherited
//   CSS variables on the root (those restyle the whole page every frame).
// - No backdrop-filter over animated content.
// - Canvas dots are pre-rendered sprites drawn with drawImage + globalAlpha.

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia?.('(pointer: fine)').matches;
const isLightTheme = () => document.documentElement.dataset.theme === 'wisecode-light';
const clamp = (v, min = -1, max = 1) => Math.min(max, Math.max(min, v));

// Small cache of solid circle sprites, keyed by colour. Much cheaper than arc()+fill()
// with a new colour string for every dot on every frame.
const SPRITE_R = 16;
const sprites = new Map();
const dotSprite = (hue, sat, lum) => {
  const key = `${hue}|${sat}|${lum}`;
  let s = sprites.get(key);
  if (!s) {
    s = document.createElement('canvas');
    s.width = s.height = SPRITE_R * 2;
    const c = s.getContext('2d');
    c.fillStyle = `hsl(${hue}, ${sat}, ${lum})`;
    c.beginPath();
    c.arc(SPRITE_R, SPRITE_R, SPRITE_R, 0, Math.PI * 2);
    c.fill();
    sprites.set(key, s);
  }
  return s;
};
const hueBucket = (h) => Math.round(h / 6) * 6;

/**
 * Pointer-driven motion for the auth page: parallax layers, spotlight, card tilt and glare.
 * Writes transforms directly on the moving elements, smoothed in one rAF loop.
 */
export function usePointerMotion(rootRef, cardRef, ease = 0.2) {
  useEffect(() => {
    const root = rootRef.current;
    const card = cardRef.current;
    if (!root || reducedMotion() || !finePointer()) return undefined;

    const layers = [...root.querySelectorAll('.auth-parallax')].map((el) => ({
      el,
      depth: parseFloat(el.style.getPropertyValue('--depth')) || 20,
    }));
    const spotlight = root.querySelector('.auth-spotlight');
    const glare = card?.querySelector('.auth-glare > span');

    // Rects are cached and refreshed on resize/scroll, never read inside the frame loop.
    let rootRect = root.getBoundingClientRect();
    let cardRect = card?.getBoundingClientRect();
    const measure = () => {
      rootRect = root.getBoundingClientRect();
      cardRect = card?.getBoundingClientRect();
    };
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    if (card) ro.observe(card);
    // The card is mid entrance animation on mount; measure again once it settles.
    const settle = setTimeout(measure, 700);

    let cx = rootRect.left + rootRect.width / 2;
    let cy = rootRect.top + rootRect.height / 2;
    let tx = cx;
    let ty = cy;
    let raf = 0;
    let cardActive = false;

    const tick = () => {
      raf = 0;
      cx += (tx - cx) * ease;
      cy += (ty - cy) * ease;

      const lx = cx - rootRect.left;
      const ly = cy - rootRect.top;
      const px = clamp((lx / rootRect.width) * 2 - 1);
      const py = clamp((ly / rootRect.height) * 2 - 1);
      for (const { el, depth } of layers) {
        el.style.transform = `translate3d(${(-px * depth).toFixed(2)}px, ${(-py * depth).toFixed(2)}px, 0)`;
      }
      if (spotlight) spotlight.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;

      if (card && cardRect?.width) {
        const kx = clamp(((cx - cardRect.left) / cardRect.width) * 2 - 1);
        const ky = clamp(((cy - cardRect.top) / cardRect.height) * 2 - 1);
        // Inline transform only after the CSS entrance animation, which would override it anyway.
        if (cardActive) card.style.transform = `rotateX(${(ky * -7).toFixed(2)}deg) rotateY(${(kx * 9).toFixed(2)}deg)`;
        if (glare) glare.style.transform = `translate3d(${(kx * 25).toFixed(2)}%, ${(ky * 25).toFixed(2)}%, 0)`;
      }

      if (Math.abs(tx - cx) > 0.3 || Math.abs(ty - cy) > 0.3) raf = requestAnimationFrame(tick);
    };

    const onMove = (e) => {
      tx = e.clientX;
      ty = e.clientY;
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const onAnimEnd = (e) => {
      if (e.target === card) cardActive = true;
    };

    card?.addEventListener('animationend', onAnimEnd);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      clearTimeout(settle);
      ro.disconnect();
      card?.removeEventListener('animationend', onAnimEnd);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', measure);
      cancelAnimationFrame(raf);
    };
  }, [rootRef, cardRef, ease]);
}

const TOKENS = ['</>', '{ }', '=>', 'O(n)', 'dp[i]', '&&', '[ ]', 'fn()'];

function buildGlobe() {
  const points = [];
  const n = 480;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = golden * i;
    points.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, lat: Math.asin(y), th, hue: hueBucket(262 - (y + 1) * 38) });
  }
  return points;
}

// Rotating 3D particle globe with orbit rings and floating code tokens.
// It reacts to the pointer: rotates toward it, points get pushed away and linked to it.
export function ParticleGlobe({ className = '' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const globe = buildGlobe();
    const reduce = reducedMotion();
    const mouse = { x: -1e4, y: -1e4, nx: 0, ny: 0, sx: 0, sy: 0 };
    let w = 0;
    let h = 0;
    let rect = canvas.getBoundingClientRect();
    let raf = 0;
    let rot = 0;
    let visible = true;
    let core = null;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      rect = canvas.getBoundingClientRect();
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      core = null; // rebuilt for the new size
      if (reduce) draw(0);
    };

    const onMove = (e) => {
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
      mouse.nx = clamp((mouse.x / (rect.width || 1)) * 2 - 1);
      mouse.ny = clamp((mouse.y / (rect.height || 1)) * 2 - 1);
    };
    const onLeave = () => {
      mouse.x = -1e4;
      mouse.y = -1e4;
    };

    function draw(t) {
      if (!w || !h) return;
      const light = isLightTheme();
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';

      mouse.sx += (mouse.nx - mouse.sx) * 0.08;
      mouse.sy += (mouse.ny - mouse.sy) * 0.08;
      if (!reduce) rot += 0.0022;

      const cx = w * 0.5;
      const cy = h * 0.5;
      const R = Math.min(w, h) * 0.34;
      const fov = 4;
      const ay = rot + mouse.sx * 0.7;
      const ax = 0.35 + mouse.sy * 0.45;
      const cosY = Math.cos(ay);
      const sinY = Math.sin(ay);
      const cosX = Math.cos(ax);
      const sinX = Math.sin(ax);
      const sat = light ? '75%' : '92%';
      const lum = light ? '48%' : '68%';

      const project = (x, y, z) => {
        const x1 = x * cosY - z * sinY;
        const z1 = x * sinY + z * cosY;
        const y1 = y * cosX - z1 * sinX;
        const z2 = y * sinX + z1 * cosX;
        const s = fov / (fov + z2);
        return { sx: cx + x1 * R * s, sy: cy + y1 * R * s, z: z2, s };
      };

      // Soft glowing core (gradient object reused between frames).
      if (!core || core.light !== light) {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.1);
        g.addColorStop(0, light ? 'hsla(262, 80%, 60%, 0.10)' : 'hsla(262, 90%, 65%, 0.22)');
        g.addColorStop(1, 'hsla(262, 90%, 65%, 0)');
        core = { g, light };
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = core.g;
      ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);

      const links = [];
      const plot = (p, hue, base) => {
        let { sx, sy } = p;
        const depth = clamp((1 - p.z / 1.5) / 2, 0, 1);
        const dx = sx - mouse.x;
        const dy = sy - mouse.y;
        let boost = 0;
        // Cheap box test before the square root.
        if (dx > -150 && dx < 150 && dy > -150 && dy < 150) {
          const d = Math.hypot(dx, dy) || 1;
          if (d < 150) {
            const k = 1 - d / 150;
            sx += (dx / d) * k * k * 42;
            sy += (dy / d) * k * k * 42;
            boost = k;
            if (depth > 0.45 && links.length < 40) links.push({ sx, sy, k, hue });
          }
        }
        const r = (0.7 + depth * 1.6 + boost * 1.8) * p.s;
        ctx.globalAlpha = Math.min(1, (0.15 + depth * 0.75) * base + boost * 0.6);
        ctx.drawImage(dotSprite(hue, sat, lum), sx - r, sy - r, r * 2, r * 2);
      };

      // Globe surface with a travelling wave.
      for (const g of globe) {
        const wave = reduce ? 1 : 1 + 0.055 * Math.sin(g.lat * 5 + t * 0.0016) * Math.cos(g.th * 0.5 - t * 0.0009);
        plot(project(g.x * wave, g.y * wave, g.z * wave), g.hue, 1);
      }

      // Two tilted orbit rings spinning in opposite directions.
      for (const ring of RINGS) {
        const ct = Math.cos(ring.tilt);
        const st = Math.sin(ring.tilt);
        for (let j = 0; j < 90; j++) {
          const a = (j / 90) * Math.PI * 2 + t * ring.speed;
          const x = Math.cos(a) * ring.radius;
          const z = Math.sin(a) * ring.radius;
          plot(project(x, -z * st, z * ct), ring.hue, 0.8);
        }
      }

      // Lines from the pointer to nearby front points.
      if (links.length) {
        ctx.lineWidth = 1;
        for (const l of links) {
          ctx.strokeStyle = `hsl(${l.hue}, ${sat}, ${lum})`;
          ctx.globalAlpha = l.k * 0.55;
          ctx.beginPath();
          ctx.moveTo(mouse.x, mouse.y);
          ctx.lineTo(l.sx, l.sy);
          ctx.stroke();
        }
      }

      // Code tokens orbiting the globe.
      ctx.globalCompositeOperation = 'source-over';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      TOKENS.forEach((tok, i) => {
        const a = (i / TOKENS.length) * Math.PI * 2 + t * 0.00025;
        const y = Math.sin(i * 1.7 + t * 0.0007) * 0.6;
        const p = project(Math.cos(a) * 1.95, y, Math.sin(a) * 1.95);
        const depth = clamp((1 - p.z / 2) / 2, 0, 1);
        ctx.globalAlpha = 0.15 + depth * 0.7;
        ctx.font = `600 ${Math.round(11 + 9 * p.s)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillStyle = `hsl(${200 + i * 12}, ${sat}, ${lum})`;
        ctx.fillText(tok, p.sx, p.sy);
      });
      ctx.globalAlpha = 1;
    }

    const loop = (t) => {
      raf = 0;
      if (!visible) return;
      draw(t);
      raf = requestAnimationFrame(loop);
    };
    const startLoop = () => {
      if (!reduce && visible && !raf) raf = requestAnimationFrame(loop);
    };

    // Stop drawing while the canvas is off screen or hidden (e.g. the side panel on small screens).
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && w > 0;
      startLoop();
    });
    io.observe(canvas);

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', resize, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    startLoop();

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', resize);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}

const RINGS = [
  { tilt: 1.15, radius: 1.42, speed: 0.0005, hue: 190 },
  { tilt: -0.55, radius: 1.62, speed: -0.00035, hue: 156 },
];

const MAX_PARTICLES = 120;
const MAX_SPAWN_PER_FRAME = 6;

// Lagging ring + dot around the cursor and a glowing particle trail.
// The native cursor stays visible; mouse/trackpad only.
export function CursorFollower() {
  const canvasRef = useRef(null);
  const ringRef = useRef(null);
  const dotRef = useRef(null);

  useEffect(() => {
    if (reducedMotion() || !finePointer()) return undefined;
    const canvas = canvasRef.current;
    const ring = ringRef.current;
    const dot = dotRef.current;
    const ctx = canvas.getContext('2d');
    const particles = [];
    const target = { x: -100, y: -100 };
    const pos = { x: -100, y: -100 };
    const queued = []; // spawns requested by pointer events, applied once per frame
    let raf = 0;
    let hue = 262;
    let last = null;
    let hovering = false;
    let hidden = true;

    // The trail is a soft glow: 1x resolution is indistinguishable and 4x cheaper on retina screens.
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };

    const spawn = (x, y, count, speed) => {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = Math.random() * speed;
        particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.2, life: 1, size: 1.5 + Math.random() * 2.5, hue: hueBucket(hue) });
      }
      if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
    };

    const tick = () => {
      raf = 0;
      pos.x += (target.x - pos.x) * 0.35;
      pos.y += (target.y - pos.y) * 0.35;
      ring.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)`;

      let budget = MAX_SPAWN_PER_FRAME;
      for (const q of queued.splice(0)) {
        const n = q.burst ? q.count : Math.min(q.count, budget);
        budget -= q.burst ? 0 : n;
        if (n > 0) spawn(q.x, q.y, n, q.speed);
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = isLightTheme() ? 'source-over' : 'lighter';
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.life -= 0.035;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        const r = p.size * p.life;
        ctx.globalAlpha = p.life * 0.8;
        ctx.drawImage(dotSprite(p.hue, '90%', '65%'), p.x - r, p.y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;

      const moving = Math.abs(target.x - pos.x) > 0.2 || Math.abs(target.y - pos.y) > 0.2;
      if (moving || particles.length) raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    const setHidden = (h) => {
      if (h === hidden) return;
      hidden = h;
      ring.classList.toggle('is-hidden', h);
      dot.classList.toggle('is-hidden', h);
    };

    const onMove = (e) => {
      target.x = e.clientX;
      target.y = e.clientY;
      dot.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      hue = 190 + ((hue - 190 + 1.2) % 100);
      const dist = last ? Math.hypot(e.clientX - last.x, e.clientY - last.y) : 0;
      last = { x: e.clientX, y: e.clientY };
      queued.push({ x: e.clientX, y: e.clientY, count: Math.min(3, 1 + Math.floor(dist / 14)), speed: 0.9 });

      const interactive = !!e.target.closest?.('a, button, input, select, textarea, label, [role="button"]');
      if (interactive !== hovering) {
        hovering = interactive;
        ring.classList.toggle('is-hover', interactive);
      }
      setHidden(false);
      wake();
    };
    const onDown = (e) => {
      ring.classList.add('is-down');
      queued.push({ x: e.clientX, y: e.clientY, count: 20, speed: 4.5, burst: true });
      wake();
    };
    const onUp = () => ring.classList.remove('is-down');
    const onLeave = () => {
      setHidden(true);
      last = null;
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    document.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div className="auth-cursor" aria-hidden="true">
      <canvas ref={canvasRef} className="auth-cursor-trail" />
      <div ref={ringRef} className="auth-cursor-ring is-hidden" />
      <div ref={dotRef} className="auth-cursor-dot is-hidden" />
    </div>
  );
}

const SHAPES = [
  { type: 'cube', size: 58, top: '4%', left: '36%', depth: 40, spin: 16, float: 7, color: 'primary' },
  { type: 'cube', size: 30, top: '76%', left: '44%', depth: 80, spin: 10, float: 5, color: 'secondary' },
  { type: 'cube', size: 84, top: '66%', left: '86%', depth: 26, spin: 22, float: 9, color: 'accent' },
  { type: 'cube', size: 26, top: '7%', left: '62%', depth: 90, spin: 9, float: 6, color: 'primary' },
  { type: 'cube', size: 42, top: '40%', left: '96%', depth: 55, spin: 13, float: 8, color: 'secondary' },
  { type: 'ring', size: 120, top: '16%', left: '80%', depth: 35, spin: 12, float: 8, color: 'secondary' },
  { type: 'ring', size: 72, top: '84%', left: '8%', depth: 60, spin: 9, float: 6, color: 'accent' },
  { type: 'ring', size: 54, top: '48%', left: '50%', depth: 70, spin: 8, float: 7, color: 'primary' },
  { type: 'token', text: '</>', size: 28, top: '90%', left: '66%', depth: 65, spin: 14, float: 6, color: 'primary' },
  { type: 'token', text: '{ }', size: 24, top: '28%', left: '54%', depth: 45, spin: 18, float: 7, color: 'accent' },
];

// Floating, spinning CSS 3D cubes, gyroscope rings and code glyphs with pointer parallax.
export function FloatingShapes() {
  return (
    <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
      {SHAPES.map((s, i) => (
        <div
          key={i}
          className={`auth-shape auth-parallax ${s.type === 'token' ? 'hidden md:block' : ''}`}
          style={{
            top: s.top,
            left: s.left,
            '--depth': s.depth,
            '--s': `${s.size}px`,
            '--c': `var(--color-${s.color})`,
            '--spin': `${s.spin}s`,
            '--float': `${s.float}s`,
            '--offset': `${-i * 1.3}s`,
          }}
        >
          <div className="auth-floater">
            {s.type === 'cube' && (
              <div className="auth-cube">
                {Array.from({ length: 6 }, (_, f) => (
                  <span key={f} />
                ))}
              </div>
            )}
            {s.type === 'ring' && <div className="auth-ring" />}
            {s.type === 'token' && <span className="auth-token">{s.text}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
