/** What sort of piece it is, as far as its title says. A piece can be of several kinds or of none. */
export interface Kind {
  id: string;
  name: string;
  title: RegExp;
}

export const KINDS: readonly Kind[] = [
  {
    id: "studies",
    name: "Studies",
    title: /[eé]tude|\bstud(y|ies)\b|exercise|czerny|velocity|hanon|warm-up|gradus/i,
  },
  { id: "sonatas", name: "Sonatas", title: /sonat/i },
  { id: "preludes", name: "Preludes", title: /pr[eéäa]+lud|arabesque/i },
  {
    id: "dances",
    name: "Waltzes and dances",
    title:
      /waltz|valse|\bvals\b|walzer|danc|danse|danza|t[aä]nze|tanz|polka|polon[aä]|mazur|tarant|can[- ]?can|tango|habanera|bourr[eé]e|gigue|\bjig\b|sarabande|gavott|bol[eé]ro|hornpipe|cs[aá]rd[aá]s|danube|donau/i,
  },
  { id: "minuets", name: "Minuets", title: /minuet|menuet/i },
  {
    id: "orchestra",
    name: "Orchestra pieces",
    title: /symphon|sinfon[iy]e?\b(?!a \d)|concert[oi]|concierto|orchestr/i,
  },
  {
    id: "night",
    name: "Night music",
    title:
      /nocturn|notturno|\bmoon|clair de lune|(?<!silent |holy )\bnight(?!mare)|nachtm|nachtst|r[eêé]verie|tr[aä]umerei|liebestr|serenad|st[aä]ndchen/i,
  },
  { id: "fugues", name: "Fugues and inventions", title: /\bfug|\binvention|\bcanon\b/i },
  {
    id: "opera",
    name: "Opera",
    title:
      /\baria\b|\bopera\b|overture|ouvert|babbino|don giovanni|figaro|papageno|barber of|carmen|donna [eè] mobile|nessun|magic flute|zauberfl|william tell|traviata|valkyr|walk[uü]re|l'amour est un oiseau/i,
  },
  {
    id: "ballades",
    name: "Ballades and fantasies",
    title: /ballade|scherzo|fantas|fantais|rhapsod|impromp?tu|romance|romanz/i,
  },
  {
    id: "hymns",
    name: "Hymns",
    title:
      /\bhymn|chorale?\b|choralvor|ave maria|requiem|lacrimosa|\blord\b|\bgod\b|\bjes[ou]|amazing grace|psalm|\bgloria\b|\bkyrie\b|hallelujah|sanctus|agnus|gospel|\bdeus\b/i,
  },
  {
    id: "songs",
    name: "Songs",
    title:
      /\bsongs?\b|\blied(er)?\b|\bfolk|susanna|camptown|chanson|canci[oó]n|swanee|home on the/i,
  },
  { id: "marches", name: "Marches", title: /\bmarch|marche|marsch/i },
  {
    id: "christmas",
    name: "Christmas",
    title:
      /christmas|x-?mas|jingle|\bno[eë]l\b|silent night|stille nacht|douce nuit|\bcarols?\b|manger|holy night|herald angels|joy to the world|deck the hall|tannenbaum|three kings|adeste|faithful/i,
  },
  { id: "ragtime", name: "Ragtime", title: /\brags?\b|ragtime|entertainer|cakewalk|easy winners/i },
  {
    id: "anthems",
    name: "Anthems",
    title:
      /anthem|marseillaise|\bhino\b|himno|spangled|wilhelmus|britannia|o+h? canada|deutschlandlied/i,
  },
  {
    id: "lullabies",
    name: "Lullabies",
    title: /lullab|wiegenlied|berceuse|cradle|einschlummern|twinkle|ah,? vous dirai/i,
  },
];

const known = new Map<string, readonly string[]>();

/** Asked for thousands of titles each time the list changes, so each is only looked at once. */
export function kindsOf(title: string): readonly string[] {
  let kinds = known.get(title);
  if (!kinds) {
    const plain = title.normalize("NFC");
    kinds = KINDS.filter((kind) => kind.title.test(plain)).map(({ id }) => id);
    known.set(title, kinds);
  }
  return kinds;
}
