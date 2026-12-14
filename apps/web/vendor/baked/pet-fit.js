import { Matrix4, Vector3 } from '../../lib/three.js';

/** Fit the longest dimension of a resting familiar to the ground's short edge. */
export function habitatRadius(ground, extent, growth, heightScale = 1) {
  const radius = 0.4 * growth;
  if (!ground) return radius;
  const span = Math.min(ground.x1 - ground.x0, ground.y1 - ground.y0);
  const reach = extent * heightScale;
  if (!Number.isFinite(span) || span <= 0 || !Number.isFinite(reach) || reach <= 0) return radius;
  const share = Math.max(0.25, Math.min(0.32, 0.28 + (growth - 0.8) * 0.12));
  return span * share / reach;
}

/** Measure the procedural body's shell and attachments in the body's local space. */
export function meshExtent(root) {
  root.updateWorldMatrix(true, true);
  const fromWorld = root.matrixWorld.clone().invert();
  const relative = new Matrix4();
  const point = new Vector3();
  const low = new Vector3(Infinity, Infinity, Infinity);
  const high = new Vector3(-Infinity, -Infinity, -Infinity);
  root.traverse((node) => {
    if (!node.isMesh) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    const box = node.geometry.boundingBox;
    relative.multiplyMatrices(fromWorld, node.matrixWorld);
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          point.set(x, y, z).applyMatrix4(relative);
          low.min(point);
          high.max(point);
        }
      }
    }
  });
  return Math.max(...high.sub(low));
}
