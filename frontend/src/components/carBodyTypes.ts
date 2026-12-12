/**
 * Works out a car's body style from its make and model, so any car a customer
 * enters gets a matching illustration. Unknown models default to a hatchback,
 * the most common body style in the UK.
 *
 * To support a new model, add its name to the right list below.
 */
export type BodyType = "hatchback" | "saloon" | "estate" | "suv" | "coupe" | "mpv" | "van" | "pickup";

const VANS = ["transit", "transit custom", "transit connect", "e-transit", "sprinter", "vito", "citan", "trafic",
  "master", "kangoo", "vivaro", "movano", "combo", "partner", "expert", "boxer", "relay", "dispatch", "berlingo van",
  "ducato", "doblo", "scudo", "caddy", "transporter", "crafter", "proace", "hiace", "nv200", "nv300", "nv400",
  "primastar", "interstar", "townstar", "id buzz cargo", "van"];

const PICKUPS = ["ranger", "raptor", "hilux", "l200", "navara", "amarok", "d-max", "f-150", "silverado", "ram",
  "tundra", "musso", "gladiator", "cybertruck", "pickup", "pick-up"];

const ESTATES = ["estate", "touring", "avant", "tourer", "sports tourer", "sportwagen", "variant", "combi", "sw",
  "shooting brake", "sportbrake", "sport brake", "allroad", "v60", "v90", "v70", "cross country"];

const MPVS = ["touran", "sharan", "galaxy", "s-max", "zafira", "picasso", "spacetourer", "berlingo", "rifter",
  "scenic", "grand scenic", "espace", "alhambra", "verso", "c-max", "b-max", "carens", "jogger", "multivan",
  "id buzz", "b-class", "active tourer", "gran tourer", "staria", "sienna", "tourneo", "caravelle", "lodgy",
  "note", "meriva", "venga", "ix20", "kangoo"];

const SUVS = ["sportage", "qashqai", "juke", "x-trail", "ariya", "tucson", "kona", "santa fe", "bayon", "ioniq 5",
  "niro", "sorento", "ev6", "ev9", "stonic", "xceed", "kuga", "puma", "ecosport", "explorer", "edge", "mach-e",
  "tiguan", "t-roc", "t-cross", "touareg", "taigo", "id.4", "id 4", "id.5", "id 5", "karoq", "kodiaq", "kamiq",
  "enyaq", "yeti", "arona", "ateca", "tarraco", "formentor", "q2", "q3", "q4", "q5", "q7", "q8", "e-tron",
  "x1", "x2", "x3", "x4", "x5", "x6", "x7", "ix", "ix1", "ix3", "gla", "glb", "glc", "gle", "gls", "eqa", "eqb",
  "eqc", "g-class", "xc40", "xc60", "xc90", "ex30", "ex90", "c40", "macan", "cayenne", "discovery",
  "discovery sport", "defender", "evoque", "velar", "range rover", "f-pace", "e-pace", "i-pace", "stelvio", "tonale",
  "compass", "renegade", "avenger", "wrangler", "cherokee", "duster", "bigster", "c-hr", "yaris cross", "rav4",
  "bz4x", "land cruiser", "highlander", "outlander", "eclipse cross", "asx", "vitara", "s-cross", "jimny", "hr-v",
  "cr-v", "zr-v", "e:ny1", "cx-3", "cx-30", "cx-5", "cx-60", "cx-80", "mx-30", "zs", "hs", "marvel r",
  "model x", "model y", "2008", "3008", "5008", "captur", "austral", "arkana", "kadjar", "koleos", "mokka",
  "grandland", "crossland", "frontera", "c3 aircross", "c5 aircross", "c5 x", "ds 3", "ds 4", "ds 7", "500x",
  "600", "countryman", "xv", "forester", "outback", "crosstrek", "solterra", "atto 3", "seal u", "tang", "kuga",
  "sportage", "nx", "rx", "ux", "rz", "lbx", "xm", "levante", "urus", "bentayga", "cullinan", "dbx", "purosangue",
  "suv", "4x4"];

const COUPES = ["coupe", "coupé", "cabriolet", "convertible", "roadster", "spider", "spyder", "mx-5", "tt", "z4",
  "supra", "gr86", "brz", "911", "cayman", "boxster", "718", "mustang", "f-type", "4 series", "8 series", "m2", "m4",
  "amg gt", "sl", "slk", "slc", "clk", "r8", "huracan", "aventador", "gt86", "370z", "400z", "rc", "lc", "gt-r",
  "corvette", "camaro", "rcz", "scirocco", "alpine a110", "a110", "emira", "elise", "exige", "evora", "vantage",
  "db11", "db12", "continental gt", "portofino", "roma", "f8", "296", "720s", "artura", "giulia quadrifoglio"];

const SALOONS = ["saloon", "sedan", "3 series", "5 series", "7 series", "i4", "i5", "i7", "a4", "a5", "a6", "a7",
  "a8", "e-tron gt", "c-class", "e-class", "s-class", "cla", "eqe", "eqs", "passat", "arteon", "id.7", "id 7",
  "octavia", "superb", "insignia", "vectra", "mondeo", "camry", "corolla saloon", "accord", "mazda6", "mazda 6", "xe", "xf",
  "xj", "giulia", "s60", "s90", "model 3", "model s", "ioniq 6", "seal", "k5", "stinger", "is", "es", "ls",
  "panamera", "taycan", "quattroporte", "ghibli", "polestar 2", "jetta", "civic saloon", "a-class saloon",
  "c180", "c200", "c220", "c250", "c300", "e200", "e220", "e250", "e300", "e350", "s350", "s400", "s500"];

const SUV_MAKES = ["land rover", "range rover", "jeep"];
const VAN_MAKES = ["ldv"];

/** True if any phrase appears in the text as whole words (so "x1" won't match "x11"). */
function containsAny(text: string, phrases: string[]): boolean {
  return phrases.some((phrase) => {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(text);
  });
}

export function bodyTypeFor(make: string | null | undefined, model: string | null | undefined): BodyType {
  const makeName = (make ?? "").toLowerCase().trim();
  const name = `${makeName} ${(model ?? "").toLowerCase().trim()}`;

  // Most specific first: a "Transit Custom Estate" is still a van, an "Octavia Estate" is an estate.
  if (containsAny(name, VANS) || containsAny(makeName, VAN_MAKES)) return "van";
  if (containsAny(name, PICKUPS)) return "pickup";
  if (containsAny(name, ESTATES)) return "estate";
  if (containsAny(name, MPVS)) return "mpv";
  if (containsAny(name, SUVS) || containsAny(makeName, SUV_MAKES)) return "suv";
  if (containsAny(name, COUPES)) return "coupe";
  if (containsAny(name, SALOONS)) return "saloon";
  return "hatchback";
}
