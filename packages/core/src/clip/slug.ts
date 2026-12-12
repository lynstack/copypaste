/** The pattern a clip name matches, which the schema enforces on `clips.slug`. */
export const SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;

/** Turns free text into a clip-name candidate; the result may still fail `isValidSlug`. */
export function normalizeSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Matches `SLUG_PATTERN`, as the schema checks. No name is reserved: a clip's name is only ever in
 * its link's fragment (`clipAddressPath`), never a path the site serves.
 */
export function isValidSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug);
}

// prettier-ignore
const ADJECTIVES = [
  "amber", "ancient", "autumn", "bold", "brave", "bright", "brisk", "calm", "clever", "cosmic",
  "crimson", "crisp", "curious", "dapper", "daring", "dusty", "eager", "early", "electric", "emerald",
  "fancy", "fierce", "fluffy", "frosty", "gentle", "giant", "glossy", "golden", "graceful", "grand",
  "happy", "hidden", "hollow", "humble", "icy", "jolly", "keen", "kind", "lively", "lone",
  "lucky", "lunar", "mellow", "merry", "misty", "modern", "noble", "nimble", "odd", "olive",
  "pale", "patient", "plucky", "polite", "proud", "quick", "quiet", "rapid", "rare", "restless",
  "rosy", "royal", "rustic", "sandy", "secret", "shiny", "silent", "silver", "simple", "sleepy",
  "slow", "smooth", "snowy", "solar", "spicy", "steady", "stormy", "sunny", "swift", "tame",
  "tender", "tidy", "tiny", "tranquil", "vivid", "wandering", "warm", "wild", "wise", "witty",
  "young", "zesty", "velvet", "violet", "wooden", "woolly", "breezy", "cheerful", "cozy", "dreamy",
  "fuzzy", "gleaming", "hasty", "jagged", "loyal", "magic", "neat", "orange", "prime", "quaint",
  "radiant", "scarlet", "sharp", "spotted", "striped", "sturdy", "sweet", "teal", "upbeat", "vast",
  "wavy", "zany", "azure", "bouncy", "chilly", "dizzy", "frank", "mighty",
];

// prettier-ignore
const NOUNS = [
  "acorn", "anchor", "apple", "arrow", "badger", "bamboo", "beacon", "bear", "beetle", "birch",
  "bison", "breeze", "brook", "cactus", "canyon", "castle", "cedar", "cloud", "comet", "coral",
  "cricket", "dawn", "delta", "desert", "dolphin", "dragon", "eagle", "ember", "falcon", "fern",
  "field", "flame", "forest", "fox", "garden", "glacier", "harbor", "hawk", "heron", "hill",
  "island", "jaguar", "jungle", "kettle", "koala", "lagoon", "lantern", "lemon", "lily", "lion",
  "lotus", "maple", "meadow", "meteor", "moon", "moose", "mountain", "nebula", "nest", "oak",
  "ocean", "orchid", "otter", "owl", "panda", "pebble", "pepper", "pine", "planet", "pond",
  "puffin", "quartz", "rabbit", "raven", "reef", "river", "robin", "rocket", "saddle", "salmon",
  "shadow", "shore", "sparrow", "spruce", "star", "stone", "summit", "swan", "thunder", "tiger",
  "tulip", "valley", "violin", "walrus", "willow", "wolf", "zebra", "badge", "biscuit", "bridge",
  "candle", "compass", "crystal", "feather", "galaxy", "garnet", "ginger", "hammock", "iris", "jasper",
  "kayak", "lynx", "marble", "mango", "mosaic", "nectar", "oasis", "parrot", "prairie", "quill",
  "ripple", "sequoia", "sunrise", "teapot", "tundra", "voyage", "waffle", "yarrow",
];

/** A random whole number from 0 to `max - 1`, each as likely as another. */
function randomIndex(max: number): number {
  // Values past the last whole multiple of `max` are drawn again: kept, they'd favor low numbers.
  const limit = 2 ** 32 - (2 ** 32 % max);
  for (;;) {
    const [value = 0] = crypto.getRandomValues(new Uint32Array(1));
    if (value < limit) return value % max;
  }
}

/** e.g. "quiet-maple-swift-otter-4821" (~41 bits of entropy). */
export function generateMemorableSlug(): string {
  const words = [
    ADJECTIVES[randomIndex(ADJECTIVES.length)],
    NOUNS[randomIndex(NOUNS.length)],
    ADJECTIVES[randomIndex(ADJECTIVES.length)],
    NOUNS[randomIndex(NOUNS.length)],
  ];
  const digits = String(randomIndex(10000)).padStart(4, "0");
  return `${words.join("-")}-${digits}`;
}
