// Pure: the deck pets (cat, dog, gecko, robot) as pixel art. Every sprite is 16 x 14 pixels facing
// right ('.' is clear; each other letter is a colour from its animal's palette) and is drawn at 4x.
// Each animal has the same poses: sit (idle), blink, fidget (a small idle move), walk1..walk4, sleep1/2
// (breathing), happy and alert. Effects (heart, z, sparkle, bang, puff) float above them.

export const PETS = ['cat', 'dog', 'gecko', 'robot'];
export const SCALE = 4, W = 16, H = 14;

const PALETTES = {
  cat:   { k: [43, 35, 32], o: [244, 162, 89], s: [217, 130, 43], w: [255, 243, 227], p: [255, 158, 176], e: [43, 35, 32], g: [120, 200, 90] },
  dog:   { k: [43, 35, 32], w: [255, 246, 232], b: [168, 102, 52], d: [120, 70, 35], n: [43, 35, 32], p: [255, 122, 138], e: [43, 35, 32] },
  gecko: { k: [33, 60, 30], g: [108, 194, 74], d: [63, 143, 46], y: [185, 229, 140], e: [20, 20, 20], h: [255, 255, 255], p: [255, 110, 150] },
  robot: { k: [30, 33, 64], m: [168, 176, 196], l: [214, 220, 235], b: [94, 106, 210], e: [120, 230, 255], a: [47, 211, 107], r: [255, 90, 90], t: [60, 64, 80],
    y: [255, 214, 77], o: [255, 140, 50] },
};

// Each frame: 14 rows of 16 characters.
const FRAMES = {
  cat: {
    sit: [
      '................',
      '..........k...k.',
      '.........kpk.kpk',
      '.........koookok',
      '.........kooooo.',
      '.........koeoeok',
      '.........kowwwk.',
      '.........kwwpwk.',
      '..kk....kooowok.',
      '.kook..koosooook',
      '.ko.k.koosoooook',
      '.kook.koooosooo.',
      '..kook.kowokowk.',
      '...kkkkkkkkkkkk.',
    ],
    blink: null, // sit with closed eyes, made below
    fidget: [
      '................',
      '..........k...k.',
      '.........kpk.kpk',
      '.........koookok',
      '.........kooooo.',
      '.........koeoeok',
      '.........kowwwk.',
      'kk.......kwwpwk.',
      'kok.....kooowok.',
      '.kok...koosooook',
      '..kok.koosoooook',
      '..kok.koooosooo.',
      '...kook.kowokowk',
      '....kkkkkkkkkkk.',
    ],
    walk1: [
      '................',
      '...........k...k',
      '..........kpk.kp',
      'kk........koooko',
      'kok.......kooooo',
      '.kok......koeoeo',
      '..kokkkkkkkowwwk',
      '...koososoooowpk',
      '...kooooososooo.',
      '...kooooooooook.',
      '....kokkkkkkkok.',
      '....kok.....kok.',
      '...kwk.....kwk..',
      '................',
    ],
    walk2: [
      '................',
      '...........k...k',
      '..........kpk.kp',
      'kk........koooko',
      'kok.......kooooo',
      '.kok......koeoeo',
      '..kokkkkkkkowwwk',
      '...koososoooowpk',
      '...kooooososooo.',
      '...kooooooooook.',
      '....kkokkkkkokk.',
      '.....kok...kok..',
      '.....kwk...kwk..',
      '................',
    ],
    walk3: [
      '................',
      '...........k...k',
      '..........kpk.kp',
      '.kk.......koooko',
      '.kok......kooooo',
      '..kok.....koeoeo',
      '..kokkkkkkkowwwk',
      '...koososoooowpk',
      '...kooooososooo.',
      '...kooooooooook.',
      '....kkkokkkokkk.',
      '......kok.kok...',
      '......kwk.kwk...',
      '................',
    ],
    walk4: null, // walk2 again
    sleep1: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '.......kkkkkk...',
      '.....kkoosoooxk.',
      '....koosooooooko',
      '...koooososokpko',
      '..kooooooookkkoo',
      '..kosooooookkkko',
      '..kookkoooooookk',
      '...kkwwkkkkkkk..',
      '................',
    ],
    sleep2: null, // sleep1 one pixel flatter, made below
    happy: null,  // sit with ^ ^ eyes, made below
    alert: null,  // sit with wide eyes, made below
  },
  dog: {
    sit: [
      '................',
      '..........kkkk..',
      '.........kwwwwk.',
      '........kbkwewk.',
      '........kbkwwwnk',
      '........kbkwwwwk',
      '.........kkwppk.',
      '...k.....kwwwk..',
      '..kbk...kwwbwwk.',
      '..kbk..kwwbbbwk.',
      '...kbkkwwwbbwwk.',
      '....kwwwwwwwwwk.',
      '....kwk.kwkkwwk.',
      '....kkkkkkkkkkk.',
    ],
    blink: null,
    fidget: [
      '................',
      '..........kkkk..',
      '.........kwwwwk.',
      '........kbkwewk.',
      '........kbkwwwnk',
      '........kbkwwwwk',
      '.........kkwppk.',
      '.........kwwwk..',
      '.k......kwwbwwk.',
      'kbk....kwwbbbwk.',
      '.kbkkkkwwwbbwwk.',
      '..kkwwwwwwwwwwk.',
      '....kwk.kwkkwwk.',
      '....kkkkkkkkkkk.',
    ],
    walk1: [
      '................',
      '...........kkkk.',
      '..........kwwwwk',
      '.k.......kbkwewk',
      'kbk......kbkwwwn',
      '.kbk.....kbkwwwk',
      '..kbkkkkkkkkwppk',
      '...kwwbbbwwwwwk.',
      '...kwbbbbbwwwwk.',
      '...kwwbbbwwwwwk.',
      '....kwkkkkkkkwk.',
      '....kwk.....kwk.',
      '...kwk.....kwk..',
      '................',
    ],
    walk2: [
      '................',
      '...........kkkk.',
      '..........kwwwwk',
      'k........kbkwewk',
      'kbk......kbkwwwn',
      '.kbk.....kbkwwwk',
      '..kbkkkkkkkkwppk',
      '...kwwbbbwwwwwk.',
      '...kwbbbbbwwwwk.',
      '...kwwbbbwwwwwk.',
      '....kkwkkkkkwkk.',
      '.....kwk...kwk..',
      '.....kwk...kwk..',
      '................',
    ],
    walk3: [
      '................',
      '...........kkkk.',
      '..........kwwwwk',
      '..k......kbkwewk',
      '.kbk.....kbkwwwn',
      '.kbk.....kbkwwwk',
      '..kbkkkkkkkkwppk',
      '...kwwbbbwwwwwk.',
      '...kwbbbbbwwwwk.',
      '...kwwbbbwwwwwk.',
      '....kkkwkkkwkkk.',
      '......kwk.kwk...',
      '......kwk.kwk...',
      '................',
    ],
    walk4: null,
    sleep1: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '.........kkkk...',
      '.....kkkkwwwwk..',
      '...kkwwbbkbkxkk.',
      '..kwwwbbbkbkwwnk',
      '..kwwwwbbkbkwwwk',
      '.kbwwwwwwwkkwwk.',
      '.kkkkwwkkkkkkk..',
      '................',
    ],
    sleep2: null,
    happy: null,
    alert: null,
  },
  gecko: {
    sit: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '..........kkkk..',
      '.........kgggghk',
      '........kgggggek',
      '.kkk...kdgdgggkk',
      'kgdgk.kggdggygk.',
      'kdk.kkggdgggyyk.',
      'kgk..kgdggdgyk..',
      '.kgkkkkgkkkkgk..',
      '..kk..kgk..kgk..',
    ],
    blink: null,
    fidget: [
      '................',
      '................',
      '................',
      '................',
      '...........kkkk.',
      '..........kgggg.',
      '.........kgggggk',
      '........kdgggekp',
      '.kkk...kdgdgggk.',
      'kgdgk.kggdggygk.',
      'kdk.kkggdgggyyk.',
      'kgk..kgdggdgyk..',
      '.kgkkkkgkkkkgk..',
      '..kk..kgk..kgk..',
    ],
    walk1: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '..........kkkk..',
      '.........kgggghk',
      'k.......kgggggek',
      'dk.kkkkkdgdgggk.',
      'kgkggdggdggygyk.',
      '.kgdgggdgggyyk..',
      '..kk.kgk...kgkk.',
      '....kgk.....kgk.',
    ],
    walk2: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '..........kkkk..',
      '.........kgggghk',
      'kk......kgggggek',
      'dk.kkkkkdgdgggk.',
      'gkkggdggdggygyk.',
      'kkgdgggdgggyyk..',
      '...kgk.kgkkgk...',
      '....k...k..k....',
    ],
    walk3: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '..........kkkk..',
      '.........kgggghk',
      'k.......kgggggek',
      'dk.kkkkkdgdgggk.',
      'kgkggdggdggygyk.',
      '.kgdgggdgggyyk..',
      '..kgkk...kgk....',
      '.kgk....kgk.....',
    ],
    walk4: null,
    sleep1: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '..........kkkk..',
      '.kkkk...kkgggggk',
      'kgdggkkkgdggxggk',
      'kdk.kggdgggdgyyk',
      'kgkkkgdgggdgyyk.',
      '.kk..kkkkkkkkk..',
    ],
    sleep2: null,
    happy: null,
    alert: null,
  },
  robot: {
    sit: [
      '.........a......',
      '.........k......',
      '......kkkkkkkk..',
      '.....kllllllllk.',
      '.....klkkkkkklk.',
      '.....klkeekeekk.',
      '.....klkkkkkklk.',
      '.....kllllllllk.',
      '......kkkkkkkk..',
      '.......kmbbmk...',
      '......kmmbbmmk..',
      '......kmmmmmmk..',
      '.....ktttkktttk.',
      '.....ktktkktktk.',
    ],
    blink: null,
    fidget: [
      '..........a.....',
      '.........k......',
      '......kkkkkkkk..',
      '.....kllllllllk.',
      '.....klkkkkkklk.',
      '.....klkkeekeek.',
      '.....klkkkkkklk.',
      '.....kllllllllk.',
      '......kkkkkkkk..',
      '.......kmbbmk...',
      '......kmmbbmmk..',
      '......kmmmmmmk..',
      '.....ktttkktttk.',
      '.....ktktkktktk.',
    ],
    walk1: [
      '..........a.....',
      '.........k......',
      '......kkkkkkkk..',
      '.....kllllllllk.',
      '.....klkkkkkklk.',
      '.....klkkeekeek.',
      '.....klkkkkkklk.',
      '.....kllllllllk.',
      '......kkkkkkkk..',
      '.......kmbbmk...',
      '......kmmbbmmk..',
      '......kmmmmmmk..',
      '.....ktttkktttk.',
      '.....kktkkkktkk.',
    ],
    walk2: [
      '.........a......',
      '.........k......',
      '......kkkkkkkk..',
      '.....kllllllllk.',
      '.....klkkkkkklk.',
      '.....klkkeekeek.',
      '.....klkkkkkklk.',
      '.....kllllllllk.',
      '......kkkkkkkk..',
      '.......kmbbmk...',
      '......kmmbbmmk..',
      '......kmmmmmmk..',
      '.....ktttkktttk.',
      '.....ktktkktktk.',
    ],
    walk3: [
      '........a.......',
      '.........k......',
      '......kkkkkkkk..',
      '.....kllllllllk.',
      '.....klkkkkkklk.',
      '.....klkkeekeek.',
      '.....klkkkkkklk.',
      '.....kllllllllk.',
      '......kkkkkkkk..',
      '.......kmbbmk...',
      '......kmmbbmmk..',
      '......kmmmmmmk..',
      '.....ktttkktttk.',
      '.....kkktkkkktk.',
    ],
    walk4: null,
    sleep1: [
      '................',
      '.........k......',
      '......kkkkkkkk..',
      '.....kllllllllk.',
      '.....klkkkkkklk.',
      '.....klkxxkxxlk.',
      '.....klkkkkkklk.',
      '.....kllllllllk.',
      '......kkkkkkkk..',
      '.......kmbbmk...',
      '......kmmbbmmk..',
      '......kmmmmmmk..',
      '.....ktttkktttk.',
      '.....ktktkktktk.',
    ],
    sleep2: null,
    happy: null,
    alert: null,
  },
};

// Effects floating above a pet: 5 x 5, own colours.
const FX_COLORS = { r: [255, 92, 120], R: [255, 160, 180], w: [255, 255, 255], y: [242, 201, 76], Y: [255, 236, 150], o: [255, 166, 77], g: [200, 205, 215] };
export const EFFECTS = {
  heart: ['.r.r.', 'rRrrr', 'rrrrr', '.rrr.', '..r..'],
  z: ['wwww.', '..w..', '.w...', 'wwww.', '.....'],
  sparkle: ['..y..', '.yYy.', 'yYYYy', '.yYy.', '..y..'],
  bang: ['..o..', '..o..', '..o..', '.....', '..o..'],
  question: ['.ww..', 'w..w.', '..w..', '.....', '..w..'],
  note: ['..yy.', '..y.y', '..y..', 'yyy..', 'yy...'],
  dust: ['.....', '.....', '.g.g.', 'g.g.g', '.....'],
  puff1: ['.....', '.ggg.', 'gwwwg', '.ggg.', '.....'],
  puff2: ['.g.g.', 'g...g', '.....', 'g...g', '.g.g.'],
};

// Derived poses:
//   blink: eyes closed. happy: content, eyes closed (the robot's eyes glow green). alert: the plain sit.
//   walk4 repeats walk2 (legs pass twice per stride). sleep2: sleep1 a pixel flatter (breathing).
//   crouch: squashed two pixels (winding up a jump, landing, a play bow). jump: legs tucked, mid-air.
//   bob: the sit lifted two pixels (the gecko's push-ups, a little bounce).
//   cat groom: a paw raised to its face. robot beep: antenna light red. robot scan: eyes to the left.
const swapEyes = (rows, to) => rows.map(r => r.replace(/e/g, to));
const squash = (rows, n) => [...Array(n).fill('................'), ...rows.slice(0, 6), ...rows.slice(6 + n)];
const lift = (rows, n) => [...rows.slice(n), ...Array(n).fill('................')];
for (const [pet, f] of Object.entries(FRAMES)) {
  f.blink = swapEyes(f.sit, pet === 'robot' ? 'x' : 'k');
  f.happy = swapEyes(f.sit, pet === 'robot' ? 'a' : 'k');
  f.alert = f.sit;
  f.walk4 = f.walk2;
  f.sleep2 = ['................', ...f.sleep1.slice(0, 9), ...f.sleep1.slice(10)];
  f.crouch = squash(f.sit, 2);
  f.jump = f.walk3;
  f.bob = lift(f.sit, 2);
}
// The dog's gallop, four frames: its head and body stay put (rows 0-9) while slim legs stretch out,
// gather under its belly, push off and reach forward.
const DOG_BODY = [
  '................',
  '...........kkkk.',
  '..........kwwwwk',
  '.k.......kbkwewk',
  'kbk......kbkwwwn',
  '.kbk.....kbkwwwk',
  '..kbkkkkkkkkwppk',
  '...kwwbbbwwwwwk.',
  '...kwbbbbbwwwwk.',
  '...kwwbbbwwwwwk.',
];
FRAMES.dog.run1 = [...DOG_BODY, '...kwkkkkkkkwk..', '..kw.......kw...', '.kw.........kw..', '.k...........kk.']; // stretched
FRAMES.dog.run2 = [...DOG_BODY, '....kwkkkkkwk...', '.....kw...kw....', '......kw.kw.....', '.......k.k......']; // gathered
FRAMES.dog.run3 = [...DOG_BODY, '....kwkkkkkkwk..', '....kw.....kw...', '...kw.....kw....', '...k......k.....']; // pushing off
FRAMES.dog.run4 = [...DOG_BODY, '....kwkkkkkkwk..', '.....kw.....kw..', '.....kw......kw.', '.....k........k.']; // reaching
// A real leap tilts: rising, the front is up and the back legs trail; coming down, the front legs reach
// for the ground and the back end is up. Both are the stretched gallop frame, tilted (each column moved
// up or down by its distance from the middle, kept inside the 14 rows).
function tiltRows(rows, k) {
  const placed = [];
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') placed.push([x, y - Math.round((x - 7.5) * k), c]); }));
  const top = Math.min(...placed.map(p => p[1])), bottom = Math.max(...placed.map(p => p[1]));
  const shift = top < 0 ? -top : bottom > H - 1 ? H - 1 - bottom : 0;
  const out = Array.from({ length: H }, () => Array(W).fill('.'));
  for (const [x, y, c] of placed) if (y + shift >= 0 && y + shift < H) out[y + shift][x] = c;
  return out.map(r => r.join(''));
}
FRAMES.dog.leapUp = tiltRows(FRAMES.dog.run1, 0.3);
FRAMES.dog.leapDown = tiltRows(FRAMES.dog.run1, -0.3);
FRAMES.dog.land = FRAMES.dog.run2;
// The robot rolls on two round wheels whose hubs turn; on its jetpack the wheels tuck in and flames flicker.
// Centred treads under the body (the head spans columns 5-14); rolling, the rollers alternate.
const TREADS = ['.....kttttttttk.', '.....kmtmtmtmtk.', '......kkkkkkkk..'];
for (const [name, rows] of Object.entries(FRAMES.robot)) {
  if (Array.isArray(rows) && rows.length === 14) FRAMES.robot[name] = [...rows.slice(0, 11), ...TREADS];
}
FRAMES.robot.walk1 = [...FRAMES.robot.walk1.slice(0, 11), TREADS[0], '.....ktmtmtmtmk.', TREADS[2]];
FRAMES.robot.walk3 = [...FRAMES.robot.walk3.slice(0, 11), ...TREADS];
FRAMES.robot.jet1 = [...FRAMES.robot.sit.slice(0, 11), '......kkkkkkkk..', '......kyk..kyk..', '.......o....o...'];
FRAMES.robot.jet2 = [...FRAMES.robot.sit.slice(0, 11), '......kkkkkkkk..', '......kok..kok..', '......y.y..y.y..'];
FRAMES.cat.groom = FRAMES.cat.blink.map((r, i) => (i === 7 ? '........kwwwpwk.' : i === 8 ? '..kk...kwwoowok.' : r));
FRAMES.robot.beep = FRAMES.robot.sit.map((r, i) => (i === 0 ? r.replace('a', 'r') : r));
FRAMES.robot.scan = FRAMES.robot.sit.map(r => r.replace('klkeekeekk', 'kleekeekkk'));

// A frame as pixels: rows of [r, g, b] | null, mirrored when the pet faces left.
export function frame(pet, pose, left = false) {
  const rows = FRAMES[pet]?.[pose] ?? FRAMES[pet].sit;
  const pal = PALETTES[pet];
  return rows.map(row => {
    const px = [...row.padEnd(W, '.').slice(0, W)].map(ch => (ch === 'x' ? pal.k : pal[ch] ?? null));
    return left ? px.reverse() : px;
  });
}
export const effect = name => (EFFECTS[name] ?? EFFECTS.sparkle).map(row => [...row].map(ch => FX_COLORS[ch] ?? null));

// Turning a sprite for climbing: on a wall its feet face the wall, on the ceiling they face up.
export const rotateCW = rows => rows[0].map((_, x) => rows.map(r => r[x]).reverse());
export const rotateCCW = rows => rows[0].map((_, x) => rows.map(r => r[r.length - 1 - x]));
export const flipV = rows => [...rows].reverse();
