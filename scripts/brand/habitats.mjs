// The six habitat pictures in the brand kit, one per habitat family.
//
// Each entry picks a fixture (for the familiar's body, hue and weather) and pins
// the biome. The pin is not decoration: a fixture's own habitat derives from its
// traits, and that derivation changes as traits are tuned. When it last changed,
// `bonk` moved to shrine and `tether-gold` to quarry, so the Sea and Forge
// pictures silently became a shrine and a quarry. Naming the biome makes the
// picture and its filename agree whatever the derivation does next.
//
// `shrine` also pins the body and hue: the brand wants one arch-bodied plum
// familiar in that scene, not the body the fixture would otherwise draw.
export const HABITATS = Object.freeze({
  quarry: 'asset=solana&biome=quarry&hue=160',
  sea: 'asset=bonk&biome=sea',
  garden: 'asset=usd-coin&biome=garden',
  courtyard: 'asset=nvidia-xstock&biome=courtyard',
  forge: 'asset=tether-gold&biome=forge',
  shrine: 'asset=usd-coin&biome=shrine&body=arch&hue=330',
});

export const HABITAT_NAMES = Object.freeze(Object.keys(HABITATS));

// One evening, left to right: the X header is a single sky moving through these
// hours, so the six pictures read as one place at one time of day.
export const EVENING_HOURS = Object.freeze({
  garden: 16, sea: 17.5, quarry: 18.5, shrine: 19.5, forge: 21, courtyard: 23,
});
