/**
 * Composers in the catalogue who died before 1931. Whatever they published is out of copyright in
 * Europe and the United States. Everyone else is marked "check", also those who died soon after:
 * Rachmaninoff and Ravel still have works protected somewhere.
 */
const NAMES = `
Adolphe Adam; Isaac Albéniz; George N. Allen; Ernst Anschutz; Thomas Arne; Samuel Arnold;
Carl Philipp Emanuel Bach; Johann Ernst Bach; Johann Sebastian Bach; Mily Balakirev;
Ludwig van Beethoven; Georg Benda; Georges Bizet; Philip Paul Bliss; Aleksandr Borodin;
Joseph Brackett; Johannes Brahms; Friedrich Burgmüller; Johann Friedrich Franz Burgmüller;
Ruperto Chapí; Charpentier, Marc-Antoine; Frédéric Chopin; Giovanni Battista Cirri; Muzio Clementi;
Charles Coote; Peter Cornelius; Carl Czerny; Francisco Manuel da Silva; Claude Debussy;
Léo Delibes; Anton Diabelli; Gaetano Donizetti; Domenico Dragonetti; William Duncombe;
Duvernoy, Jean-Baptiste; Antonín Dvořák; Albert Ellmenreich; Louise Farrenc; Gabriel Fauré;
John Field; Stephen Foster; Johann Joseph Fux; Mikhail Glinka; François Joseph Gossec;
Louis Moreau Gottschalk; Enrique Granados; Edvard Grieg; Franz Xaver Gruber; Georg Friedrich Händel;
Hanon, Charles-Louis; Thomas Hastings; Joseph Haydn; William Shakespeare Hays; Stephen Heller;
Henri F. Hemy; James Hook; John Henry Hopkins, Jr.; Scott Joplin; Vasily Kalinnikov; Alfredo Keil;
Rodolphe Kreutzer; Friedrich Kuhlau; Per Lasson; Calixa Lavallée; Ruggero Leoncavallo;
Mykola Leontovych; Franz Liszt; Robert Lowry; Gustav Mahler; Otto Malling; Jean Paul Egide Martini;
Lowell Mason; Felix Mendelssohn; Joseph Mohr; Leopold Mozart; Wolfgang Amadeus Mozart;
James Ramsey Murray; Modest Mussorgsky; Joachim Neander; John Newton; Michele Novaro;
Jacques Offenbach; Johann Pachelbel; Niccolò Paganini; Alessandro Parisotti; Edward Taylor Paull;
Christian Petzold; Albert Pieczonka; James Pierpont; Michael Praetorius; Giacomo Puccini;
Henry Purcell; Jean-Philippe Rameau; Nikolay Rimsky-Korsakov; George Frederick Root; Juventino Rosas;
Gioacchino Rossini; Claude Joseph Rouget de Lisle; Anton Rubinstein; Camille Saint-Saëns; Erik Satie;
Alessandro Scarlatti; Domenico Scarlatti; Aloys Schmitt; Franz Schubert; Robert Schumann;
Alexander Scriabin; Friedrich Silcher; William Smallwood; Bedřich Smetana; John Stafford Smith;
Sydney Smith; Fritz Spindler; John Stainer; Gottfried Heinrich Stölzel; Johann Strauss Jr.;
Johann Strauss Sr.; L. Streabbog; Pyotr Ilyich Tchaikovsky; Berthold Tours; Tom Turpin;
Adrianus Valerius; Giuseppe Verdi; Felipe Villanueva; Antonio Vivaldi; John Francis Wade;
Richard Wagner; Isaac Watts; Carl M. von Weber; Carl Maria von Weber; Charles Wesley;
Septimus Winner; Henry Clay Work; Domenico Zipoli; John Zundel
`;

/**
 * Modern music that goes around under an old name: "Mariage d'Amour" is by Paul de Senneville
 * (1978), not Chopin, and "G Minor Bach" is Luo Ni's piece on a Bach prelude.
 */
const MODERN =
  /mariage|spring waltz|g minor bach|virus|remix|mash-?up|medley|\bvs\b|jazz|swing|lo-?fi|trap|metal|variation(s)? by|in the style/i;

const plain = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[^a-z]/gi, "")
    .toLowerCase();

const OLD = new Set(NAMES.split(";").map(plain));

export const isOldMusic = (composer: string, titles: string) =>
  OLD.has(plain(composer)) && !MODERN.test(titles);

/** The one meant by a surname that several have. */
const USUAL = new Map([
  ["bach", "Johann Sebastian Bach"],
  ["mozart", "Wolfgang Amadeus Mozart"],
  ["strauss", "Johann Strauss Jr."],
  ["scarlatti", "Domenico Scarlatti"],
  ["burgmuller", "Friedrich Burgmüller"],
]);

const BY_SURNAME = new Map<string, string[]>();
for (const written of NAMES.split(";")) {
  const name = written.replace(/\s+/g, " ").trim();
  const [last, first] = name.split(", ");
  const full = first && first !== "Jr." ? `${first} ${last}` : name;
  const surname = plain(
    full
      .replace(/,? (Jr|Sr)\.$/, "")
      .split(" ")
      .at(-1)!,
  );
  BY_SURNAME.set(surname, [...(BY_SURNAME.get(surname) ?? []), full]);
}

/** The full name behind "Beethoven", "L. van Beethoven" or "CPE Bach", if it is a known one. */
export function fullNameOf(written: string): string | null {
  const words = written.trim().split(/\s+/);
  const surname = plain(words.at(-1)!);
  const known = BY_SURNAME.get(surname);
  if (!known) return null;
  const initial = (name: string) => plain(name)[0];
  if (words.length === 1) return USUAL.get(surname) ?? known[0];
  if (/^c\.? ?p/i.test(written)) return known.find((name) => name.startsWith("Carl Ph")) ?? null;
  const usual = USUAL.get(surname);
  const fitting = known.filter((name) => initial(name) === initial(words[0]));
  return fitting.find((name) => name === usual) ?? fitting[0] ?? null;
}
