// Local coordinates span a radius of ten units. Keep the specular highlights
// facing the sky even when a toy's pattern spins underneath them.
const TAU = Math.PI * 2;
const CREAM = '#fff8d9';
const INK = '#32263d';

function shade(ctx, top, bottom, light, middle, dark) {
  const gradient = ctx.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, light);
  gradient.addColorStop(.55, middle);
  gradient.addColorStop(1, dark);
  return gradient;
}

function paint(ctx, fill, edge, width = .8) {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function oval(ctx, x, y, rx, ry, fill, edge, angle = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
  paint(ctx, fill, edge);
}

function polygon(ctx, points, fill, edge) {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  paint(ctx, fill, edge);
}

function arc(ctx, radius, start, end, color, width) {
  ctx.beginPath();
  ctx.arc(0, 0, radius, start, end);
  paint(ctx, null, color, width);
}

function ball(ctx, spin) {
  const panels = ['#ff692f', CREAM, '#15c4c0', CREAM, '#ffc51a', CREAM];
  oval(ctx, 0, 0, 10, 10, CREAM);
  ctx.save();
  ctx.rotate(spin);
  const slice = TAU / panels.length;
  for (let i = 0; i < panels.length; i += 2) {
    ctx.beginPath();
    ctx.moveTo(-2, -3);
    ctx.arc(0, 0, 10, i * slice, (i + 1) * slice);
    ctx.closePath();
    paint(ctx, panels[i]);
  }
  oval(ctx, -2, -3, 2, 1.8, CREAM, '#cf7443');
  ctx.restore();
  const glaze = ctx.createRadialGradient(-3, -4, 0, 0, 0, 10);
  glaze.addColorStop(0, '#fffdd882');
  glaze.addColorStop(.63, '#ffe59200');
  glaze.addColorStop(1, '#802a345c');
  oval(ctx, 0, 0, 10, 10, glaze, '#834035');
  arc(ctx, 8, 3.75, 4.35, '#ffffffdc', 1.4);
}

function butterfly(ctx, flap) {
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side * (.73 + .33 * flap), 1);
    oval(ctx, 4, 3, 3.7, 4.5, INK, null, -.65);
    oval(ctx, 3.9, 2.8, 2.5, 3.2, '#f76c21', null, -.65);
    oval(ctx, 5, -2.9, 3.8, 6.7, INK, null, .83);
    oval(ctx, 4.5, -2.5, 2.5, 4.8, '#ff9623', null, .83);
    polygon(ctx, [.6, .2, 6, -6, 6.6, -5.3, 1, .6, 8, -2.5, 7.7, -1.6], INK);
    oval(ctx, 7.1, -6.9, .7, .7, CREAM);
    oval(ctx, 8.7, -5, .65, .65, CREAM);
    oval(ctx, 5.2, 6.4, .65, .65, CREAM);
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(0, -2.5);
    ctx.lineTo(side * 1.7, -6);
    paint(ctx, null, INK, .65);
    oval(ctx, side * 1.7, -6, .6, .6, INK);
  }
  oval(ctx, 0, .8, 1.1, 4.5, INK);
  oval(ctx, 0, -3.1, 1.4, 1.4, INK);
}

function top(ctx, spin) {
  const edge = '#18404e';
  polygon(ctx, [-9, 0, 0, 9.8, 9, 0], shade(ctx, 0, 9, '#1cbfc0', '#008992', '#174559'), edge);
  polygon(ctx, [-2.4, 7, 0, 10, 2.4, 7], '#ffbb31', '#924125');
  oval(ctx, 0, .6, 9.6, 3.6, '#ffaf21', edge);
  oval(ctx, 0, -.7, 9.6, 3.7, shade(ctx, -4, 3, '#90fcdd', '#18c6b7', '#00928b'), edge);
  ctx.save();
  ctx.translate(0, -.7);
  ctx.scale(1, .38);
  for (let i = 0; i < 3; i++) {
    const start = spin + i * TAU / 3;
    arc(ctx, 7, start, start + 1.15, CREAM, 2);
  }
  ctx.restore();
  oval(ctx, 0, -1.2, 3.8, 1.6, '#ffdb4a', edge);
  polygon(ctx, [-2, -7, 2, -7, 1.5, -1.5, -1.5, -1.5], '#e8392f', '#89382d');
  oval(ctx, 0, -7, 3.1, 2.1, '#ff5943', '#89382d');
  oval(ctx, -.8, -7.7, 1.2, .5, CREAM);
}

function disc(ctx, spin) {
  oval(ctx, 0, .8, 10.5, 4, '#d53239', '#7b2735');
  oval(ctx, 0, -.6, 10.5, 4, shade(ctx, -5, 3, '#ffb17a', '#ff6545', '#fc4639'), '#962c35');
  ctx.scale(1, .38);
  ctx.translate(0, -1.6);
  arc(ctx, 7.4, 0, TAU, CREAM, 1.5);
  arc(ctx, 4.7, spin, spin + 2.1, CREAM, 1.8);
  arc(ctx, 4.7, spin + Math.PI, spin + Math.PI + 2.1, CREAM, 1.8);
  arc(ctx, 9.2, 3.45, 4.35, '#fff6dbd8', 1);
}

function ring(ctx, spin) {
  // Stroke through the perspective transform so the pool shows in the hole.
  ctx.scale(1, .56);
  ctx.translate(0, 1.2);
  arc(ctx, 7.7, 0, TAU, '#92442e', 6.6);
  arc(ctx, 7.7, 0, TAU, '#e48821', 5.3);
  ctx.translate(0, -2.4);
  arc(ctx, 7.7, 0, TAU, '#994327', 6.4);
  arc(ctx, 7.7, 0, TAU, '#ffda36', 5.1);
  ctx.lineCap = 'butt';
  for (let i = 0; i < 4; i++) {
    const start = spin + i * TAU / 4;
    arc(ctx, 7.7, start, start + .69, '#fa513b', 5.2);
  }
  ctx.lineCap = 'round';
  arc(ctx, 8.6, 3.5, 4.6, '#fffbcdbd', 1.5);
  arc(ctx, 6.6, .55, 1.9, '#fffbcdbd', 1.1);
}

function bubble(ctx, time) {
  const drift = Math.sin(time * 2);
  for (const [x, y, size] of [[5, -5 + drift, 3.7], [-2, 1, 7.7], [5.6, 5 - drift, 3]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 10, size / 10);
    const film = ctx.createRadialGradient(-2, -3, 1, 0, 0, 10);
    film.addColorStop(0, '#e0fbff38');
    film.addColorStop(.65, '#63e5ff78');
    film.addColorStop(.92, '#638fecd9');
    film.addColorStop(1, '#f8c7ff');
    oval(ctx, 0, 0, 10, 10, film);
    arc(ctx, 9.7, 0, TAU, '#c2faff', 1.2);
    arc(ctx, 7.6, .7, 1.8, '#ffcbf0', 1.7);
    arc(ctx, 7, 3.7, 4.45, '#fff', 2);
    oval(ctx, 1.6, -7, 1.1, 1.1, '#fff');
    ctx.restore();
  }
}

function boat(ctx) {
  const edge = '#774138';
  polygon(ctx, [-10.5, -.8, 0, -3, 10.5, -.8, 0, 5], '#cb774c', edge);
  polygon(ctx, [-7, 2, .7, -9.5, 7, 2], CREAM, edge);
  polygon(ctx, [.7, -9, 6.7, 2, -.8, 3], '#edc991');
  polygon(ctx, [-10.5, -.8, 0, 2, 10.5, -.8, 6, 6, -6, 6], CREAM, edge);
  polygon(ctx, [-6, 6, 0, 2, 10.5, -.8, 6, 6], '#ffdba4');
  polygon(ctx, [-7.8, 3.4, 0, 4.4, 7.8, 3.4, 6, 6.4, -6, 6.4], '#f04f39', edge);
}

function duck(ctx) {
  const edge = '#a4561f';
  const yellow = shade(ctx, -8, 7, '#fff795', '#ffdf27', '#ff9914');
  oval(ctx, 6.8, .9, 2.3, 4.3, yellow, edge, .65);
  oval(ctx, .9, 2.5, 7.8, 4.8, yellow, edge);
  oval(ctx, -3.1, -3.2, 5, 5.1, yellow, edge);
  oval(ctx, -3, .7, 3.3, 2.2, yellow);
  oval(ctx, -8.1, -1.4, 2.9, 1.5, '#ff7321', '#a34623', .14);
  oval(ctx, -4.8, -4.1, 1.2, 1.4, INK);
  oval(ctx, -5.1, -4.6, .42, .42, '#fff');
  oval(ctx, -3.5, -6.9, 1.6, .6, CREAM, null, -.24);
  oval(ctx, -2, -1.8, 1.3, .82, '#ff9c43');
  oval(ctx, 2.6, 2.4, 3.9, 2.2, '#ffdf38', '#dc831c', -.28);
  oval(ctx, 2.3, 1.7, 2.4, .8, '#fff27e', null, -.28);
}

export function drawPlayToy(ctx, {
  kind, x, y, radius, spin = 0, flap = 0, tilt = 0, water = false, lift = 0, time = 0,
}) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const surface = y + lift + (water ? 0 : radius);
  if (water) {
    const width = radius * (1.45 + .15 * Math.sin(time * 3));
    ctx.beginPath();
    ctx.ellipse(x, surface, width, width * .41, 0, 0, TAU);
    paint(ctx, null, '#dcffffac', radius * .09);
    ctx.beginPath();
    ctx.ellipse(x, surface, width * 1.3, width * .55, 0, .3, 2.7);
    paint(ctx, null, '#dcffff88', radius * .07);
  } else {
    const width = radius / (1 + Math.max(0, lift) / (radius * 4));
    oval(ctx, x, surface, width, width * .24, '#39233945');
  }
  ctx.translate(x, y);
  ctx.scale(radius / 10, radius / 10);
  ctx.rotate(tilt);
  switch (kind) {
    case 'butterfly': butterfly(ctx, flap); break;
    case 'top': top(ctx, spin); break;
    case 'disc': disc(ctx, spin); break;
    case 'ring': ring(ctx, spin); break;
    case 'bubble': bubble(ctx, time); break;
    case 'boat': boat(ctx); break;
    case 'duck': duck(ctx); break;
    default: ball(ctx, spin);
  }
  ctx.restore();
}
