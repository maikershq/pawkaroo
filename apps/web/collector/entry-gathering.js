import { sampleGatheringPose } from './gathering-motion.js';
import { createGatheringGround, projectGatheringFoot } from './gathering-ground.js';
import { mountGuestTags } from './entry-tags.js';

// The firefly and six visitors share one clock, including across wallet handoff.
export function mountGathering(clearing) {
  const page = clearing.ownerDocument;
  const view = page.defaultView;
  const reduced = view.matchMedia('(prefers-reduced-motion: reduce)');
  const firefly = clearing.querySelector('.entry-firefly-flight');
  const backdrop = clearing.parentElement.querySelector('.entry-backdrop');
  const actors = Array.from(clearing.querySelectorAll('[data-guest]'), guest => {
    const puppet = guest.querySelector('.entry-puppet');
    const strip = puppet.querySelector('.entry-stride');
    const showStrip = () => {
      if (strip.naturalWidth === strip.naturalHeight * 4 && strip.naturalHeight > 0) {
        puppet.classList.add('has-steps');
      }
    };
    if (strip.complete) showStrip();
    else strip.addEventListener('load', showStrip, { once: true });
    return { guest, role: guest.dataset.guest, puppet, strip, frame: -1 };
  });
  const tags = mountGuestTags(clearing, actors);
  let visible = false;
  let clock;
  let request = 0;
  let lastTime = -Infinity;

  let ground;
  function draw(seconds, walking) {
    if (!ground?.visible) return;
    for (const actor of actors) {
      const pose = sampleGatheringPose(actor.role, seconds);
      actor.foot = projectGatheringFoot(ground, actor.role, pose);
      const { x, y, scale } = actor.foot;
      actor.guest.style.transform = `translate(calc(${x.toFixed(2)}px - 50%), calc(${y.toFixed(2)}px - 87.5%)) scale(${scale.toFixed(3)})`;
      const depth = String(Math.round(y));
      if (actor.guest.style.zIndex !== depth) actor.guest.style.zIndex = depth;
      if (actor.role === 'hopper') actor.guest.style.setProperty('--airborne', walking ? pose.airborne.toFixed(2) : '0');
      if (!walking) {
        actor.puppet.style.transform = `scaleX(${pose.facing})`;
        actor.strip.style.removeProperty('transform');
        actor.frame = -1;
        continue;
      }
      actor.puppet.style.transform = `translateY(${(-pose.lift).toFixed(2)}%) rotate(${pose.lean.toFixed(2)}deg) scale(${(pose.facing * pose.scaleX).toFixed(3)}, ${pose.scaleY.toFixed(3)})`;
      if (actor.frame !== pose.frame) {
        actor.strip.style.transform = `translateX(${-25 * pose.frame}%)`;
        actor.frame = pose.frame;
      }
    }
    tags.position();
  }

  // The backdrop is fixed. A text-size change or scroll can move the stage
  // independently of the painting. Read geometry only when the layout changes.
  function measure() {
    if (!visible || page.hidden) return;
    const stage = clearing.getBoundingClientRect();
    if (!stage.width || !stage.height) return;
    ground = createGatheringGround(stage, backdrop.getBoundingClientRect(), view.getComputedStyle(backdrop).objectPosition);
    clearing.classList.add('is-grounded');
    clearing.classList.toggle('no-visible-ground', !ground.visible);
    const walking = !!clock && !reduced.matches;
    draw(walking ? (clock.currentTime ?? 0) / 1000 : 0, walking);
    tags.resize(stage);
  }
  if (view.ResizeObserver) {
    const observer = new view.ResizeObserver(measure);
    observer.observe(clearing);
    observer.observe(backdrop);
  } else {
    view.addEventListener('resize', measure);
  }
  clearing.closest?.('#park-entry')?.addEventListener('scroll', measure, { passive: true });

  function tick() {
    // Limit sprite updates to 30 poses/sec even on high-refresh phones.
    const ms = clock.currentTime ?? 0;
    if (ms < lastTime || ms - lastTime >= 1000 / 30 - .5) {
      draw(ms / 1000, true);
      lastTime = ms;
    }
    request = view.requestAnimationFrame(tick);
  }

  function sync() {
    if (request) view.cancelAnimationFrame(request);
    request = 0;
    if (!visible || page.hidden) {
      tags.dismiss();
      clearing.classList.toggle('is-playing', false);
      clock?.pause();
      return;
    }
    clock?.pause();
    clock = reduced.matches ? null : firefly.getAnimations?.()[0];
    clearing.classList.toggle('is-playing', !!clock);
    measure();
    if (!clock) return;
    clock.play();
    lastTime = -Infinity;
    tick();
  }

  reduced.addEventListener('change', sync);
  page.addEventListener('visibilitychange', sync);
  return {
    setVisible(value, interactive = false) {
      tags.enable(value && interactive);
      // Refresh hit areas before the next tap if the wallet message wrapped.
      if (visible === value) return measure();
      visible = value;
      sync();
    },
  };
}
