// Writes public/starters from the music typed in pieces.ts. Run: node scripts/starters/build.ts
// Then draw the covers again: node scripts/starters/covers.ts
import { writeFileSync } from "node:fs";
import { PIECES } from "./pieces.ts";
import { engrave } from "./shorthand.ts";

for (const [name, piece] of Object.entries(PIECES))
  writeFileSync(new URL(`../../public/starters/${name}.musicxml`, import.meta.url), engrave(piece));
