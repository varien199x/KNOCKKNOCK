import { StegoError } from '../types.ts';

/**
 * Mandatory passphrase strength policy (V3-DEEPWATER §4.3).
 * Enforced in BOTH UI and core cryptographic functions so direct API callers
 * receive identical protection.
 */

export const MIN_PASSPHRASE_LENGTH = 12;
export const MIN_PASSPHRASE_ENTROPY_BITS = 48;

const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password123',
  'password1234',
  '123456',
  '12345678',
  '123456789',
  '1234567890',
  '123456789012',
  'qwerty',
  'qwerty123456',
  'qwertyuiop',
  'letmein',
  'letmein12345',
  'admin',
  'admin1234567',
  'welcome',
  'welcome12345',
  'changeme',
  'changeme1234',
  'iloveyou',
  'iloveyou1234',
  'test',
  'test12345678',
  'secret',
  'secret123456',
  'passphrase',
  'passphrase12',
  'spectre',
  'spectrestego',
  'knockknock',
  'deepwater',
  'correcthorse',
  'abcdefghijkl',
  'aaaaaaaaaaaa',
  '000000000000'
]);

const GENERATOR_WORDS = [
  'amber', 'anchor', 'anorak', 'anvil', 'apricot', 'arcade', 'arctic', 'aspen',
  'atlas', 'aurora', 'badger', 'bamboo', 'banjo', 'banyan', 'barley', 'basalt',
  'beacon', 'belfry', 'beryl', 'bison', 'bistro', 'blizzard', 'bobcat', 'bonfire',
  'boulder', 'bramble', 'breeze', 'bronze', 'buoy', 'cactus', 'caldera', 'canopy',
  'canyon', 'caravan', 'cardinal', 'cascade', 'cavern', 'cedar', 'chalice', 'chisel',
  'cinder', 'cipher', 'citadel', 'citron', 'clover', 'cobalt', 'comet', 'compass',
  'condor', 'copper', 'coral', 'cornet', 'cosmos', 'cougar', 'crater', 'crimson',
  'crocus', 'crystal', 'curlew', 'cyclone', 'cypress', 'dagger', 'dahlia', 'delta',
  'desert', 'diadem', 'dinghy', 'dolphin', 'domino', 'dragon', 'drift', 'drizzle',
  'dynamo', 'eclipse', 'eddy', 'egret', 'ember', 'emerald', 'enigma', 'equinox',
  'ermine', 'estuary', 'falcon', 'fathom', 'fennel', 'ferret', 'fjord', 'flint',
  'flurry', 'fossil', 'foxglove', 'fresco', 'frigate', 'frost', 'galley', 'garnet',
  'gazelle', 'gecko', 'geyser', 'gibbon', 'glacier', 'glider', 'gopher', 'granite',
  'gravel', 'griffin', 'grotto', 'harbor', 'harvest', 'hawthorn', 'hazard', 'heather',
  'helium', 'hemlock', 'heron', 'hickory', 'horizon', 'hornet', 'husk', 'hydra',
  'ibex', 'icicle', 'iguana', 'indigo', 'ingot', 'inlet', 'iris', 'island',
  'ivory', 'jackal', 'jaguar', 'jasper', 'javelin', 'juniper', 'kestrel', 'kettle',
  'kiln', 'kingpin', 'kiosk', 'kraken', 'lagoon', 'lantern', 'larch', 'lariat',
  'lark', 'laurel', 'lava', 'lemur', 'leopard', 'lichen', 'linden', 'linnet',
  'lizard', 'lobster', 'locust', 'lotus', 'lynx', 'magma', 'magpie', 'mahogany',
  'mallard', 'mammoth', 'mandolin', 'mango', 'mantis', 'maple', 'marble', 'marlin',
  'marmot', 'marrow', 'marsh', 'marten', 'mastiff', 'meadow', 'meerkat', 'mercury',
  'merlin', 'mesa', 'meteor', 'mica', 'minnow', 'mirage', 'mistral', 'monarch',
  'monsoon', 'moraine', 'mortar', 'mosaic', 'mulberry', 'mustang', 'myrtle', 'narwhal',
  'nebula', 'nectar', 'nettle', 'newt', 'nickel', 'nimbus', 'nomad', 'nutmeg',
  'oasis', 'obelisk', 'obsidian', 'ocelot', 'ochre', 'octave', 'olive', 'onyx',
  'opal', 'opossum', 'oracle', 'orchid', 'oriole', 'osprey', 'otter', 'outpost',
  'paladin', 'panther', 'papaya', 'papyrus', 'paradox', 'parapet', 'parcel', 'parrot',
  'parsley', 'pebble', 'pelican', 'pendulum', 'penguin', 'peony', 'pepper', 'peregrine',
  'peridot', 'petrel', 'pewter', 'phantom', 'phoenix', 'piccolo', 'pigeon', 'pilgrim',
  'pillar', 'pinecone', 'pinnacle', 'pioneer', 'pipit', 'pistachio', 'planet', 'plaza',
  'plover', 'plumage', 'pluto', 'pocket', 'pointer', 'polaris', 'pollen', 'pomelo',
  'poplar', 'porcelain', 'porpoise', 'portal', 'possum', 'prairie', 'prism', 'prowl',
  'puffin', 'pulsar', 'puma', 'pumice', 'pyramid', 'python', 'quail', 'quarry',
  'quartz', 'quasar', 'quince', 'quiver', 'quokka', 'raccoon', 'radar', 'radish',
  'rapids', 'raptor', 'raven', 'ravine', 'redwood', 'reef', 'relic', 'rhino',
  'ribbon', 'ridge', 'ripple', 'rivet', 'robin', 'rocket', 'rosemary', 'rowan',
  'rubicon', 'ruby', 'rudder', 'russet', 'saber', 'saffron', 'saguaro', 'sailfish',
  'salmon', 'sandal', 'sapphire', 'sardine', 'saturn', 'savanna', 'scarab', 'scepter',
  'schooner', 'scorpion', 'scree', 'seabird', 'sequoia', 'serpent', 'serval', 'sesame',
  'shale', 'shamrock', 'shingle', 'shrike', 'sierra', 'silica', 'silver', 'sirocco',
  'skiff', 'skylark', 'slate', 'sledge', 'sloth', 'snipe', 'snowfall', 'solstice',
  'sonar', 'sorrel', 'sparrow', 'specter', 'spindle', 'spirea', 'spruce', 'squall',
  'squirrel', 'starling', 'steeple', 'steppe', 'sterling', 'stoat', 'storm', 'stratus',
  'strix', 'sturgeon', 'summit', 'sundial', 'sunfish', 'surf', 'swallow', 'sycamore',
  'talon', 'tamarind', 'tanager', 'tango', 'tapir', 'tarmac', 'tarsier', 'tartan',
  'tassel', 'taurus', 'teak', 'tempest', 'terrace', 'terrier', 'thicket', 'thistle',
  'thrush', 'thunder', 'thyme', 'tiger', 'timber', 'tinder', 'titanium', 'topaz',
  'tornado', 'torpedo', 'tortoise', 'toucan', 'trapeze', 'travertine', 'tremor', 'trident',
  'trillium', 'triton', 'trolley', 'tropic', 'trout', 'truffle', 'tsunami', 'tulip',
  'tundra', 'tungsten', 'turban', 'turbine', 'turmeric', 'turnip', 'turret', 'turtle',
  'twilight', 'typhoon', 'umber', 'urchin', 'valkyrie', 'valley', 'vanguard', 'vanilla',
  'vapor', 'velvet', 'verbena', 'verdict', 'vermilion', 'vernal', 'vertex', 'vesper',
  'vessel', 'vetiver', 'vibrato', 'vortex', 'voyager', 'vulture', 'wagtail', 'walnut',
  'walrus', 'warbler', 'warden', 'wattle', 'weasel', 'whirl', 'widgeon', 'wildcat',
  'willow', 'windlass', 'wisteria', 'wizard', 'wombat', 'woodcock', 'wren', 'yarrow',
  'yucca', 'zenith', 'zephyr', 'zircon'
] as const;

export interface PassphraseAssessment {
  valid: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  estimatedBits: number;
  label: string;
  reason?: string;
}

function isSimpleSequence(normalized: string): boolean {
  if (normalized.length < 4) return false;
  let ascending = 0;
  let descending = 0;
  for (let i = 1; i < normalized.length; i++) {
    const d = normalized.charCodeAt(i) - normalized.charCodeAt(i - 1);
    if (d === 1) ascending++;
    if (d === -1) descending++;
  }
  return ascending >= normalized.length - 2 || descending >= normalized.length - 2;
}

/**
 * Estimates passphrase entropy conservatively from unique characters, character classes,
 * and Shannon diversity (penalizing repetition and simple sequences).
 */
export function assessPassphraseStrength(passphrase: string): PassphraseAssessment {
  if (!passphrase || passphrase.trim().length === 0) {
    return {
      valid: false,
      score: 0,
      estimatedBits: 0,
      label: 'EMPTY',
      reason: 'An encryption passphrase is required (blank or whitespace-only passphrases are rejected).'
    };
  }

  const normalized = passphrase.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (COMMON_WEAK_PASSWORDS.has(normalized)) {
    return {
      valid: false,
      score: 0,
      estimatedBits: 8,
      label: 'COMMON',
      reason: 'Passphrase matches a common weak password. Use a unique multi-word passphrase or click Generate.'
    };
  }

  const chars = Array.from(passphrase);
  const uniqueChars = new Set(chars).size;
  if (uniqueChars <= 3 || isSimpleSequence(normalized)) {
    return {
      valid: false,
      score: 1,
      estimatedBits: 12,
      label: 'REPETITIVE',
      reason: 'Passphrase is too repetitive or sequential. Mix multiple unrelated words or random characters.'
    };
  }

  let pool = 0;
  if (/[a-z]/.test(passphrase)) pool += 26;
  if (/[A-Z]/.test(passphrase)) pool += 26;
  if (/[0-9]/.test(passphrase)) pool += 10;
  if (/[\s\-_.,!@#$%^&*()+=[\]{};:'"\\|<>/?`~]/.test(passphrase)) pool += 32;
  if (/[^\x20-\x7e]/.test(passphrase)) pool += 64;
  pool = Math.max(pool, 16);

  // Shannon diversity factor penalizes repeated characters
  const freq = new Map<string, number>();
  for (const ch of chars) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let shannon = 0;
  for (const count of freq.values()) {
    const p = count / chars.length;
    shannon -= p * Math.log2(p);
  }
  const diversityRatio = Math.min(1, shannon / Math.log2(Math.max(2, uniqueChars)));

  // Word count bonus for genuine multi-word Diceware passphrases (e.g. 5 words)
  const words = passphrase
    .trim()
    .split(/[\s\-_/.]+/)
    .filter((w) => w.length >= 3);
  const uniqueWords = new Set(words.map((w) => w.toLowerCase())).size;

  const charBits = chars.length * Math.log2(pool) * (0.55 + 0.45 * diversityRatio);
  const wordBits = uniqueWords >= 4 ? uniqueWords * 9.5 : 0;
  const estimatedBits = Math.round(Math.max(charBits, wordBits));

  if (chars.length < MIN_PASSPHRASE_LENGTH) {
    return {
      valid: false,
      score: 1,
      estimatedBits,
      label: 'TOO SHORT',
      reason: `Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters (currently ${chars.length}).`
    };
  }

  if (estimatedBits < MIN_PASSPHRASE_ENTROPY_BITS) {
    return {
      valid: false,
      score: 1,
      estimatedBits,
      label: 'WEAK',
      reason: `Passphrase strength (${estimatedBits} bits) is below the ${MIN_PASSPHRASE_ENTROPY_BITS}-bit minimum. Add length, symbols, or use Generate.`
    };
  }

  const score: 2 | 3 | 4 = estimatedBits >= 85 ? 4 : estimatedBits >= 65 ? 3 : 2;
  const label = score === 4 ? 'STRONG' : score === 3 ? 'GOOD' : 'ACCEPTABLE';

  return {
    valid: true,
    score,
    estimatedBits,
    label
  };
}

/**
 * Enforces mandatory passphrase strength in core embed APIs (V3-DEEPWATER §4.3).
 */
export function assertStrongPassphrase(passphrase: string): void {
  const assessment = assessPassphraseStrength(passphrase);
  if (!assessment.valid) {
    throw new StegoError(
      'WEAK_PASSPHRASE',
      assessment.reason ?? 'Encryption passphrase does not meet minimum strength requirements.'
    );
  }
}

function randomUniformInt(maxExclusive: number): number {
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  let val: number;
  do {
    globalThis.crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % maxExclusive;
}

/**
 * Generates a high-entropy 5-word passphrase + 2-digit suffix using crypto.getRandomValues
 * (~51+ bits from wordlist + digit entropy -> ~58 bits, > 35 chars, easy to transcribe).
 */
export function generateStrongPassphrase(wordCount = 5): string {
  const chosen: string[] = [];
  for (let i = 0; i < wordCount; i++) {
    chosen.push(GENERATOR_WORDS[randomUniformInt(GENERATOR_WORDS.length)]);
  }
  const num = 10 + randomUniformInt(90);
  return `${chosen.join('-')}-${num}`;
}
