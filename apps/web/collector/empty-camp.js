const FLOWERS = [
  { x: 255, y: 478, name: 'Honeybell', color: '#ffcb57' },
  { x: 270, y: 478, name: 'Berry blush', color: '#fa8da4' },
  { x: 285, y: 478, name: 'Bluebell', color: '#aeb9ff' },
];

export function isEmptyCamp(snapshot) {
  return snapshot?.stakingStatus === 'complete' && snapshot.nativeSol === false && snapshot.mints.length === 0 && !snapshot.unverifiedMints?.length;
}

function flowers({ x, y, color }) {
  const blooms = [[-4, 1, .74], [3, 0, 1], [6, 3, .64]].map(([dx, dy, size]) =>
    `<g transform="translate(${dx} ${dy}) scale(${size})">
      <path d="M0 0Q-1-3 0-6M0-2Q-4-2-4-4Q-1-4 0-2" fill="#709e49" stroke="#487655" stroke-width=".8"/>
      <path d="M0-6c-4 .7-4.1-2.5-2-2.7-1.6-2.3 1.1-3.1 2.2-1.4 1.1-2.4 4.1-1.1 2.7 1.1C6-8.6 4.5-5.3 2-6.2 1.7-3.6-.7-3.8 0-6Z" fill="${color}" stroke="#86685a" stroke-width=".45"/>
      <circle cx="1" cy="-7.4" r="1.05" fill="#fff3a4"/></g>`).join('');
  return `<g transform="translate(${x} ${y})"><g class="camp-bloom">${blooms}</g></g>`;
}

function visitors() {
  const { x, y } = FLOWERS[1];
  return [[-10,-9,1], [9,-4,-1]].map(([dx,dy,dir], i) =>
    `<g transform="translate(${x+dx} ${y+dy}) scale(${dir} 1)">
      <g class="park-butterfly" style="--flight-time:6s;--flight-delay:-${i*3}s">
        <path class="park-butterfly-wings" style="--flight-delay:-.1s" d="M0 0C-8-7-8 1-3 .5Q-4 5 0 1Q4 5 3 .5C8 1 7-7 0 0Z" fill="#ffb365" stroke="#805438" stroke-width=".8"/>
      </g></g>`).join('');
}

export function mountEmptyCamp({ card, garden, message, button, landscape, store }) {
  let owner = null;
  let planted = 0;
  let visits = 0;
  const key = () => `zoofolio:camp-flowers:${owner}`;

  function draw() {
    garden.innerHTML = FLOWERS.slice(0, planted).map(flowers).join('') + (visits ? visitors() : '');
    if (visits) message.textContent = visits % 2 ? 'Two butterflies found your flowers!' : 'The butterflies are back for nectar!';
    else if (planted) message.textContent = `${FLOWERS[planted-1].name} bloomed · ${planted} of ${FLOWERS.length}`;
    else message.textContent = 'Your wallet is empty. Grow a little garden.';
    button.textContent = planted < FLOWERS.length ? 'Plant a seed' : 'Call butterflies';
  }

  button.addEventListener('click', () => {
    if (!owner) return;
    if (planted < FLOWERS.length) {
      planted++;
      try { store.setItem(key(), String(planted)); } catch { /* Garden still works in memory. */ }
    } else visits++;
    draw();
  });

  return { show(nextOwner, active) {
    card.hidden = !active;
    const next = active ? nextOwner : null;
    if (next === owner) return;
    owner = next;
    garden.innerHTML = '';
    landscape.setCamp(active);
    if (!active) return;
    visits = 0;
    planted = 0;
    try {
      const saved = Number(store.getItem(key()));
      if (Number.isInteger(saved) && saved > 0) planted = Math.min(saved, FLOWERS.length);
    } catch { /* Device storage may be unavailable. */ }
    draw();
  } };
}
