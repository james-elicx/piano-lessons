# Architecture

Import sheet music → a `Score` → a generated lesson → practise it on a MIDI piano, with the app
waiting for the right keys, measuring timing, and showing where the hands go.

Lessons run in the browser. A Cloudflare Worker keeps accounts, scores and progress: D1 has the
index and everything about a user, R2 has the score files. A guest needs no account: their pieces and progress stay in IndexedDB, and they can open every public score.

## Decisions

1. **MusicXML is the source of truth.** The importer gives every `<note>` and `<measure>` an `id` and
   stores that MusicXML. Verovio engraves it and keeps those ids on the SVG, so any played note maps
   to its exact printed note. MIDI files are quantised to MusicXML first and then take the same path.
2. **`Score` is derived, on the performed timeline** (repeats unrolled), in quarter-note beats.
   See `lib/score/types.ts` and `lib/score/time.ts`.
3. **The practice engine is pure.** No DOM, no timers, no audio. `now` is passed in, in the
   `performance.now()` timebase that MIDI event timestamps already use, so timing is testable and
   does not depend on frame rate or main-thread delays.
4. **The playhead is not React state.** One rAF loop in the practice screen ticks the engine and moves
   a `Playhead` (`lib/practice/playhead.ts`). The sheet and piano subscribe and draw imperatively.
5. **Colour means a hand.** Orange right, blue left, nothing else. Tokens are in `app/globals.css`.
6. **Honesty about fingers.** MIDI says which key was pressed, not which finger. The app shows
   fingering and hand position but never claims to have checked it.

7. **The catalogue is what is public in D1.** `scripts/catalogue/` picks piano scores from PDMX, adds
   what `scripts/pdf-scores/` read from two sites for beginners, and takes
   each through the app's own importer and engraver, so everything offered opens. The result is in
   `catalogue/`, not in git and not in the build. `pack.ts` puts what is known about a score inside its
   `.mxl` (`lib/library/packed.ts`), so uploading the file is all it takes. It also puts a picture of
   the first line there, which the app no longer uses (decision 14).
   Every piece has a `source`. Three marks say what to look into before publishing: `conflict` (PDMX
   found two licences), `check` (the composer is modern, unknown or only "Traditional", so a CC0 label
   from an uploader proves nothing) and the licence `manual-check` (a site with terms of its own). A
   MuseScore piece without marks has an open licence (`isOpenLicence`). Only MuseScore pieces have
   popularity. Never make numbers up for the others.
8. **Verovio can crash.** `components/sheet/steady-engraver.ts` starts a new one and prints the score
   without roll signs, then without chord names. Of 3,183 real scores, 126 crashed before, 1 after.

9. **PDFs are read, not looked at.** The PDFs of both sites are drawings, so `scripts/pdf-scores/`
   takes the exact outlines from the page and names each by comparing it with `templates.json` and
   `letters.json`. No machine learning, and no guess is kept quiet: a bar that does not add up, an
   accidental without a note or a symbol without a name is a doubt, and a score with doubts is left
   out. It knows the music fonts of these two sites, and every font that numbers its symbols the
   standard way (SMuFL), as MuseScore's do: `smufl.ts` has their names. It cannot read scans.
   `file.ts` turns single PDFs into `.mxl` files. `page.ts` gets the
   shapes, `layout.ts` the systems, `bars.ts` the notes and rhythm, `read.ts` the doubts. It uses
   `mupdf`, which is AGPL: keep it out of the app itself.

10. **Who can see what is decided in one place.** `visible` and `changeable` in `lib/server/scores.ts`
    guard every read and change of a score. An upload is its owner's alone until an admin makes it
    public. A score somebody may not see answers exactly like one that does not exist. The admin is
    the account with the address in the secret `ADMIN_EMAIL`. In `vp dev` that is `admin@example.test`.

11. **R2 is read once, D1 a little.** What is in R2 under a name never changes, so it goes into the
    data centre's cache, but only after the check of who is asking. A browser keeps the file too, and
    asks each time whether it is still the latest (decision 16). The lists carry the version
    in `listVersion` as their ETag: an unchanged list costs one row, and the public one is also in
    the data centre's cache. Every change to a score has to raise the version of the lists it is in.
    Never let a shared cache answer in front of the Worker: it does not know who is asking.

12. **One store, two places.** `lib/library/store.ts` sends each call to `local.ts` (guest) or
    `remote.ts` (signed in). On the server a piece has the id of its score or starter, so
    `/practice/<score id>` works on every device. Signing in or out loads the page again, so nothing
    of the one is left in the other. `move.ts` takes a guest's pieces into the account when they ask.
    Progress is merged step by step in SQL, so two devices do not undo each other.

13. **The home page arrives finished.** The server puts the beginning of the list into the page, with
    the numbers of all of it (`Counts`), and for someone signed in also their pieces, favourites and
    notes (`lib/server/home.ts`). It works out the same rows with `rows.ts` as the browser, so nothing
    moves when the whole list arrives a moment later. The beginning is kept in the data centre's
    cache per version of a list, because finding it means reading all of it. What the server cannot
    know is what a guest did here and a search from before a reload. Whoever has either sees the
    list once it is right: `HOLD` in `lib/library/first-view.ts` hides it before the first paint, and
    `useShowWhen` shows it again. Coming back from a lesson, a learner's own pieces are read again.

14. **A cover is drawn from the notes.** `lib/cover/` reads the first notes of a score and draws them
    as one of six patterns, in the colours of the composer, on a dark ground when it is in minor.
    There is no DOM and no engraver in it, so the Worker does it from the stored file, when the cover
    is first asked for, and the data centre's cache keeps it. Nothing is made at upload. After a
    change to the drawing, raise `COVER_ART`, which is in the address of every cover, and run
    `node scripts/starters/covers.ts` for the starters. A guest's own music is drawn in the browser.

15. **The home page is for looking around.** Favourites come first, the latest first, then rows by
    theme (`lib/library/rows.ts`). A piece is only in the first row it fits, and a tune only once in a
    row, whoever arranged it. Rows are put in order by popularity and level, never by what was opened,
    so they stay the same. A search or a filter puts one list in their place, and Back brings the rows
    again. What kind of music a piece is comes from its title (`kinds.ts`), as few pieces have a genre.
    A filter only offers what finds something next to the other choices, with how many
    (`lib/library/choices.ts`).

16. **A newer version takes the older one's place.** An upload with the same `source` and `origin` as
    a score of the same owner replaces its file and `info` (`addScore` in `lib/server/scores.ts`). The
    score keeps its id, and so everybody's progress and favourites, and also its names and who can see
    it, as those may have been changed by hand. The new file gets a name of its own in R2, with the
    `revision`, which is also in the address of the cover. Steps of a lesson are named after their
    bars, so those that are cut differently in the new version start over. Which of two files is newer
    nobody can tell: the one uploaded last counts. Other files have no `origin` and are never replaced.

17. **Somebody's own file is theirs to describe.** Of an `upload` the title, composer, arranger, level,
    genres and link can be changed (`components/library/edit-piece.tsx`), of anything else only the
    names. The link says which site it is from (`siteOf`), and the card shows that. It stays an
    `upload`: calling it `pdmx` would need views and votes nobody knows, and could pass for an open
    licence.

## Modules and their public API

| Area            | Path                                                                | API                                                                                                                                                                                                                                                                                                                                |
| --------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Import          | `lib/import/index.ts`                                               | `importFile(name: string, bytes: ArrayBuffer): Promise<ImportedPiece>`                                                                                                                                                                                                                                                             |
| MusicXML        | `lib/import/musicxml.ts`                                            | `importMusicXml(xml: string, fileName: string): ImportedPiece`                                                                                                                                                                                                                                                                     |
| MIDI files      | `lib/import/midi.ts`                                                | `midiToMusicXml(bytes: ArrayBuffer, fileName: string): { musicxml: string; warnings: ImportWarning[] }`                                                                                                                                                                                                                            |
| Starters        | `lib/library/starters.ts`                                           | `STARTERS: { id, title, composer, file, level }[]`, files and covers in `public/starters/`                                                                                                                                                                                                                                         |
| Catalogue       | `lib/library/catalogue.ts`                                          | `loadCatalogue(signedIn): Promise<CataloguePiece[]>`: public scores, and the user's own                                                                                                                                                                                                                                            |
| Server          | `lib/server/`, `app/api/`                                           | `route` and `signedIn` wrap every handler. `scores.ts`: files, lists, rights. `library.ts`: progress, favourites, preferences. `auth.ts`: better-auth                                                                                                                                                                              |
| Account         | `lib/account/`, `components/account/`                               | `currentAccount()` for code outside React, from `<html data-account>`; `pageAccount()` on the server                                                                                                                                                                                                                               |
| Upload          | `lib/library/upload.ts`                                             | `uploadFiles(files, { audience, signal, onOutcome })`: one file or thousands, skips what is there already, replaces older versions                                                                                                                                                                                                 |
| Browsing        | `lib/library/browse.ts`                                             | `browseItems(entries, starters, catalogue, favourites)`, `browse(items, filters)`: search, filters and order. `favouriteKey(item)` is what a favourite is stored under: the address of the file for starters and catalogue pieces, so opening one keeps it                                                                         |
| First view      | `lib/library/first-view.ts`                                         | `startOf(catalogue): ListStart`, `joinStarts(starts, opened)`, `HOLD`, `rememberGuest(here)`                                                                                                                                                                                                                                       |
| Rows            | `lib/library/rows.ts`, `row-tests.ts`, `kinds.ts`, `tunes.ts`       | `ownRows(items, favourites)`, `themeRows(items, counts)`, `countItems(items)`, `addCounts(counts)`. `ROW_TESTS` says what belongs in a row, `kindsOf(title)` what kind of music it is, `tuneOf(title)` which well-known tune                                                                                                       |
| Covers          | `lib/cover/`                                                        | `openingIn(bytes)` or `openingOf(musicxml)`: the first notes. `drawCoverArt(opening, composer)`: the SVG                                                                                                                                                                                                                           |
| Preview         | `components/library/preview-dialog.tsx`, `lib/library/read-item.ts` | `readItem(item)` gives the music without adding it to the library; the player is a `PracticeSession` in `listen` mode                                                                                                                                                                                                              |
| Fingering       | `lib/fingering/index.ts`                                            | `assignFingering(score: Score): Score`, `handPositions(score: Score): HandPosition[]`, `positionAt(...)`                                                                                                                                                                                                                           |
| Practice        | `lib/practice/engine.ts`                                            | `class PracticeEngine`                                                                                                                                                                                                                                                                                                             |
| Results shown   | `lib/practice/shown.ts`                                             | `ShownResults`: timing, mistakes and marks stay on screen when a loop starts over, until a key is played in the new pass                                                                                                                                                                                                           |
| Lesson          | `lib/lesson/index.ts`                                               | `buildLesson(score): Lesson`, `advise(...)`, progress reducers                                                                                                                                                                                                                                                                     |
| MIDI input      | `lib/midi/`                                                         | `class MidiInput`, `class ComputerKeyboard`                                                                                                                                                                                                                                                                                        |
| Audio           | `lib/audio/`                                                        | `class PianoAudio`, `class ScoreScheduler`                                                                                                                                                                                                                                                                                         |
| Library         | `lib/library/store.ts`                                              | pieces, progress, favourites and settings, wherever they are kept                                                                                                                                                                                                                                                                  |
| Piano           | `components/stage/piano-stage.tsx`                                  | `<PianoStage>` 3D keys, hands and falling notes                                                                                                                                                                                                                                                                                    |
| Sheet           | `components/sheet/sheet-view.tsx`                                   | `<SheetView>` engraved score that follows the playhead                                                                                                                                                                                                                                                                             |
| Note names      | `components/sheet/note-names.ts`                                    | `noteNames(score)`: the letter in each notehead, by note id. `SystemView.setNames` puts it inside the note's own `<g>`, so it follows the note's colours. With names on, the engraver prints larger                                                                                                                                |
| Reading drill   | `lib/reading/`, `components/reading/`, `app/read/`                  | "Find the note". `progress.ts` keeps which notes are known, `tunes.ts` cuts one-hand tunes out of a score, `planRound` picks a tune or random notes, `round.ts` is the pure reducer for one round, `hints.ts` counts from a known note. `ReadingSession` owns time and sound. Tunes only come from pieces under way and favourites |
| Shell           | `app/`, `components/library/`, `components/ui/`                     | library, import, shared controls                                                                                                                                                                                                                                                                                                   |
| Practice screen | `app/practice/[id]/`, `components/practice/`                        | wires everything together                                                                                                                                                                                                                                                                                                          |

`vendor/openpiano` is third-party MIT code (piano, hands, fingering). Keep changes there minimal and
mark them with a `Piano Lessons:` comment.

## Conventions

- `vp check --fix` formats, lints and type-checks. `vp test` runs `tests/**/*.test.ts`
  (import from `vite-plus/test`; add `// @vitest-environment jsdom` when a test needs the DOM).
- `vp dev` makes a local D1 and R2 in `.cloudflare/state` and applies `migrations/` when it starts
  (`scripts/local-worker.ts`). The tests in `e2e/` start a second server with its own, in
  `.cloudflare/e2e`. `vp preview` does not do this, so it has no database.
- On GitHub (`.github/workflows/ci.yml`) the browser tests run on the flat keyboard, because there is no
  graphics card. Only `e2e/stage.spec.ts` draws in 3D there. `CI=1 vp run test:e2e` does the same here.
- A migration that was deployed is never edited: add the next one. The tables of better-auth are made
  by its own generator.
- Browser-only modules (three, verovio, Web Audio) are loaded from effects or dynamic imports, never
  at module scope of something the server renders.
- `/dev/*` pages show one component on its own with the fixture in `lib/dev/fixture.ts`.
