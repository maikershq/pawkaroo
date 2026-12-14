const HEALTH_COLOURS = {
  thriving: '#4ec9a0',
  healthy: '#7bc96f',
  strained: '#e6c15a',
  sickly: '#e08a4a',
  failing: '#d7564f',
};

const BODY_SHAPES = {
  orb: (r) => `<circle cx="100" cy="104" r="${r}" />`,
  spike: (r) => {
    const points = [];
    for (let index = 0; index < 12; index += 1) {
      const angle = (Math.PI * 2 * index) / 12;
      const radius = index % 2 === 0 ? r * 1.15 : r * 0.72;
      points.push(`${(100 + Math.cos(angle) * radius).toFixed(1)},${(104 + Math.sin(angle) * radius).toFixed(1)}`);
    }
    return `<polygon points="${points.join(' ')}" />`;
  },
  block: (r) => `<rect x="${100 - r}" y="${104 - r}" width="${r * 2}" height="${r * 2}" rx="${r * 0.28}" />`,
  pillar: (r) => `<rect x="${100 - r * 0.72}" y="${104 - r * 1.15}" width="${r * 1.44}" height="${r * 2.3}" rx="${r * 0.5}" />`,
  hex: (r) => {
    const points = [];
    for (let index = 0; index < 6; index += 1) {
      const angle = (Math.PI / 3) * index - Math.PI / 2;
      points.push(`${(100 + Math.cos(angle) * r).toFixed(1)},${(104 + Math.sin(angle) * r).toFixed(1)}`);
    }
    return `<polygon points="${points.join(' ')}" />`;
  },
  arch: (r) => `<path d="M${100 - r} 140 L${100 - r} ${104 - r * 0.2} A${r} ${r} 0 0 1 ${100 + r} ${104 - r * 0.2} L${100 + r} 140 Z" />`,
};

const escape = (value) => String(value).replace(/[&<>"]/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
}[character]));

/**
 * Draw the familiar. Pure string output: the same traits always produce the
 * same creature, so a genome hash and a picture agree.
 */
export function buildCreatureSvg(traits, snapshot) {
  const radius = 26 + traits.size * 16;
  const body = (BODY_SHAPES[traits.body] ?? BODY_SHAPES.orb)(radius);
  const eyeOffset = radius * 0.32;
  const eyeHeight = 4 + (1 - traits.feral) * 9;
  const eyeWidth = 5 + traits.feral * 3;
  const rings = Array.from({ length: traits.wisdom }, (_, index) => {
    const ringRadius = radius + 12 + index * 7;
    return `<circle class="aura" cx="100" cy="104" r="${ringRadius}" opacity="${(0.22 - index * 0.03).toFixed(2)}" />`;
  }).join('');
  const hue = traits.hue;
  const primary = `hsl(${hue} 62% 56%)`;
  const shadow = `hsl(${(hue + 26) % 360} 58% 34%)`;
  const stripe = traits.patternSeed % 3 === 0
    ? `<circle cx="100" cy="${104 - radius * 0.55}" r="${radius * 0.26}" fill="${shadow}" opacity="0.28" />`
    : traits.patternSeed % 3 === 1
      ? `<rect x="${100 - radius * 0.7}" y="${104 + radius * 0.15}" width="${radius * 1.4}" height="${radius * 0.16}" fill="${shadow}" opacity="0.3" rx="3" />`
      : `<ellipse cx="100" cy="${104 + radius * 0.45}" rx="${radius * 0.45}" ry="${radius * 0.16}" fill="${shadow}" opacity="0.26" />`;

  return `<svg viewBox="0 0 200 200" role="img" aria-label="${escape(snapshot.name)} familiar" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="sky-${traits.patternSeed}" cx="50%" cy="30%" r="70%">
      <stop offset="0%" stop-color="hsl(${hue} 30% 22%)" />
      <stop offset="100%" stop-color="hsl(${(hue + 200) % 360} 28% 10%)" />
    </radialGradient>
    <linearGradient id="body-${traits.patternSeed}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${primary}" />
      <stop offset="100%" stop-color="${shadow}" />
    </linearGradient>
  </defs>
  <rect width="200" height="200" rx="18" fill="url(#sky-${traits.patternSeed})" />
  <ellipse cx="100" cy="176" rx="${radius * 1.5}" ry="10" fill="#000" opacity="0.28" />
  ${rings}
  <g fill="url(#body-${traits.patternSeed})" opacity="${traits.opacity}">${body}</g>
  ${stripe}
  <g fill="#0b1015">
    <ellipse cx="${100 - eyeOffset}" cy="100" rx="${eyeWidth}" ry="${eyeHeight}" />
    <ellipse cx="${100 + eyeOffset}" cy="100" rx="${eyeWidth}" ry="${eyeHeight}" />
  </g>
  <circle cx="176" cy="24" r="7" fill="${HEALTH_COLOURS[traits.health] ?? '#888'}" />
  <text x="12" y="188" font-family="ui-monospace, monospace" font-size="11" fill="#dfe8ef" opacity="0.85">${escape(snapshot.symbol)}</text>
</svg>`;
}
