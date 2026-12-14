// Cues describe original Pawkaroo characters. An exact-mint link identifies the
// metadata used for a reading of the label. It does not assert issuer affiliation.
const explorer = (mint) => `https://explorer.solana.com/address/${mint}`;

const art = {
  '27q49zbqxXwc43Sm5X7ZNYdeJuyzkiSb9M2Dd9Pyof6H': {
    name: 'Disagree: OpenAI is overrated', species: 'owl', motif: 'cross', secondary: 'speech', color: '#383158', accent: '#FFAC60',
    cue: 'Interpretation of the XOGPT label. A skeptical night owl holds a crossed-out speech bubble.',
  },
  '2DMMamkkxQ6zDMBtkFp8KH7FoWzBMBA1CGTYwom4QH6Z': {
    name: 'Chapter 2 Preorder Token', species: 'rabbit', motif: 'ticket', secondary: 'antenna', color: '#264A71', accent: '#FFAB79',
    cue: 'Interpretation of the preorder label. A dispatch rabbit keeps a punched reservation ticket and a short radio antenna.',
  },
  '2Z8iN4rwQxj7ANCmF4BuWm7JYv1pLVTGXsjfWncXLffy': {
    name: 'Chapter 2 - Diamond', species: 'dragon', motif: 'diamond', secondary: 'crown', color: '#527F9F', accent: '#CBF4FF',
    cue: 'An icy, angular dragon with a diamond lozenge and a pale mineral crown. The mint metadata names the gemstone.',
    source: 'https://updg8.com/jsondata/2Z8iN4rwQxj7ANCmF4BuWm7JYv1pLVTGXsjfWncXLffy',
  },
  '3DH8WZ6C2HdDR4J9ekYnTfai8Tx8mxn92mW8zcYmP4px': {
    name: 'Holdium', species: 'turtle', motif: 'lock', secondary: 'coin', color: '#626340', accent: '#D8C66B',
    cue: 'Interpretation of the Holdium label. A weathered tortoise holds one brass coin under a shell latch.',
  },
  '3Su4vzp8nsLFLxXUgFEcaEKCmCkBzkwRQ9aUPKWKpump': {
    name: 'Worst. Coin. Ever.', species: 'slime', motif: 'cracked-coin', secondary: 'bandage', color: '#515C3D', accent: '#E1B396',
    cue: 'Interpretation of the self-deprecating label. An olive slime carries a cracked coin held together with a bandage.',
  },
  '3XFiHA2gexzBjqtM5Z7FjJhP6f28D2m79UihBCfkpump': {
    name: 'BitCat', species: 'cat', motif: 'pixel', secondary: 'bolt', color: '#192E50', accent: '#32EBDD',
    cue: 'Interpretation of BitCat. Squared ears and a cyan pixel lightning mark suggest a cat assembled from bits.',
  },
  '3dCCbYca3jSgRdDiMEeV5e3YKNzsZAp3ZVfzUsbb4be4': {
    name: 'Buttercat', species: 'cat', motif: 'butter', secondary: 'ribbon', color: '#EFB66A', accent: '#FFF2A5',
    cue: 'Interpretation of Buttercat. A sleepy golden loaf cat wears a melting butter pat and a folded wrapper ribbon.',
  },
  '3xvLSHrLcM7246X1vu34cM9gNX741kQrzqj6T2HhLvXp': {
    name: '8-Bit COIN', species: 'coin', motif: 'pixel', secondary: 'star', color: '#825419', accent: '#FFE265',
    cue: 'Interpretation of the 8-bit label. A square-edged gold sprite has a stepped star and a coin rim.',
  },
  '4FZx6dEXdq22xC7mviT7a4w8botD4Fpbay3MnoVALzB6': {
    name: 'Chapter 2 - Tanzanite', species: 'axolotl', motif: 'tanzanite', secondary: 'wave', color: '#51408E', accent: '#A996FF',
    cue: 'A violet axolotl with long tanzanite gills and a gently curling tail. The mint metadata names the gemstone.',
    source: 'https://updg8.com/jsondata/4FZx6dEXdq22xC7mviT7a4w8botD4Fpbay3MnoVALzB6',
  },
  '5e41GfrQwTP74LgGt6WP9kw6xa1jQhAERCjnFKf74y52': {
    name: 'Blockbuster Video', species: 'ghost', motif: 'cassette', secondary: 'rewind', color: '#322C51', accent: '#DCA44D',
    cue: 'Interpretation of the VHS label. A video-store ghost trails amber tape from a twin-spool cassette.',
  },
  '6L2mVd5zcU1tMHsjtY7CtxETHKB3xqZPYEUzLkTWdone': {
    name: 'Stache', species: 'mouse', motif: 'moustache', secondary: 'bow', color: '#7D5464', accent: '#DDECB8',
    cue: 'Interpretation of Stache. A small barber mouse has a curled moustache and a pale neck bow.',
  },
  '6uEUhhVQWHMT4sU3sJdh6VhjAU44ubmSgQuo6HQ5pump': {
    name: 'Quack Da Duck', species: 'duck', motif: 'bubble', secondary: 'wave', color: '#F6CC50', accent: '#F18330',
    cue: 'Interpretation of the duck label. An orange-billed duck makes a visible quack bubble and paddles through a ripple.',
  },
  '7atgF8KQo4wJrD5ATGX7t1V2zVvykPJbFfNeVf1icFv1': {
    name: 'catwifhat', species: 'cat', motif: 'knit-hat', secondary: 'bell', color: '#A86B60', accent: '#97DCF3',
    cue: 'Interpretation of the Explorer label. A cinnamon cat wears a blue slouch hat and a small bell.',
  },
  '8oNKiUVaHssErFLe8dDbgB6pXmXUxAvr3YFtVemBXeQP': {
    name: 'stakedStreamflow', species: 'otter', motif: 'lock', secondary: 'wave', color: '#1C666B', accent: '#E5C775',
    cue: 'Interpretation of the five-decimal sSTREAM mint label. A river otter holds a brass lock above a teal current.',
  },
  '8ojLz4XJwvAG2HkoKiEH6zbBMALBeSrtZa6RrBZZonCZ': {
    name: 'PDT', species: 'robot', motif: 'dial', secondary: 'sun', color: '#445773', accent: '#EBAA5D',
    cue: 'Interpretation of the PDT initials. A little dial robot records the last golden light of the day.',
  },
  '9Fdne837tZp97nDZTUqxv9t8Gwp2BwRf8EF7PGAAfoNe': {
    name: 'ONE', species: 'fox', motif: 'ring', secondary: 'star', color: '#D06141', accent: '#FCE1A3',
    cue: 'The on-mint description centers on bringing communities together. A fox gathers its tail around a single orbiting star.',
    source: 'https://file.dexlab.space/file/3929642e83864404aea819e19e1e12c8',
  },
  '9Q6VHPMChA1bWK9uvCAxudihu3q3CD3fhchnzYJTsb2c': {
    name: 'CELIO', species: 'bird', motif: 'moon', secondary: 'ribbon', color: '#5D66A4', accent: '#EFDBB7',
    cue: 'Interpretation of the CELIO label. A dusk songbird carries a moon pendant on a trailing ribbon.',
  },
  'Ahbr5MBc4zrZEvmHZeMzrhhAQU9whnLPoNquEWZ3Q3r7': {
    name: 'LAOGANMA (老干妈)', species: 'frog', motif: 'chili', secondary: 'jar', color: '#7F3430', accent: '#FF9755',
    cue: 'Interpretation of the on-chain label. An ember-colored kitchen frog carries a chili and a plain clay jar.',
  },
  'AvpZRQ4ZTimM2TQdm8cj7rcJcTqriDEFnWH7nSFC1foq': {
    name: 'stakedStreamflow', species: 'fish', motif: 'wave', secondary: 'hourglass', color: '#293D81', accent: '#9CCEEB',
    cue: 'Interpretation of the six-decimal sSTREAM mint label. A long indigo fish has wave fins and an hourglass mark.',
  },
  'Ax6TrTpSthzu1RNptH5VBRR53atgvK75fCSV4zQpump': {
    name: 'ClippyXP', species: 'robot', motif: 'paperclip', secondary: 'window', color: '#4C696B', accent: '#CBDCF5',
    cue: 'Interpretation of ClippyXP. An original translucent desk robot uses an oversized wire paperclip as its handle.',
  },
  'B1Tzt3ge1QsERePwMGeo5GxkgYz71hj5DhTzDMgftn85': {
    name: 'Agentic ID', species: 'robot', motif: 'badge', secondary: 'key', color: '#3E4F48', accent: '#BAECA4',
    cue: 'The exact mint points to Maikers ID attestation metadata. A green enamel badge robot carries a small proof-of-identity key.',
  },
  'BSSQpWPmvuuk23LySpcRBQ7EzvBikZvR54UZMG6kKVLx': {
    name: 'Barbie Dogs', species: 'dog', motif: 'bow', secondary: 'heart', color: '#C26492', accent: '#FFD4E4',
    cue: 'Interpretation of the mint label. A rose poodle wears an oversized bow and a little heart charm.',
  },
  'CF97pGa5aNhXYkERsYLbAZ1wyk6cSFrfKhd1ansRD3So': {
    name: 'Dragon', species: 'dragon', motif: 'flame', secondary: 'whisker', color: '#9F392D', accent: '#FFCD62',
    cue: 'Interpretation of the exact Dragon and MuShu labels. A long red dragon trails flame and sweeping golden whiskers.',
  },
  'CVs9nRMwjQ6MCdy7FY17UBPqfvUc5xu3DUiMEg4Vx4Fn': {
    name: 'Super Dawg', species: 'dog', motif: 'cape', secondary: 'bolt', color: '#4556AB', accent: '#FF925F',
    cue: 'Interpretation of Super Dawg. A broad-eared rescue dog wears a windblown cape and a bright lightning patch.',
  },
  'DVuaDuQdPZ6H49inC2Xoyx7BpLAAJTPPChSfHuGpy8X4': {
    name: 'Planktos', species: 'jellyfish', motif: 'antenna', secondary: 'bubble', color: '#2A7190', accent: '#A5F5E5',
    cue: 'Interpretation of Planktos. A translucent drifting jelly has filament antennae and small bubble beads.',
  },
  'DgV8BGSF2sDbEP2Ck8ERQF35eV8jDdra8wpv5K8cvd4H': {
    name: 'Disagree: Opinions.fun is terrible idea', species: 'octopus', motif: 'speech', secondary: 'cross', color: '#78613E', accent: '#ECDD84',
    cue: 'Interpretation of the XTERRIBLE label. A debating octopus raises a speech bubble and crosses two of its arms.',
  },
  'DsCH1hajo6nPAeBHKg4Y5MA7tQqee98KVr9YgWrZouTW': {
    name: 'Agree: OpenAI is overrated', species: 'frog', motif: 'checkmark', secondary: 'speech', color: '#658143', accent: '#C7F259',
    cue: 'Interpretation of the OGPT label. An emphatic green frog lifts a checkmark beside its round speech bubble.',
  },
  'E9TH58MePPnzoULVX2RtcaFfVNSBtAuC3dArdsKdsmb': {
    name: 'SMB', species: 'beetle', motif: 'stripe', secondary: 'stamp', color: '#624584', accent: '#F2A668',
    cue: 'Interpretation of the SMB initials. Three enamel stripes cross a beetle shell like a compact maker’s stamp.',
  },
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': {
    name: 'USD Coin', species: 'turtle', motif: 'ring', secondary: 'shield', color: '#367DB2', accent: '#CFEDFF',
    cue: 'Circle lists this exact USDC mint. The existing blue shell and circular rim inspire a compact, shield-backed turtle.',
    source: 'https://developers.circle.com/stablecoins/usdc-contract-addresses',
  },
  'FNqJtYs7rsP1H9GXWTtc5VnDoL2GhXEUKhYN46EEpump': {
    name: 'h2w6gm6jz', species: 'ghost', motif: 'code', secondary: 'pixel', color: '#344453', accent: '#69CD99',
    cue: 'Interpretation of the alphanumeric mint label. A terminal ghost has alternating glyph marks and a pixel fringe.',
  },
  'FeaLEarmzKwZzNai5qJYH6CRVJ7T9bYhxVdhS76bQi4n': {
    name: 'Moneys', species: 'hamster', motif: 'pouch', secondary: 'coin', color: '#96673E', accent: '#63DE9D',
    cue: 'Interpretation of the Moneys and AKUMULAT labels. A hoarding hamster has an overfilled pouch and a loose coin.',
  },
  'FgtMXHSa6YJfQYNncecE73mGq8oTcC2Cr48481NVpump': {
    name: 'most valuable asset', species: 'snail', motif: 'hourglass', secondary: 'spiral', color: '#84685D', accent: '#EBC385',
    cue: 'Interpretation of the time ticker. A slow snail carries an hourglass inside its spiral shell.',
  },
  'FjgXCL8ov5BkvZGoY2QthvhUmx82mVkSmhni6nCJpump': {
    name: 'TolyBot', species: 'robot', motif: 'antenna', secondary: 'circuit', color: '#40326B', accent: '#52E7B8',
    cue: 'Interpretation of the Bot suffix. A narrow rover with tall twin antennae and green circuit traces suggests a roaming machine.',
  },
  'Fxgdfsy1Z5Mvh53o69s2Ev6TGxtAJ1RQ5RJ5moCpKmQZ': {
    name: 'sealwifhat', species: 'seal', motif: 'knit-hat', secondary: 'shell', color: '#688291', accent: '#F3A0AA',
    cue: 'Interpretation of sealwifhat. A gray seal wears a pink fitted cap over short flippers and carries a white beach shell.',
  },
  'G7zLbVH4BuFxtBHS35LckPrFaPv1ee7cbE8gBQogAXxC': {
    name: 'Humpty Alexander Dumpty', species: 'egg', motif: 'crown', secondary: 'crack', color: '#E0CCA3', accent: '#9A472D',
    cue: 'Interpretation of the Humpty name. A russet-crowned egg shows a visible repaired crack across its shell.',
  },
  'Guqv7TTCuTy2ehYNrdaht82xXxHvTbKu9tPAP7hVfiYR': {
    name: 'MVP #1584', species: 'bear', motif: 'medal', secondary: 'chain', color: '#446647', accent: '#F3C364',
    cue: 'The numbered mint metadata specifies green behind the subject and rapper chains. A team captain bear wears a gold medal chain.',
    source: 'https://assets.thirdtimegames.com/mvp/1584.json',
  },
  'H5Xa7V1kJBv7TcoBZdBtG6rjqH6C3HBt2Y9vqUzaDKoS': {
    name: 'Arcade Mint Pass', species: 'chick', motif: 'arcade', secondary: 'ticket', color: '#B38A42', accent: '#E69BFC',
    cue: 'Interpretation of Arcade Mint Pass. A small arcade attendant chick stands on a joystick base and holds a perforated ticket.',
  },
  'Hp2JpwkfTT8EdLevKhqQPcZT1utLdiZXHfbNHinHAwa6': {
    name: 'BEMO', species: 'robot', motif: 'screen', secondary: 'button', color: '#28777D', accent: '#E4A379',
    cue: 'Interpretation of the BEMO label. A rounded desk console has a broad screen mask and three copper buttons.',
  },
  'HqPt7YfRnSBuGdPPRXgEG9qVQTCcPJx4D58uAzFJH23e': {
    name: 'Benny', species: 'frog', motif: 'goggles', secondary: 'stripe', color: '#355C51', accent: '#F4B393',
    cue: 'The mint metadata calls Benny the breakaway token. Low racing goggles and a slide stripe give this frog a drifting stance.',
    source: 'https://storage.googleapis.com/drifters-og/benny.json',
  },
  'HsSyyhKHU1SKuRKwkemtirk4LAySpvXBuEaowdhBwgho': {
    name: 'Chapter 2 - Emerald', species: 'scarab', motif: 'emerald', secondary: 'leaf', color: '#22644C', accent: '#84EEA0',
    cue: 'A low emerald scarab carries a rectangular green crystal under a split leaf shell. The mint metadata names the gemstone.',
    source: 'https://updg8.com/jsondata/HsSyyhKHU1SKuRKwkemtirk4LAySpvXBuEaowdhBwgho',
  },
  'JBd7BTvDcveVwbbh8ZZDrE6gxqZ39YwK27GFc6eEdQcA': {
    name: 'Blinks Minihack', species: 'firefly', motif: 'spark', secondary: 'link', color: '#5F386E', accent: '#F7E867',
    cue: 'Interpretation of Blinks Minihack. A little firefly blinks through a pair of soldered loops on its glowing tail.',
  },
  'SENDdRQtYMWaQrBroBrJ2Q53fgVuq95CV9UPGEvpCxa': {
    name: 'Send', species: 'bird', motif: 'paper-plane', secondary: 'arrow', color: '#284A74', accent: '#FB7257',
    cue: 'Interpretation of the Send label. A narrow courier bird folds its wings into a paper plane and trails an arrow.',
  },
  'STEAK3frqdoKybo3R8LU85BcfajYd7dVEHiYVBcD3rG': {
    name: 'STEAK', species: 'dinosaur', motif: 'steak', secondary: 'grill', color: '#8E3B3D', accent: '#F7B98E',
    cue: 'Interpretation of the STEAK label. A short dinosaur carries a marbled cut with diagonal grill marks.',
  },
  'V8eCXeC1ywBoJoVRcDmSPSKmTKBw8q2NX6Enc7d2EM6': {
    name: 'Cruzader WL', species: 'turtle', motif: 'shield', secondary: 'ribbon', color: '#594953', accent: '#D5BCC1',
    cue: 'Interpretation of Cruzader WL. A compact armored turtle carries a broad shield and a pale invitation ribbon.',
  },
  'VVWAy5U2KFd1p8AdchjUxqaJbZPBeP5vUQRZtAy8hyc': {
    name: 'Flip gg | #1 Lootbox Game', species: 'raccoon', motif: 'dice', secondary: 'gift', color: '#463455', accent: '#E6B45E',
    cue: 'Interpretation of the lootbox label. A masked raccoon rolls a die beside a small wrapped box.',
  },
  'eL5fUxj2J4CiQsmW85k5FG9DvuQjjUoBHoQBi2Kpump': {
    name: 'Unicorn Fart Dust', species: 'unicorn', motif: 'cloud', secondary: 'star', color: '#A960AA', accent: '#B9F6DB',
    cue: 'Interpretation of the unicorn label. A horned pony trails a mint-colored puff full of little stars.',
  },
  'mtEA3SNiP3UaN2DGdF2TUhshtrsdpKDUqcH4Bz44Y39': {
    name: 'Solana Cancun Upgrade Coin', species: 'lizard', motif: 'sun', secondary: 'zigzag', color: '#3B7A70', accent: '#FFAE3C',
    cue: 'Interpretation of the Cancun word in the exact label. A sunny beach lizard has a zigzag back and a warm sun disk.',
  },
  'zBTCug3er3tLyffELcvDNrKkCymbPWysGcWihESYfLg': {
    name: 'zBTC', species: 'whale', motif: 'coin', secondary: 'chain', color: '#264C70', accent: '#F1A054',
    cue: 'The mint points to zBTC metadata describing a link to Bitcoin. A deep-blue carrier whale holds an orange coin in a short chain harness.',
    source: 'https://raw.githubusercontent.com/CapitalLayer/zbtc-metadata/main/metadata.json',
  },

  // Catalogue residents keep their authored anatomy. These profiles preserve the
  // same identity if a wallet view needs a profile for their mint.
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263': {
    name: 'Bonk', species: 'dog', motif: 'bonk-fan', secondary: 'star', color: '#F19B06', accent: '#FF0000',
    cue: 'The exact BONK mint is a Shiba familiar carrying the published fan of three separated red exclamation marks.',
    source: 'https://brand.bonkcoin.com/',
  },
  'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3': {
    name: 'Seeker', species: 'owl', motif: 'shield', secondary: 'antenna', color: '#563F80', accent: '#72E9BD',
    cue: 'A violet lookout owl carries a jade shield and a radio antenna, a nod to the Guardians who secure Solana Mobile.',
    source: 'https://solanamobile.com/skr',
  },
  'So11111111111111111111111111111111111111112': {
    name: 'Wrapped SOL', species: 'fish', motif: 'ribbon', secondary: 'wave', color: '#367974', accent: '#C4A0F9',
    cue: 'Solana documents this exact wrapped SOL mint. The native shore runner and its bundled SOL anatomy stay separate from the wrapped fish.',
    source: 'https://solana.com/docs/tokens/basics/sync-native',
  },
};

export const IDENTITY_PROFILES = Object.freeze(Object.fromEntries(Object.entries(art).map(([mint, profile]) => [
  mint, Object.freeze({ ...profile, source: profile.source ?? explorer(mint) }),
])));
