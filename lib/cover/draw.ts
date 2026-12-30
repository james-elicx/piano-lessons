import type { Opening, OpeningNote } from "./opening";

/** Goes up when covers look different, so that browsers and caches do not keep the old ones. */
export const COVER_ART = 1;

/** Ground, right hand and left hand, for major and then for minor. Never orange or blue: those are hands. */
type Colours = readonly [
  ground: string,
  minorGround: string,
  right: string,
  left: string,
  minorLeft: string,
];

/** By last name. A composer is a colour, so their pieces belong together at a glance. */
const COMPOSERS: Record<string, Colours> = {
  bach: ["#1f7d5c", "#0c3a2d", "#d3f4dc", "#0e4a37", "#2f9a72"],
  mozart: ["#e88fae", "#57203a", "#fff0f3", "#b14f76", "#d2759a"],
  beethoven: ["#b82a44", "#480d1c", "#ffd3d6", "#741326", "#d04a62"],
  chopin: ["#7358b8", "#2a1d52", "#e6dcff", "#45308a", "#8a70d4"],
  debussy: ["#36a59b", "#0d4142", "#d9faf1", "#17706c", "#3cab9f"],
  tchaikovsky: ["#ad3f8b", "#430f37", "#ffd9f1", "#72215a", "#cc5fa9"],
  liszt: ["#8c3560", "#361024", "#f9cfe0", "#5a1b3b", "#ae4f7d"],
  schumann: ["#8f9636", "#33370e", "#f5f6c4", "#5b601a", "#a3aa48"],
  czerny: ["#8a9a8c", "#2a342d", "#f0f6ec", "#56675a", "#7d9282"],
  satie: ["#d3dfc4", "#34442f", "#ffffff", "#7f9a72", "#8fab80"],
  vivaldi: ["#9fc643", "#2f420c", "#f7ffd9", "#5c8220", "#88b035"],
  pachelbel: ["#e6d75a", "#4a430a", "#fffce0", "#9d9122", "#c2b43c"],
  brahms: ["#6e4a86", "#2b1838", "#ecd9fa", "#472a5c", "#9268ae"],
  joplin: ["#e2477f", "#560f2e", "#ffdbe7", "#9b1d4d", "#ec6e9b"],
  grieg: ["#4f9f6b", "#153a24", "#e0f7e0", "#2b6b43", "#58ad76"],
  haydn: ["#7fcfab", "#12463a", "#f1fff6", "#3a9375", "#58b592"],
  exercise: ["#a9a4b8", "#3a3645", "#f7f5fc", "#6d6780", "#8c869f"],
};
const OTHERS: Colours[] = [
  ["#5fa86a", "#17391e", "#e6f8df", "#33713f", "#6ab577"],
  ["#c9698f", "#4b1a30", "#ffe4ec", "#8d3a5c", "#d67d9f"],
  ["#d9c6d4", "#3f2f3c", "#ffffff", "#94768c", "#a98ba1"],
  ["#8b6fb0", "#2f2147", "#efe4ff", "#5b4180", "#9c80c4"],
  ["#4fb0a0", "#0f403b", "#e0fbf3", "#247568", "#51b3a2"],
  ["#a3425a", "#3f101d", "#ffd9df", "#6a1f33", "#c15c74"],
  ["#a8b59a", "#303a29", "#f7fbf0", "#6c7c5e", "#93a485"],
];

const ALL = [...Object.values(COMPOSERS), ...OTHERS];
const KNOWN = Object.keys(COMPOSERS);

/** Which colours a composer has. Part of a cover's address: another composer is another picture. */
export function coloursOf(composer: string): number {
  const words = composer.toLowerCase().split(/[^\p{L}]+/u);
  const known = KNOWN.findIndex((name) => words.includes(name));
  if (known >= 0) return known;
  const sum = Array.from(composer).reduce((total, letter) => total + letter.charCodeAt(0), 0);
  return KNOWN.length + (sum % OTHERS.length);
}

/** Shown until the picture is there. */
export const groundOf = (composer: string) => ALL[coloursOf(composer)][1];

const W = 240;
const H = 180;
const n = (value: number) => String(Math.round(value * 10) / 10);
const least = (values: number[]) => Math.min(...values);
const most = (values: number[]) => Math.max(...values);
const distinct = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

interface Passage {
  notes: OpeningNote[];
  start: number;
  end: number;
  low: number;
  /** Steps between the lowest and the highest note, at least 1. */
  height: number;
}
interface Inks {
  ground: string;
  right: string;
  left: string;
}
type Shape = (opening: Opening, inks: Inks) => string;

/** Whole bars from the first note, until there are enough notes for a picture and not too many. */
function passage({ notes, bar }: Opening, enough: number, atMost: number): Passage {
  const first = notes[0].onset;
  let taken = notes;
  let end = first + bar;
  for (let bars = 1; bars <= 16; bars *= 2) {
    end = first + bars * bar;
    taken = notes.filter(({ onset }) => onset < end - 0.01);
    if (distinct(taken.map(({ onset }) => onset)).length >= enough) break;
  }
  const onsets = distinct(taken.map(({ onset }) => onset));
  if (onsets.length > atMost) {
    end = onsets[atMost];
    taken = taken.filter(({ onset }) => onset < end - 0.01);
  }
  const steps = taken.map(({ step }) => step);
  return {
    notes: taken,
    start: first,
    end: Math.max(end, most(taken.map(({ onset }) => onset)) + 0.2),
    low: least(steps),
    height: Math.max(most(steps) - least(steps), 1),
  };
}

/** The left hand is behind the right. */
const behindFirst = (notes: OpeningNote[]) =>
  [...notes].sort((a, b) => Number(b.left) - Number(a.left));
const rect = (x: number, y: number, w: number, h: number, r: number, fill: string) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}" fill="${fill}"/>`;

/** One hand: steps up and down, like a skyline. */
const skyline: Shape = (opening, { right, left }) => {
  const { notes, start, end, low, height } = passage(opening, 10, 18);
  const line = notes.filter(({ onset }, i) => onset !== notes[i - 1]?.onset);
  const x = (onset: number) => ((onset - start) / (end - start)) * W;
  return line
    .map(({ onset, step }, i) => {
      const from = x(onset);
      const width = (line[i + 1] ? x(line[i + 1].onset) : W) - from - 2;
      const y = H - 44 - ((step - low) / height) * (H - 74);
      return rect(from, y, width, H, 0, left) + rect(from, y, width, 9, 0, right);
    })
    .join("");
};

/** Many notes at once: posts from the lowest to the highest, with a dot for each. */
const posts: Shape = (opening, { ground, right, left }) => {
  const { notes, low, height } = passage(opening, 6, 11);
  const onsets = distinct(notes.map(({ onset }) => onset));
  const column = (W - 24) / onsets.length;
  const width = Math.min(column * 0.8, 24);
  const unit = Math.min((H - 48 - width) / height, width * 0.75);
  const y = (step: number) => H / 2 + (height * unit) / 2 - (step - low) * unit;
  return onsets
    .flatMap((onset, i) => {
      const x = 12 + column * (i + 0.5);
      return [true, false].map((isLeft) => {
        const steps = notes
          .filter((note) => note.onset === onset && note.left === isLeft)
          .map(({ step }) => step);
        if (!steps.length) return "";
        const top = y(most(steps)) - width / 2;
        const post = rect(
          x - width / 2,
          top,
          width,
          y(least(steps)) + width / 2 - top,
          width / 2,
          isLeft ? left : right,
        );
        const dots = distinct(steps).map(
          (step) =>
            `<circle cx="${n(x)}" cy="${n(y(step))}" r="${n(width * 0.2)}" fill="${ground}"/>`,
        );
        return post + (steps.length > 1 ? dots.join("") : "");
      });
    })
    .join("");
};

/** In threes: it goes round. */
const wheel: Shape = (opening, { right, left }) => {
  const { notes, start, end } = passage(opening, 8, 18);
  const steps = distinct(notes.map(({ step }) => step));
  const perRing = Math.max(1, Math.ceil(steps.length / 7));
  const rings = Math.floor((steps.length - 1) / perRing) || 1;
  const width = Math.min((62 / (rings + 0.6)) * 0.8, 15);
  const angle = (onset: number) => ((onset - start) / (end - start)) * 2 * Math.PI - Math.PI;
  const arcs = behindFirst(notes).map((note) => {
    const ring = Math.floor(steps.indexOf(note.step) / perRing) / rings;
    const r = 16 + ring * (75 - width / 2 - 16);
    const gap = (width / 2 + 1.5) / r;
    const from = angle(note.onset) + gap;
    const to = Math.max(angle(Math.min(note.onset + note.length, end)) - gap, from + 0.02);
    const point = (a: number) => `${n(W / 2 + r * Math.cos(a))} ${n(H / 2 + r * Math.sin(a))}`;
    const large = Number(to - from > Math.PI);
    return `<path d="M${point(from)}A${n(r)} ${n(r)} 0 ${large} 1 ${point(to)}" stroke="${note.left ? left : right}"/>`;
  });
  return `<g fill="none" stroke-linecap="round" stroke-width="${n(width)}">${arcs.join("")}</g>`;
};

/** Fast runs: hills, the right hand behind and the left in front. */
const hills: Shape = (opening, { right, left }) => {
  const { notes, start } = passage(opening, 20, 30);
  const outline = (isLeft: boolean, pick: (...steps: number[]) => number) => {
    const found = new Map<number, number>();
    for (const { onset, step, left: hand } of notes)
      if (hand === isLeft) found.set(onset, pick(found.get(onset) ?? step, step));
    return [...found].sort(([a], [b]) => a - b);
  };
  const hill = (line: [number, number][], top: number, bottom: number, fill: string) => {
    const steps = line.map(([, step]) => step);
    const height = Math.max(most(steps) - least(steps), 1);
    const last = line.at(-1)![0] - start || 1;
    let points = line.map(([onset, step]) => [
      ((onset - start) / last) * (W + 20) - 10,
      bottom - ((step - least(steps)) / height) * (bottom - top),
    ]);
    if (points.length < 3) {
      const [from, to] = [points[0][1], points.at(-1)![1]];
      points = [
        [-10, from],
        [W / 2, to - 8],
        [W + 10, to],
      ];
    }
    const curve = points.slice(1).map(([x, y], i) => {
      const middle = n((points[i][0] + x) / 2);
      return `C${middle} ${n(points[i][1])} ${middle} ${n(y)} ${n(x)} ${n(y)}`;
    });
    return `<path d="M${n(points[0][0])} ${n(points[0][1])}${curve.join("")}V${H + 10}H-10Z" fill="${fill}"/>`;
  };
  const top = outline(false, Math.max);
  const under = outline(true, Math.min);
  const melody = top.length ? top : outline(true, Math.max);
  const bass = under.length ? under : outline(false, Math.min);
  return hill(melody, 24, 112, right) + hill(bass, 112, 158, left);
};

/** Slow: a disc for each note, larger the longer it sounds. */
const discs: Shape = (opening, { ground, right, left }) => {
  const { notes, start, low, height } = passage(opening, 7, 14);
  const longest = most(notes.map(({ length }) => length)) || 1;
  const last = most(notes.map(({ onset }) => onset)) - start || 1;
  return behindFirst(notes)
    .map((note) => {
      const x = 38 + ((note.onset - start) / last) * (W - 76);
      const y = H - 46 - ((note.step - low) / height) * (H - 92);
      const r = 9 + 19 * Math.sqrt(note.length / longest);
      return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${note.left ? left : right}" stroke="${ground}" stroke-width="3"/>`;
    })
    .join("");
};

/** Everything else: notes falling onto their keys, as in the app's own lessons. */
const falling: Shape = (opening, { right, left }) => {
  const { notes, start, end } = passage(opening, 6, 11);
  const steps = distinct(notes.map(({ step }) => step));
  const keys = Math.max(steps.length, 4);
  const column = (W - 28) / keys;
  const width = Math.min(column * 0.88, 50);
  const y = (onset: number) => H - 20 - ((onset - start) / (end - start)) * (H - 40);
  return behindFirst(notes)
    .map((note) => {
      const x = 14 + column * (steps.indexOf(note.step) + 0.5 + (keys - steps.length) / 2);
      const bottom = y(note.onset);
      const height = Math.max(bottom - y(Math.min(note.onset + note.length, end)) - 3, 11);
      const corner = Math.min(width / 2, height / 2, 7);
      return rect(x - width / 2, bottom - height, width, height, corner, note.left ? left : right);
    })
    .join("");
};

/** What the first four bars are like decides how they are drawn. */
function shapeOf({ notes, bar, inThrees, pace }: Opening): Shape {
  const first = notes.filter(({ onset }) => onset < notes[0].onset + 4 * bar);
  const onsets = distinct(first.map(({ onset }) => onset)).length;
  const atOnce = first.length / onsets;
  const perSecond = onsets / Math.max((4 * bar) / pace, 0.5);
  if (first.every(({ left }) => left === first[0].left) && atOnce < 1.25) return skyline;
  if (atOnce > 2.3) return posts;
  if (inThrees) return wheel;
  if (perSecond > 4.2) return hills;
  return perSecond < 1.9 ? discs : falling;
}

/**
 * A picture of how a piece begins, as SVG text. The shape comes from the notes, the colour from who
 * wrote it, and a dark ground means a minor key. Without notes it is the colour alone.
 */
export function drawCoverArt(opening: Opening | null, composer: string): string {
  const [ground, minorGround, right, left, minorLeft] = ALL[coloursOf(composer)];
  const inks = opening?.minor
    ? { ground: minorGround, right, left: minorLeft }
    : { ground, right, left };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><path d="M0 0h${W}v${H}H0z" fill="${inks.ground}"/>${opening ? shapeOf(opening)(opening, inks) : ""}</svg>`;
}
