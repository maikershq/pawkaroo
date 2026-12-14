// Sculpt a display copy. The stored anatomy, its discovery signature and
// inherited traits continue to describe the same animal after an art change.
const sculpts = new WeakMap();
const limbRoles = new Set(['arm', 'wing', 'leg', 'paw', 'ear', 'ear-inner', 'flipper', 'fin', 'tail']);
const familiarHeads = {
  spectre: 1.22, shelled: 1.27, quadruped: 1.16, waddle: 1.07, wader: 1.16, swimmer: 1.06,
};

// Many of the original designs use a flat pair of separate shoes. Round
// their soles and extend the ankle into the torso, keeping the contact plane.
function fitFeet(form, torso) {
  const [x, y, z] = form.at;
  const [width, height, depth] = form.scale;
  const sole = Math.max(0, y - height);
  const hip = torso.at[1] - torso.scale[1] * .59;
  const rise = Math.max(height, (hip - sole) / 2, .108);
  form.at = [x * .83, sole + rise, z * .72];
  form.scale = [Math.max(width * 1.17, .097), rise, Math.max(depth * 1.12, .12)];
}

function sculpt(sheet) {
  const { face, forms } = sheet;
  const head = forms.find(form => form.name === face.on);
  if (!head?.at || !head.scale) return sheet;
  const torso = forms.find(form => form.role === 'torso' && form.kind === 'blob');
  const catalogue = !sheet.visualIdentity && torso;
  const groups = { ...sheet.groups };
  const eyes = face.eyes ?? {};
  const aquatic = sheet.medium === 'water' || sheet.plan === 'swimmer';
  const toy = sheet.visualIdentity ? 1.06 : familiarHeads[sheet.plan] ?? 1.12;
  const factor = Math.min(toy, 1 + Math.max(0, .455 - head.scale[0]) * 1.25);
  const scale = [factor, 1 + .82 * (factor - 1), 1 + .53 * (factor - 1)];
  const attached = form => form.group === head.group || sheet.groups[form.group]?.pivot === head.group;
  const resize = point => point.map((v, i) => v * scale[i]);
  const aroundHead = point => point.map((v, i) => head.at[i] + (v - head.at[i]) * scale[i]);
  const moulds = forms.map(form => {
    // Keep ears, crests and muzzles on their original sockets. Never
    // displace the foot of a neck or a tail anchored on the body.
    const rides = attached(form) && form.role !== 'neck' && form.role !== 'tail';
    const next = { ...form };
    if (rides && form.kind === 'blob') {
      next.at = aroundHead(form.at);
      next.scale = resize(form.scale);
      if (form.regions) next.regions = form.regions.map(r => ({ ...r, at: resize(r.at), radii: resize(r.radii) }));
    }
    if (form.kind === 'tube') {
      if (rides) next.points = form.points.map(aroundHead);
      const limb = limbRoles.has(form.role);
      const volume = limb ? (form.role === 'leg' ? 1.28 : 1.15) : rides ? 1.05 : 1;
      const [a, b] = form.radius;
      next.radius = [a * volume, b * volume];
      if (limb) {
        next.radius[1] = Math.max(next.radius[1], a * (form.role === 'ear' ? .34 : .54));
        next.cap = form.cap ?? .23;
      }
      if (catalogue && form.role === 'leg' && form.points[0][1] > form.points.at(-1)[1]) {
        const [x, y, z] = form.points[0];
        next.points = [[x * .8, y + .09, z * .7], ...next.points.slice(1)];
        next.radius = [Math.max(.09, next.radius[0]), Math.max(.075, next.radius[1])];
        next.cap = .31;
      }
    }
    if (catalogue && form.mirror && form.kind === 'blob' && form.at[1] < .16 &&
        (form.role === 'leg' || form.role === 'paw') && sheet.plan !== 'waddle') {
      fitFeet(next, torso);
      if (form.group === torso.group) {
        groups.boots = { pivot: torso.group };
        next.group = 'boots';
      }
    }
    // Surface paint stays visible on convex bellies, including under a
    // bouncing head. Preserve the authored colour, width and emblem shape.
    if (catalogue && form.role === 'belly' && form.kind === 'blob' && form.at[0] === 0 && form.at[2] > .12 &&
        form.scale[2] < .2 && form.group === torso.group) {
      const { at, scale: [w, h] } = form;
      const front = torso.at[2] + torso.scale[2];
      // Separate applique keeps its edge clean where the limbs touch it.
      groups.bib = { pivot: torso.group };
      next.group = 'bib';
      next.at = [at[0], at[1], front - .06];
      next.scale = [w * .9, h * .9, Math.min(.13, Math.max(.095, form.scale[2]))];
    }
    if (sheet.id === 'pyth-network' && form.name === 'hood') {
      // Frame the eyes instead of swallowing them when the cobra nods.
      next.at = [0, 1.15, -.025];
      next.scale = [.39, .273, .20];
    }
    if (sheet.id === 'global-dollar' && form === head) next.at = [0, .98, .206];
    return next;
  });
  if (catalogue) {
    // Straps, zips and thin inlays otherwise disappear inside rounded bodies.
    const accents = moulds.find(form => form.role === 'belly' && form.kind === 'tube');
    if (accents && accents.points.every(([, , z]) => z > 0)) {
      const body = moulds.find(form => form.name === torso.name);
      const [x, y] = body.at;
      const [width, , depth] = body.scale;
      const mid = accents.points[Math.floor(accents.points.length / 2)];
      const span = Math.max(...accents.points.map(p => Math.abs(p[0] - x)));
      body.regions = [...(body.regions ?? []), {
        at: [0, mid[1] - y, depth], radii: [Math.min(span, width * .88), accents.radius[0] * 1.35, depth * .62],
        paint: accents.paint,
      }];
    }
    // Four-legged animals need rear contacts too, including in profile.
    const legs = moulds.filter(part => part.mirror && (part.role === 'leg' || part.role === 'paw'));
    if (legs.length === 1 && (sheet.plan === 'quadruped' || sheet.id === 'pax-gold')) {
      const front = legs[0];
      const back = ([x, y, z]) => [x * .94, y, -Math.max(.15, z * .92)];
      const rear = { ...front, name: front.name + '.hind' };
      if (front.kind === 'blob') rear.at = back(front.at);
      if (front.kind === 'tube') rear.points = front.points.map(back);
      moulds.push(rear);
    }
  }
  const lateral = Math.max(.375, Math.min(.51, eyes.lateral ?? .39));
  const vertical = Math.min(.235, Math.max(aquatic ? .105 : .128, eyes.vertical ?? .15));
  return {
    ...sheet, finish: 'vinyl', forms: moulds, groups,
    face: {
      ...face,
      eyes: { ...eyes, lateral, vertical, ratio: 1.065, scale: Math.max(1.09, Math.min(1.26, eyes.scale ?? 1.14)) },
      blush: { lateral: Math.max(lateral + .236, .655), vertical: vertical - .269, scale: face.blush?.scale ?? 1 },
    },
  };
}

export function vinylSheet(sheet) {
  if (!sheet?.face || sheet.finish === 'vinyl') return sheet;
  // Keep the worker warm-up and the live renderer on one object, even for
  // discovered creatures whose colours can update in place.
  const key = JSON.stringify(sheet);
  const cached = sculpts.get(sheet);
  if (cached?.key === key) return cached.value;
  const value = sculpt(sheet);
  sculpts.set(sheet, { key, value });
  return value;
}
