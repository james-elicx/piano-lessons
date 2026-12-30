const MEASURE = /<measure\b[^>]*>([\s\S]*?)<\/measure>/g;
const EVENT =
  /<(note|backup|forward)\b([^>]*)>([\s\S]*?)<\/\1>|<divisions>\s*([\d.]+)\s*<\/divisions>/g;

/**
 * Where each printed note and rest falls inside its own bar, in quarter beats, by <note> id.
 * The Score has no rests and merges ties, but the cursor should pass both at the right moment.
 */
export function writtenTimes(musicxml: string): Map<string, number> {
  const times = new Map<string, number>();
  let divisions = 1;
  for (const [, body] of musicxml.matchAll(MEASURE)) {
    let at = 0;
    let chordStart = 0;
    for (const [, tag, attributes, content, newDivisions] of body.matchAll(EVENT)) {
      if (newDivisions) {
        divisions = Number(newDivisions) || 1;
        continue;
      }
      const length = Number(/<duration>\s*([\d.]+)/.exec(content)?.[1] ?? 0) / divisions;
      if (tag === "backup") at -= length;
      else if (tag === "forward") at += length;
      else {
        if (/<grace\b/.test(content) || /<cue\b/.test(content)) {
          if (!/<grace\b/.test(content) && !/<chord\b/.test(content)) at += length;
          continue;
        }
        const chord = /<chord\b/.test(content);
        if (!chord) chordStart = at;
        const id = /\bid="([^"]+)"/.exec(attributes)?.[1];
        const wholeBarRest = /<rest\b[^>]*measure="yes"/.test(content);
        if (id && !wholeBarRest) times.set(id, chordStart);
        if (!chord) at += length;
      }
    }
  }
  return times;
}
