import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, Scene, Vector3 } from '../lib/three.js';
import { orthoCamera } from '../vendor/baked/baked-state.js';
import { createFieldCamera } from '../baked/field-camera.js';

function stage({ swimming = false, still = false, encodedSizes = [], clipFor } = {}) {
  const camera = orthoCamera({ orthoScale: 4, near: 0.1, far: 20, position: [0, 3, 5], target: [0, 0, 0] });
  const depth = new Uint8Array(16).fill(255);
  const pose = { x: 0, y: 0, z: 0, groundY: 0, heading: 0, moving: true, mode: 'travel', splash: {}, swimming };
  const petScene = new Scene();
  const creature = new Mesh(new IcosahedronGeometry(0.3, 1), new MeshBasicMaterial());
  const figure = new Group();
  petScene.add(figure);
  figure.add(creature);
  const frames = [];
  const pet = {
    body: creature, figure, camera, petScene, pose, radius: 0.3, still, traits: { opacity: 1 }, walker: {},
    state: {
      camera,
      ground: { sample: () => ({ height: 0, kind: swimming ? 'water' : 'stone' }) },
      depthPixels: { width: 2, height: 2, data: depth },
      plate: { image: { data: depth } },
    },
    frame(now) {
      petScene.updateMatrixWorld(true);
      frames.push({ now, pose: this.pose, toy: petScene.getObjectByName('field-camera-toy') });
    },
  };
  const snapshots = [];
  const encodes = [];
  const canvas = {
    width: 1280, height: 1280,
    ownerDocument: {
      createElement: () => ({
        getContext: () => ({
          fillRect() {},
          drawImage(source, x, y, width, height) {
            snapshots.push({ source, width, height, frame: frames.at(-1) });
          },
        }),
        toBlob(callback, type, quality) {
          encodes.push(quality);
          const bytes = new Uint8Array(encodedSizes.shift() ?? 5);
          queueMicrotask(() => callback(new Blob([bytes], { type })));
        },
      }),
    },
  };
  const study = createFieldCamera({ pet, canvas, clipFor });
  return { study, pet, pose, frames, snapshots, canvas, depth, encodes };
}

test('shutter copies the newly rendered habitat frame into a bounded JPEG', async () => {
  const { study, snapshots, canvas } = stage();
  assert.equal(await study.take('habitat', 100), null);
  assert.equal(study.set('habitat'), true);
  assert.equal(study.get('habitat'), 'preparing');
  study.frame(100);
  assert.equal(study.get('habitat'), 'ready');
  const picture = await study.take('habitat', 120);
  assert.equal(picture.type, 'image/jpeg');
  assert.deepEqual(snapshots.map(({ source, width, height, frame }) => [source, width, height, frame.now]), [[canvas, 640, 640, 120]]);
  assert.equal(await study.take('rest', 130), null);
});

test('live study rejects a panned-away resident and a resident behind scenery', async () => {
  const { study, pet, depth } = stage();
  study.set('habitat');
  study.frame(100);
  pet.camera.position.add(new Vector3(12, 0, 0));
  pet.camera.updateMatrixWorld(true);
  assert.equal(await study.take('habitat', 120), null);
  assert.equal(study.get('habitat'), 'out-of-frame');
  pet.camera.position.x = 0;
  pet.camera.updateMatrixWorld(true);
  for (let offset = 0; offset < depth.length; offset += 4) depth[offset] = depth[offset + 1] = 0;
  await study.take('habitat', 140);
  assert.equal(study.get('habitat'), 'out-of-frame');
});

test('high resolution color and packed depth occlude at the same projected position', async () => {
  const { study, pet, depth } = stage();
  depth.fill(0);
  const data = new Uint8Array(8 * 8 * 4);
  data.fill(255, 2 * 8 * 4, 6 * 8 * 4);
  pet.state.plate.image = { data, width: 8, height: 8 };
  study.set('habitat');
  study.frame(100);
  assert.equal(await study.take('habitat', 120), null);
  assert.equal(study.get('habitat'), 'out-of-frame');
  data.fill(0);
  study.frame(150);
  assert.equal(study.get('habitat'), 'ready');
});

test('shutter lowers JPEG quality on the one captured frame when it exceeds 500 KiB', async () => {
  const { study, snapshots, encodes } = stage({ encodedSizes: [500 * 1024 + 1, 500 * 1024] });
  study.set('habitat');
  study.frame(100);
  const picture = await study.take('habitat', 120);
  assert.equal(picture.size, 500 * 1024);
  assert.equal(snapshots.length, 1);
  assert.equal(encodes.length, 2);
  assert.ok(encodes[1] < encodes[0]);
});

test('play draws a ball on stone or a ring on water and clears both the toy and pose', async () => {
  for (const swimming of [false, true]) {
    const { study, frames, pose, pet, snapshots } = stage({ swimming });
    study.set('play');
    study.frame(100);
    study.frame(600);
    assert.equal(study.get('play'), 'ready');
    const photo = await study.take('play', 1200);
    assert.equal(photo.type, 'image/jpeg');
    const shot = snapshots[0].frame;
    assert.equal(shot.toy.userData.kind, swimming ? 'ring' : 'ball');
    assert.equal(shot.pose.acting, 'delight');
    assert.ok(Math.hypot(frames[1].pose.x, frames[1].pose.z) > Math.hypot(shot.pose.x, shot.pose.z));
    study.clear();
    assert.equal(pet.pose, pose);
    study.frame(810);
    assert.equal(frames.at(-1).toy, undefined);
  }
});

test('play keeps feet in the clearing and toys off raised scenery', () => {
  const { study, pet, frames } = stage();
  const walk = {
    contains: (x, z) => Math.hypot(x, z) < .09,
    accepts: spot => spot.kind === 'stone' && spot.height === 0,
  };
  pet.walker.walk = walk;
  pet.state.ground.sample = (x, z) => ({ kind: 'stone', height: Math.hypot(x, z) > .62 ? .06 : 0 });
  study.set('play');
  for (let time = 0; time <= 18000; time += 80) {
    study.frame(time);
    const { pose, toy } = frames.at(-1);
    if (!toy && time === 0) continue;
    assert.ok(walk.contains(pose.x, pose.z));
    for (const { visible, position } of toy.children) {
      if (visible) assert.ok(walk.accepts(pet.state.ground.sample(position.x, position.z)));
    }
  }
  study.clear();
});

test('play keeps shots available across four activities per medium and frees all parts on exit', async () => {
  for (const swimming of [false, true]) {
    const { study, frames, pose, pet } = stage({ swimming });
    const { walker } = pet;
    const kinds = new Set();
    const resources = new Set();
    study.set('play');
    study.frame(0);
    for (let ms = 100; ms <= 18100; ms += 100) {
      study.frame(ms);
      assert.equal(study.get('play'), 'ready');
      const { toy, pose: current } = frames.at(-1);
      assert.equal(current.swimming, swimming);
      assert.equal(pet.walker, walker);
      assert.equal(pet.callFocus, undefined);
      if (!kinds.has(toy.userData.kind)) {
        assert.equal((await study.take('play', ms)).type, 'image/jpeg');
        kinds.add(toy.userData.kind);
      }
      toy.traverse(part => {
        for (const resource of [part.geometry, part.material]) {
          if (!resource || resources.has(resource)) continue;
          resources.add(resource);
          resource.addEventListener('dispose', () => resources.delete(resource));
        }
      });
    }
    assert.equal(kinds.size, 4);
    assert.ok(frames.some(({ pose }) => pose.y > (swimming ? .025 : .13)));
    assert.ok(frames.some(({ pose }) => pose.squash < .85));
    study.set('habitat');
    assert.equal(resources.size, 0);
    assert.equal(pet.pose, pose);
    assert.equal(pet.petScene.children.length, 1);
  }
});

test('a cropped outgoing toy blocks the shutter until the handoff completes', async () => {
  const clip = { left: -1, right: 1, top: 1, bottom: -1 };
  const { study, frames, pet } = stage({ clipFor: () => clip });
  study.set('play');
  study.frame(0);
  study.frame(100);
  study.frame(3750);
  const toys = frames.at(-1).toy.children.filter(part => part.visible);
  assert.equal(toys.length, 2);
  const [leaving, arriving] = toys.map(part => part.position.clone().project(pet.camera));
  clip.left = (leaving.x + arriving.x) / 2;
  assert.equal(await study.take('play', 3750), null);
  assert.equal(study.get('play'), 'out-of-frame');
  assert.equal((await study.take('play', 3900)).type, 'image/jpeg');
});

test('reduced motion holds both pose and plaything still', () => {
  const { study, frames } = stage({ still: true });
  study.set('play');
  study.frame(0);
  const sample = now => {
    study.frame(now);
    const { pose, toy } = frames.at(-1);
    const transforms = [];
    toy.traverseVisible(part => transforms.push(part.matrixWorld.toArray()));
    return { pose, transforms, kind: toy.userData.kind };
  };
  assert.deepEqual(sample(100), sample(9600));
});

test('rest holds a quiet pose for reduced motion and clearing invalidates a pending shutter', async () => {
  const { study, frames } = stage({ still: true });
  study.set('rest');
  study.frame(100);
  study.frame(8000);
  assert.equal(study.get('rest'), 'ready');
  assert.equal(frames.at(-1).pose.acting, 'sit');
  assert.equal(frames.at(-1).pose.moving, false);
  const shot = study.take('rest', 8200);
  study.clear();
  study.set('rest');
  assert.equal(await shot, null);
});

test('hiding the stage invalidates a pending JPEG and releases its directed pose', async () => {
  const { study, pose, pet } = stage();
  study.set('play');
  study.frame(100);
  study.frame(200);
  assert.equal(study.get('play'), 'ready');
  const shot = study.take('play', 300);
  study.pause();
  assert.equal(study.get('play'), 'out-of-frame');
  assert.equal(pet.pose, pose);
  assert.equal(await shot, null);
});
