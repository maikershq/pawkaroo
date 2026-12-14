const LAND = ['ball', 'butterfly', 'top', 'disc'];
const WATER = ['ring', 'bubble', 'boat', 'duck'];
const LENGTHS = [3.8, 4.7, 4.1, 4.4];
const HANDOFF = .56;
const TAU = Math.PI * 2;
export const PLAY_DURATION = LENGTHS.reduce((a, b) => a + b, 0);

function smooth(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function arc(t, start, end) {
  if (t <= start || t >= end) return 0;
  const u = (t - start) / (end - start);
  return 4 * u * (1 - u);
}

function pulse(t, start, end) {
  return arc(t, start, end) ** 2;
}

// Toy centres and character travel use toy radii. Away spans the clear path
// measured by each camera. Each beat starts and ends at the same contact pose.
function beat(kind, t) {
  const release = smooth(t / .17);
  const approach = smooth((t - .74) / .26);
  const play = release - approach;
  const wave = Math.sin(TAU * t);
  const drift = pulse(t, 0, 1);
  const toy = { kind, scale: 1, height: 1, away: drift, tilt: 0, spin: 0, flap: 0 };
  const pose = { reach: .42 * (1 - play), squash: .88 + .12 * play, jump: 0, turn: 0 };
  switch (kind) {
    case 'ball': {
      // Nose tap, two diminishing bounces, then a short hop after the roll.
      toy.away = smooth(t / .39) - smooth((t - .54) / .46);
      toy.height += 1.18 * arc(t, 0, .28) + .47 * arc(t, .28, .46) + .13 * arc(t, .46, .57);
      toy.spin = toy.away * 2.4;
      pose.reach += .81 * pulse(t, .24, .81);
      pose.jump = .68 * arc(t, .36, .55);
      pose.squash += .1 * pose.jump - .24 * pulse(t, .24, .38) - .18 * pulse(t, .53, .65);
      break;
    }
    case 'butterfly': {
      // The wings lead. A small feint, a crouch, then a pounce at the second rise.
      toy.flap = Math.sin(TAU * 17 * t);
      toy.height += 1.65 * pulse(t, 0, .49) + 2.38 * pulse(t, .34, 1) + .14 * drift * toy.flap;
      toy.away = .95 * pulse(t, .01, .5) + .79 * pulse(t, .42, .96);
      toy.tilt = .5 * Math.sin(TAU * 2 * t);
      pose.turn = .34 * Math.sin(TAU * 2 * t) * play;
      pose.jump = 1.32 * arc(t, .55, .74);
      pose.squash += .09 * pose.jump - .25 * pulse(t, .39, .56) - .21 * pulse(t, .72, .85);
      pose.reach += .83 * pulse(t, .43, .87);
      break;
    }
    case 'top': {
      // A quick bat winds it up. Precession grows as the spin winds down.
      toy.spin = 18 * Math.PI * (1 - (1 - t) ** 2);
      toy.tilt = (.1 + .48 * t) * Math.sin(toy.spin * .55) * play;
      toy.height = .85 - .26 * toy.tilt ** 2;
      toy.away = drift * (.69 + .29 * Math.sin(toy.spin * .45));
      pose.turn = -.29 * Math.sin(toy.spin * .45) * play;
      pose.reach += .52 * pulse(t, .25, .48) + .67 * pulse(t, .59, .87);
      pose.squash -= .17 * pulse(t, .26, .49) + .18 * pulse(t, .6, .86);
      break;
    }
    case 'disc': {
      toy.spin = TAU * 5 * t;
      toy.height = .32 + 2.38 * arc(t, 0, .85) + .18 * arc(t, .85, 1);
      toy.tilt = -.42 * wave;
      pose.turn = .32 * wave;
      pose.jump = 1.13 * arc(t, .35, .59);
      pose.reach += .91 * pulse(t, .22, .77);
      pose.squash += .11 * pose.jump - .23 * pulse(t, .21, .36) - .23 * pulse(t, .58, .71);
      break;
    }
    case 'ring': {
      toy.height = .24 + .12 * Math.sin(TAU * 3 * t);
      toy.tilt = .22 * Math.sin(TAU * 3 * t);
      toy.spin = TAU * t;
      pose.reach += .85 * pulse(t, .21, .93);
      pose.jump = .27 * Math.sin(TAU * 2 * t);
      pose.squash -= .18 * pulse(t, .3, .59);
      break;
    }
    case 'bubble': {
      toy.height = .63 + 2.45 * pulse(t, 0, .96);
      toy.away = drift * (.65 + .33 * Math.sin(TAU * 3 * t));
      toy.tilt = wave * .39;
      pose.turn = .29 * wave;
      pose.jump = .39 * pulse(t, .28, .74) - .21 * pulse(t, .07, .3);
      pose.reach += .78 * pulse(t, .27, .73);
      pose.squash += .12 * pulse(t, .32, .68) - .22 * pulse(t, .1, .31);
      break;
    }
    case 'boat': {
      toy.height = .43 + .12 * Math.sin(TAU * 2 * t);
      toy.away = smooth(t / .64) - smooth((t - .67) / .33);
      toy.tilt = .21 * Math.sin(TAU * 2 * t);
      pose.reach += .82 * pulse(t, .15, .95);
      pose.jump = -.22 * Math.sin(TAU * 2 * t);
      pose.turn = .31 * wave;
      pose.squash -= .18 * pulse(t, .46, .67);
      break;
    }
    case 'duck': {
      const peck = pulse(t, .16, .37) + pulse(t, .55, .76);
      toy.height = .39 - .17 * peck;
      toy.tilt = -.54 * peck;
      toy.away = .82 * pulse(t, .02, .44) + .94 * pulse(t, .44, .95);
      pose.reach += .76 * (pulse(t, .2, .5) + pulse(t, .59, .89));
      pose.jump = .23 * Math.sin(TAU * 2 * t);
      pose.squash -= .22 * (pulse(t, .28, .5) + pulse(t, .67, .89));
      pose.turn = .19 * wave;
      break;
    }
  }
  return { toy, pose };
}

export function playAt(seconds, water, reduced = false) {
  const sequence = water ? WATER : LAND;
  let time = reduced ? 0 : Math.max(0, seconds) % PLAY_DURATION;
  let index = 0;
  while (index < LENGTHS.length - 1 && time >= LENGTHS[index]) time -= LENGTHS[index++];
  const length = LENGTHS[index];
  const { toy, pose } = beat(sequence[index], time / length);
  const mix = smooth((time - length + HANDOFF) / HANDOFF);
  const toys = [toy];
  if (mix > 0) {
    const next = beat(sequence[(index + 1) % sequence.length], 0).toy;
    // Overlap the two silhouettes. The outgoing toy lifts and recedes
    // while the next one settles underneath the creature's gaze.
    toy.scale = 1 - mix;
    toy.height += 1.1 * mix;
    toy.away += (1 - toy.away) * mix;
    next.scale = mix;
    next.height += .45 * (1 - mix);
    toys.push(next);
    if (!toy.scale) toys.shift();
  }
  return { ...pose, toys };
}
