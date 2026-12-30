// Turns PDFs of your own, from MuseScore for one, into .mxl files the app can open. Each is written
// beside its PDF.
// Run: node scripts/pdf-scores/file.ts <score.pdf> ...
import { readFileSync, writeFileSync } from "node:fs";
import { mxlOf } from "./musicxml.ts";
import { readPdf } from "./read.ts";

for (const path of process.argv.slice(2)) {
  try {
    const reading = readPdf(new Uint8Array(readFileSync(path)));
    const { bars, doubts, names, tempo } = reading;
    const file = path.replace(/(\.pdf)?$/i, ".mxl");
    writeFileSync(file, mxlOf(reading.toXml()));
    console.log(`${file}: ${names.title || "no title"}, ${names.composer || "no composer"}`);
    console.log(`  ${bars.length} bars${tempo ? `, ${tempo} beats a minute` : ""}`);
    for (const doubt of doubts) console.log(`  Compare with the PDF: ${doubt}`);
  } catch (error) {
    console.error(`${path}: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
