// Generated from familiar-look.json: the same rules as a module, so a browser that
// refuses JSON import attributes can still load the mesher. A test fails if the two
// ever disagree.

export default {
  "about": "The familiar's look: one rule for the live familiar (apps/lab/pet-face.js, pet-shaders.js) and the Blender renders (scripts/blender/look_familiar.py). Face places are directions on the unit body before the squash: lateral is to the side, vertical is up, both as fractions of the radius. They are set for the app's camera, which looks down about 31 degrees: seen from there a sphere's middle is at vertical sin(31) = 0.5, so the eyes sit just under it (0.34), much higher on the body than in the eye-level concept sheets (brand/proposals/concepts) it was taken from: big glossy eyes set wide, two catchlights, a small smile, cheek blush. Eye sizes multiply eyeSize() of packages/core creature.js (feral 0 calm and tall, 1 wild and wide). Stroke thickness (mouth, closed eyes) is a fraction of the stroke's own width. Skin: moss scales the moss cap of the habitat jade (1 as baked), glow is a soft light from inside that makes the jade read as translucent.",
  "eyes": {
    "lateral": 0.36,
    "vertical": 0.34,
    "scale": 1.45,
    "depth": 0.08
  },
  "catchlights": [
    {
      "x": -0.3,
      "y": 0.38,
      "r": 0.34
    },
    {
      "x": 0.32,
      "y": -0.34,
      "r": 0.15
    }
  ],
  "mouth": {
    "vertical": 0.12,
    "width": 0.17,
    "arc": 1.9,
    "thickness": 0.22
  },
  "closedEyes": {
    "width": 0.24,
    "arc": 2,
    "thickness": 0.16
  },
  "cheeks": {
    "lateral": 0.56,
    "vertical": 0.14,
    "radius": 0.2,
    "colour": "#ff7f98",
    "strength": 0.62
  },
  "skin": {
    "moss": 0.3,
    "glow": 0.2
  },
  "moods": {
    "calm": {
      "eyes": 1,
      "lid": 0,
      "happy": 0,
      "sleep": 0,
      "smile": 1,
      "sink": 0
    },
    "good": {
      "eyes": 1.06,
      "lid": 0,
      "happy": 0,
      "sleep": 0,
      "smile": 1.4,
      "sink": 0
    },
    "bad": {
      "eyes": 0.94,
      "lid": 0.5,
      "happy": 0,
      "sleep": 0,
      "smile": 0.12,
      "sink": 1
    },
    "asleep": {
      "eyes": 1,
      "lid": 0,
      "happy": 0,
      "sleep": 1,
      "smile": 0.8,
      "sink": 0
    },
    "joy": {
      "eyes": 1,
      "lid": 0,
      "happy": 1,
      "sleep": 0,
      "smile": 1.6,
      "sink": 0
    },
    "surprised": {
      "eyes": 1.25,
      "lid": 0,
      "happy": 0,
      "sleep": 0,
      "smile": 0.35,
      "sink": 0
    }
  }
};
