/**
 * The sealed-offspring pack. It floats over the dimmed habitat and leans with
 * the finger or the phone; a swipe along the top strip tears it, light leaks
 * out of the cut, then the strip flies off, the pack drops away and the
 * habitat opens through a widening ring while confetti falls. The child
 * is already decided before the pack shows: this is ceremony, not chance.
 */
import { TEAR_COMMIT, confettiPlan, sparklePlan, tearProgress, tiltFrom } from './booster-plan.js';
import { bitSvg, crestSvg } from './crests.js';
import { displayText, escapeHtml, icon } from './type.js';
import { heading } from './views.js';

const REVEAL_AT_MS = 560;
const DONE_AT_MS = 2000;
const AUTO_TEAR_MS = 260;
const TAP_MS = 350;
const TAP_PX = 10;
const IDLE_AFTER_MS = 1800;

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const buzz = (pattern) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // No vibration motor or no permission: the pack still opens.
  }
};

/** A parent: its habitat still with its crest in the corner, or the crest alone, large. */
function artHtml(parent) {
  const fallback = parent.crest ? crestSvg(parent.crest, { scale: 6, className: `mood-${parent.crest.mood}` }) : icon(parent.biome, { scale: 6 });
  const picture = parent.still ? `<img src="${escapeHtml(parent.still)}" alt="" width="72" height="72">` : fallback;
  const crest = parent.still && parent.crest ? crestSvg(parent.crest, { scale: 2, className: `crest-badge mood-${parent.crest.mood}` }) : '';
  const frame = parent.crest ? ` style="--crest:${escapeHtml(parent.crest.primary)}"` : '';
  return `<span class="bst-parent"${frame}>${picture}${crest}</span>`;
}

export function boosterHtml({ parents, art = [], sparks = [] }) {
  const glints = sparks
    .map((spark) => `<i class="bst-glint" style="left:${spark.x}%;top:${spark.y}%;animation-delay:${spark.delay}ms">${icon('spark', { scale: spark.scale })}</i>`)
    .join('');
  return `
    <div class="bst-iris" aria-hidden="true"></div>
    <div class="bst-rays" aria-hidden="true"></div>
    <div class="bst-halo" aria-hidden="true"></div>
    <div class="bst-glints" aria-hidden="true">${glints}</div>
    <div class="bst-float">
      <div class="bst-pack">
        <div class="bst-flap"><span class="bst-chevrons" aria-hidden="true"></span></div>
        <div class="bst-leak" aria-hidden="true"></div>
        <div class="bst-face">
          ${displayText('GEN 2', { scale: 2, className: 'bst-gen' })}
          <div class="bst-art">${art.map(artHtml).join(`<span class="bst-x">${icon('breed', { scale: 3 })}</span>`)}</div>
          ${heading(parents.join(' × '), { scale: 3, max: 210 })}
        </div>
        <div class="bst-sheen" aria-hidden="true"></div>
      </div>
      <div class="bst-shadow" aria-hidden="true"></div>
    </div>
    <div class="bst-bits" aria-hidden="true"></div>
    <div class="bst-flash" aria-hidden="true"></div>
    <p class="bst-hint">${displayText('Swipe to open', { scale: 2 })}</p>`;
}

/**
 * Mount the pack in `root`. `palette` is six CSS colours for the confetti;
 * `onReveal` runs while the habitat opens (the page shows its details then);
 * the overlay removes itself when the motion ends.
 */
export function mountBooster(root, { parents, art, genome, palette, tone = 'muted', onReveal }) {
  const still = reduced();
  root.className = `seal booster tone-${tone}`;
  root.innerHTML = boosterHtml({ parents, art, sparks: sparklePlan(genome, 7, 0x1d) });
  root.hidden = false;
  art.forEach((parent, index) => {
    if (!parent.crest) return;
    root.style.setProperty(index ? '--pb' : '--pa', parent.crest.primary);
    root.style.setProperty(index ? '--pat-b' : '--pat-a', `var(--pat-${parent.crest.pattern})`);
  });
  const familiar = root.closest('.familiar');
  const pack = root.querySelector('.bst-pack');
  let phase = 'idle';
  let drag = null;
  let lastInput = -Infinity;
  let base = null;
  let target = { x: 0.5, y: 0.5 };
  let lean = { x: 0.5, y: 0.5 };
  let frame = 0;
  const timers = [];

  const setTear = (progress, dir) => {
    root.style.setProperty('--tear', String(progress));
    root.style.setProperty('--dir', String(dir));
    root.classList.toggle('from-right', dir < 0);
  };

  const loop = (now) => {
    if (phase !== 'idle' && phase !== 'auto') return;
    if (now - lastInput > IDLE_AFTER_MS) {
      target = { x: 0.5 + 0.2 * Math.sin(now / 1500), y: 0.5 + 0.12 * Math.cos(now / 2100) };
    }
    lean = { x: lean.x + (target.x - lean.x) * 0.12, y: lean.y + (target.y - lean.y) * 0.12 };
    const { rx, ry, sheen } = tiltFrom(lean);
    pack.style.setProperty('--rx', `${rx}deg`);
    pack.style.setProperty('--ry', `${ry}deg`);
    pack.style.setProperty('--sheen', `${sheen}%`);
    frame = requestAnimationFrame(loop);
  };

  const onOrient = (event) => {
    if (event.gamma == null || event.beta == null) return;
    base ??= event.beta;
    lastInput = performance.now();
    target = { x: 0.5 + Math.max(-0.5, Math.min(0.5, event.gamma / 50)), y: 0.5 + Math.max(-0.5, Math.min(0.5, (event.beta - base) / 50)) };
  };

  const onHover = (event) => {
    if (drag || event.pointerType === 'touch') return;
    const box = root.getBoundingClientRect();
    lastInput = performance.now();
    target = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
  };

  function spawn() {
    // Two bits in three take a parent's shape (bones for a dog, coins for a
    // stablecoin) in that parent's colours; the rest are plain paper bits.
    const bits = confettiPlan(genome, 30)
      .map((bit, index) => {
        const motion = `--dx:${bit.dx}px;--dy:${bit.dy}px;--rot:${bit.rot}deg;animation-duration:${bit.duration}ms;animation-delay:${bit.delay}ms`;
        const parent = art[index % 2]?.crest;
        if (parent && index % 3 !== 2) {
          return `<i class="shaped" style="left:${bit.x}%;${motion}">${bitSvg(parent.bit, bit.colour % 2 ? parent.secondary : parent.primary, 2)}</i>`;
        }
        return `<i style="left:${bit.x}%;width:${bit.w * 2}px;height:${bit.h * 2}px;background:${palette[bit.colour]};${motion}"></i>`;
      })
      .join('');
    root.querySelector('.bst-bits').innerHTML = bits;
    const sparks = sparklePlan(genome, 14)
      .map((spark) => `<i class="bst-spark" style="left:${spark.x}%;top:${spark.y}%;animation-delay:${600 + spark.delay}ms">${icon('spark', { scale: spark.scale })}</i>`)
      .join('');
    root.querySelector('.bst-glints').innerHTML = sparks;
  }

  function finish() {
    destroy();
    familiar?.classList.remove('blooming');
  }

  function open(dir = 1) {
    if (phase !== 'idle' && phase !== 'auto') return;
    phase = 'open';
    cancelAnimationFrame(frame);
    if (still) {
      onReveal?.();
      return finish();
    }
    setTear(1, dir);
    spawn();
    buzz([12, 50, 24]);
    root.classList.add('is-open');
    familiar?.classList.add('blooming');
    timers.push(setTimeout(() => onReveal?.(), REVEAL_AT_MS));
    timers.push(setTimeout(finish, DONE_AT_MS));
  }

  function autoTear(dir = 1) {
    if (phase !== 'idle') return;
    if (still) return open(dir);
    phase = 'auto';
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / AUTO_TEAR_MS);
      setTear(t * t, dir);
      if (t < 1) requestAnimationFrame(step);
      else open(dir);
    };
    requestAnimationFrame(step);
  }

  const onDown = (event) => {
    if (phase !== 'idle') return;
    drag = { x: event.clientX, y: event.clientY, t: performance.now(), progress: 0, dir: 1, buzzed: false };
    pack.setPointerCapture?.(event.pointerId);
    root.classList.add('is-tearing');
  };
  const onMove = (event) => {
    if (!drag) return onHover(event);
    const { progress, dir } = tearProgress(event.clientX - drag.x, pack.offsetWidth);
    drag.progress = progress;
    drag.dir = dir;
    setTear(progress, dir);
    if (progress >= TEAR_COMMIT && !drag.buzzed) {
      drag.buzzed = true;
      buzz(8);
    }
    if (progress >= 1) onUp(event);
  };
  const onUp = (event) => {
    if (!drag) return;
    const moved = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    const tapped = moved < TAP_PX && performance.now() - drag.t < TAP_MS;
    const { progress, dir } = drag;
    drag = null;
    root.classList.remove('is-tearing');
    if (progress >= TEAR_COMMIT) open(dir);
    else if (tapped) autoTear(1);
    else setTear(0, dir);
  };
  const onCancel = () => {
    drag = null;
    root.classList.remove('is-tearing');
    if (phase === 'idle') setTear(0, 1);
  };
  const onKey = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    autoTear(1);
  };

  pack.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onCancel);
  root.addEventListener('keydown', onKey);
  if (!still) {
    window.addEventListener('deviceorientation', onOrient);
    frame = requestAnimationFrame(loop);
  }
  setTear(0, 1);

  function destroy() {
    phase = 'done';
    cancelAnimationFrame(frame);
    timers.forEach(clearTimeout);
    window.removeEventListener('deviceorientation', onOrient);
    pack.removeEventListener('pointerdown', onDown);
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerup', onUp);
    root.removeEventListener('pointercancel', onCancel);
    root.removeEventListener('keydown', onKey);
    root.hidden = true;
    root.innerHTML = '';
    root.className = 'seal';
    root.removeAttribute('style');
  }

  return { open: () => autoTear(1), destroy };
}

/** Count a number up from zero, as the grade lands. */
export function countUp(node, { scale = 5, ms = 700 } = {}) {
  const goal = Number(node?.dataset.count);
  if (!node || !Number.isFinite(goal) || reduced()) return;
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms);
    node.innerHTML = displayText(String(Math.round(goal * (1 - (1 - t) ** 3))), { scale });
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
