// Paint belongs to the surface. Geometry belongs to the same parent as the
// feature it follows, so the marks travel with the rig in every pose.
const scaled = (values, scale) => values.map((value, axis) => value * scale[axis]);
const point = (host, offset) => scaled(offset, host.scale).map((value, axis) => host.at[axis] + value);
const patch = (host, at, size, paint, mirror = true) => {
  host.regions ??= [];
  host.regions.push({ at: scaled(at, host.scale), radii: scaled(size, host.scale), paint, mirror });
};

const roundedCorners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1]
  .map((z) => ({ at: [x, y, z], width: .66, height: .20 }))));

function coat({ species, motif }, head, body) {
  switch (species) {
    case 'dragon': case 'dinosaur': case 'lizard': case 'turtle':
      // Offset rows of broad scutes. Each is a paint region on the existing mesh.
      for (const [y, z] of [[.28, .36], [.49, -.09], [.22, -.53]]) {
        patch(body, [.86, y, z], [.28, .23, .21], 'accent');
      }
      patch(head, [.79, .30, .47], [.26, .19, .23], 'accent');
      break;
    case 'fish': case 'whale': case 'seal': case 'axolotl': case 'otter': case 'shark':
      patch(body, [.79, .10, -.23], [.49, .85, .115], 'accent');
      patch(body, [.72, .12, -.51], [.42, .71, .072], 'belly');
      patch(head, [.82, .26, .40], [.16, .15, .26], 'accent');
      break;
    case 'robot': case 'coin': case 'ghost':
      patch(body, [0, .13, .93], [.70, .31, .29], 'detail', false);
      patch(body, [.41, .15, .91], [.14, .14, .23], 'accent');
      patch(head, [0, .23, .92], [.92, .58, .38], 'detail', false);
      break;
    case 'bird': case 'owl': case 'duck': case 'penguin': case 'chick': case 'parrot':
      patch(body, [.59, .08, .68], [.26, .60, .40], 'accent');
      patch(head, [.85, .11, -.05], [.36, .14, .67], 'accent');
      break;
    case 'dog': case 'fox': case 'cat': case 'raccoon':
      patch(body, [.89, .04, -.46], [.36, .64, .25], motif === 'bonk-fan' ? 'belly' : 'detail');
      patch(body, [.93, .12, .02], [.22, .27, .14], 'accent');
      if (species === 'raccoon') patch(head, [.48, .13, .63], [.62, .31, .47], 'ink');
      else patch(head, [.67, .42, .53], [.22, .14, .34], 'belly');
      break;
    default:
      patch(body, [.83, .20, .41], [.34, .29, .29], 'accent');
      patch(body, [.90, .10, -.15], [.22, .19, .18], 'belly');
      patch(head, [.78, .35, .39], [.25, .16, .31], 'accent');
  }
}

// A large species-specific feature reads even when the resident is only a few
// dozen pixels tall. Returning true replaces the standard crest with the motif
// itself sculpted into the animal. Never match these features by ticker.
export function addIdentityTraits(identity, head, body, forms) {
  const { species, motif } = identity;
  const rounded = { bumps: roundedCorners };
  const pair = { mirror: true };
  const remove = (...roles) => {
    for (let i = forms.length - 1; i >= 0; i--) {
      if (roles.includes(forms[i].role)) forms.splice(i, 1);
    }
  };
  const group = host => host === head ? 'details' : 'shell';
  const volume = (host, name, role, at, scale, paint, extra) => forms.push({
    name, role, group: group(host), kind: 'blob', at: point(host, at),
    scale: scaled(scale, host.scale), paint, ...extra,
  });
  const sweep = (host, name, role, path, radius, paint, extra) => forms.push({
    name, role, group: group(host), kind: 'tube', points: path.map(offset => point(host, offset)), radius, paint, ...extra,
  });
  coat(identity, head, body);

  if (species === 'owl') {
    // Keep the facial discs on the skin beneath the eye and eyelid rig.
    remove('owl.mask');
    patch(head, [.46, .10, .77], [.51, .65, .43], 'belly');
  } else if (species === 'cat' && motif === 'butter') {
    // The loaf pose lowers the head after the original ears and whiskers were
    // built in model space. Carry those roots down with the face.
    for (const form of forms) {
      if (form.group !== 'details') continue;
      for (const anchor of form.points ?? [form.at]) anchor[1] -= .10;
    }
  } else if (species === 'dog' && motif === 'bow') {
    remove('ear', 'ear-inner', 'stub-tail');
    volume(head, 'ear.poodle', 'ear', [.86, -.03, -.09], [.44, .75, .53], 'detail', pair);
    volume(head, 'ear.puff', 'ear', [.94, -.48, .07], [.45, .45, .46], 'accent', pair);
    sweep(body, 'tail.poodle', 'tail', [[0, .28, -.70], [-.30, .60, -1.32], [-.20, 1.17, -1.32]], [.065, .038], 'body');
    volume(body, 'tail.pom', 'pom-tail', [-.20, 1.17, -1.32], [.41, .45, .25], 'accent');
  } else if (species === 'dog' && motif === 'cape') {
    sweep(body, 'cape.mantle', motif, [[0, .85, .33], [0, 1.48, -.44], [0, .99, -1.06], [0, 1.28, -1.49]],
      [.21, .29], 'accent', { aspect: [1.50, .28] });
    sweep(body, 'cape.edge', motif, [[.56, .78, .31], [.91, 1.14, -.48], [1.17, 1.11, -1.44]], [.06, .038], 'belly', pair);
    return true;
  } else if (species === 'dragon' && motif === 'diamond') {
    sweep(body, 'diamond.spire', motif, [[.44, .53, 0], [.98, .94, -.44], [1.26, 1.68, -.94]],
      [.171, .013], 'accent', { ...pair, aspect: [.72, 1.23] });
    sweep(body, 'diamond.facet', motif, [[.50, .52, -.29], [1.08, .71, -.81], [1.37, 1.01, -1.21]],
      [.13, .012], 'belly', pair);
    return true;
  } else if (species === 'dragon' && motif === 'flame') {
    sweep(head, 'whisker.flame', 'whisker', [[.66, -.36, .68], [1.31, -.62, .94], [1.7, -.16, .8], [1.35, .47, .58]],
      [.039, .012], 'accent', pair);
    sweep(body, 'flame.tail', motif, [[0, .21, -.75], [-1.6, .29, -1.20], [-.64, 1.03, -1.83], [-1.22, 1.46, -1.64]],
      [.15, .028], 'accent', { aspect: [.74, 1.3] });
    return true;
  } else if (species === 'ghost') {
    if (motif === 'cassette') {
      sweep(body, 'tape.loop', 'tail', [[-.64, -.4, -.22], [-2.46, .06, -.9], [-1.18, 1.12, -1.32], [-1.16, .07, -1.09]],
        [.045, .032], 'accent', { aspect: [1.65, .56] });
    } else {
      volume(body, 'pixel.fringe', 'fringe', [.65, -.59, -.37], [.26, .40, .41], 'accent', { ...pair, ...rounded });
      volume(body, 'pixel.center', 'fringe', [0, -.77, -.45], [.27, .35, .53], 'detail', rounded);
    }
  } else if (species === 'robot') {
    head.bumps = roundedCorners;
    if (motif === 'antenna') {
      sweep(head, 'antenna.twin', motif, [[.5, .76, -.20], [.89, 1.90, -.37]], [.057, .025], 'accent', pair);
      volume(head, 'antenna.bulb', motif, [.89, 1.90, -.37], [.18, .24, .24], 'accent', pair);
      return true;
    }
    if (motif === 'screen') {
      volume(head, 'screen.bezel', motif, [0, .05, -.13], [1.11, 1.15, .85], 'accent', rounded);
      for (const [index, x] of [-.50, 0, .50].entries()) {
        volume(body, 'key.' + index, 'button', [x, .11, .96 - .42 * x * x], [.17, .15, .16], index === 1 ? 'belly' : 'accent');
      }
      return true;
    }
    if (motif === 'badge') {
      sweep(head, 'badge.wings', 'panel', [[.89, -.03, -.14], [1.46, .41, -.50], [1.44, 1.09, -.61]],
        [.112, .029], 'accent', { ...pair, aspect: [.68, 1.18] });
    }
  } else if (species === 'firefly') {
    volume(body, 'spark.lantern', motif, [0, .16, -.92], [.84, .93, .73], 'accent');
    sweep(body, 'wing.clear', 'wing', [[.65, .42, .33], [1.59, 1.45, -.31], [1.50, 1.47, -.98]],
      [.083, .123], 'belly', { ...pair, aspect: [.95, .44] });
    return motif === 'spark';
  } else if (species === 'bird' && motif === 'paper-plane') {
    remove('wing');
    sweep(body, 'paper-plane.wing', motif, [[.65, .56, .33], [1.28, .58, -.02], [2, .92, -1.15]],
      [.177, .009], 'accent', { ...pair, aspect: [.79, 1.39] });
    sweep(body, 'wing.fold', 'wing', [[.76, .73, .03], [1.25, .88, -.34], [2, .92, -1.15]],
      [.094, .014], 'belly', pair);
    return true;
  } else if (species === 'bird' && motif === 'moon') {
    sweep(body, 'ribbon.streamer', 'feather', [[.11, .7, -.68], [.67, 1.18, -1.52], [.35, .79, -2.04], [.81, .02, -2.12]],
      [.076, .023], 'accent', { ...pair, aspect: [1.19, .53] });
  } else if (species === 'axolotl') {
    sweep(body, 'tail.tanzanite', 'tail-fin', [[0, .18, -.56], [-1.56, .38, -1.23], [-.27, 1.02, -1.92], [-1.31, 1.43, -1.65]],
      [.13, .05], 'accent', { aspect: [.62, 1.46] });
    const fans = forms.filter(({ name }) => name.startsWith('gill.'));
    for (const [index, fan] of fans.entries()) {
      fan.radius = [.106, .012];
      fan.aspect = [.87, 1.2];
      if (index === 1) fan.paint = 'belly';
    }
  } else if (species === 'frog') {
    const wide = motif === 'goggles';
    volume(body, 'haunch', 'haunch', [.79, -.20, -.35], [.46, .76, .67], 'detail', pair);
    sweep(body, 'rear.web', 'paw', [[.70, -.34, -.22], [1.09, -.94, -.37], [wide ? 1.57 : 1.24, -.94, .64]],
      [.092, .059], 'accent', { ...pair, aspect: [1.32, .61] });
  } else if (species === 'lizard' || species === 'dinosaur') {
    sweep(body, 'tail.saurian', 'tail', [[0, 0, -.79], [-.65, -.13, -1.34], [-1, .61, -1.66], [-.75, 1.03, -1.50]],
      [.167, .025], 'body');
    sweep(body, 'sail.back', 'sail', [[0, .81, .12], [0, 1.70, -.63], [0, .28, -1.09]],
      [.108, .078], 'accent', { aspect: [.42, 1.56] });
  } else if (species === 'beetle' || species === 'scarab') {
    sweep(head, 'mandible', 'mandible', [[.6, -.48, .56], [1.33, -.77, 1.31], [.48, -.19, 1.49]],
      [.079, .02], 'detail', pair);
    for (const target of forms.filter(({ role }) => role === 'carapace')) {
      for (const z of [-.53, -.04, .45]) patch(target, [.33, .71, z], [.75, .49, .105], 'detail', false);
    }
  } else if (species === 'fox' || species === 'raccoon') {
    remove('brush');
    const tail = forms.find(({ role }) => role === 'tail');
    tail.points = [[0, .21, -.76], [-1.65, .34, -1.19], [-1.68, 1.40, -1.46], [-.82, 1.84, -1.13]].map(at => point(body, at));
    tail.radius = [.15, .106];
    const end = tail.points.at(-1);
    tail.regions = [{ at: end, radii: [.32, .19, .28], paint: 'belly' }];
    if (species === 'raccoon') {
      tail.regions.push({ at: point(body, [-1.28, .91, -1.22]), radii: [.30, .079, .32], paint: 'ink' });
    }
  } else if (species === 'mouse') {
    for (const ear of forms.filter(({ role }) => role === 'ear' || role === 'ear-inner')) {
      ear.scale = scaled(ear.scale, [1.46, 1.81, 1.19]);
      ear.at[1] += .047;
    }
  } else if (species === 'slime') {
    volume(body, 'puddle', 'puddle', [0, -.71, 0], [1.26, .34, 1.16], 'detail');
  } else if (species === 'coin') {
    head.bumps = roundedCorners;
    volume(head, 'coin.rim', 'rim', [0, 0, -.25], [1.09, 1.09, .93], 'accent', rounded);
  }
  return false;
}
