// The tag shares the projected foot position, but stays upright and full size
// when a visitor turns, hops or walks into the distance.
export function mountGuestTags(clearing, actors) {
  const entry = clearing.closest('#park-entry');
  const tag = clearing.querySelector('.entry-tag');
  let selected, timer, stage;
  let width, height;

  function dismiss() {
    if (!selected) return;
    clearTimeout(timer);
    selected.guest.setAttribute('aria-pressed', 'false');
    selected = null;
    tag.hidden = true;
  }

  function position() {
    if (!selected) return;
    const { x } = selected.foot;
    const left = Math.max(8, Math.min(x - width / 2, stage.width - width - 8));
    // Follow the visitor horizontally, using the clear space above the
    // rearmost lane so even the longest name never hides a neighbour.
    let sky = stage.height;
    for (const { foot, size } of actors) sky = Math.min(sky, foot.y - size * foot.scale);
    tag.style.transform = `translate(${left.toFixed(2)}px, ${Math.max(0, sky - height - 8).toFixed(2)}px)`;
  }

  function resize(rect) {
    stage = rect;
    for (const actor of actors) actor.size = actor.guest.offsetWidth;
    if (!selected) return;
    width = tag.offsetWidth;
    height = tag.offsetHeight;
    position();
  }

  function activate(event, target) {
    if (clearing.inert || !stage || !target.foot) return;
    // A front sprite's transparent padding can overlap one behind it.
    // Resolve pointer clicks by the nearest body. Keyboard activation is exact.
    if (event.detail > 0) {
      const x = event.clientX - (stage.left ?? 0);
      const y = event.clientY - (stage.top ?? 0);
      let closest = Infinity;
      for (const actor of actors) {
        const { foot, size } = actor;
        const distance = Math.hypot(x - foot.x, y - (foot.y - size * foot.scale * .375));
        if (distance < closest) {
          target = actor;
          closest = distance;
        }
      }
    }
    const previous = selected;
    dismiss();
    if (previous === target) return;
    selected = target;
    const { guest, title, ticker } = target;
    guest.setAttribute('aria-pressed', 'true');
    tag.querySelector('img').src = guest.querySelector('.entry-portrait').src;
    tag.querySelector('strong').textContent = title;
    tag.querySelector('span').textContent = ticker;
    tag.hidden = false;
    resize(stage);
    timer = setTimeout(dismiss, 4000);
  }

  for (const actor of actors) {
    const { guest } = actor;
    const { name, symbol } = guest.dataset;
    const same = name.toUpperCase() === symbol;
    actor.title = same ? symbol : name;
    actor.ticker = same ? '' : symbol;
    guest.setAttribute('aria-label', same ? symbol : `${name} (${symbol})`);
    guest.setAttribute('aria-pressed', 'false');
    guest.addEventListener('click', event => activate(event, actor));
  }

  entry.addEventListener('click', event => {
    if (!event.target.closest('[data-guest]')) dismiss();
  });
  entry.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismiss();
  });
  return {
    dismiss, resize, position,
    enable(value) {
      clearing.inert = !value;
      if (!value) dismiss();
    },
  };
}
