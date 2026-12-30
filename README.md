# Piano Lessons

Turn sheet music into a lesson that listens to your piano.

Import a score and the app splits it into short sections, then teaches each one: listen, one hand,
both hands, then in time. It waits until you press the right keys, measures your timing, and shows
two realistic hands with the fingering on the keys.

**Find the note** teaches you to read. Notes come one at a time, starting from five, and turn out to
be tunes from pieces you have in progress or marked as favourites.

## Run it

```sh
vp install
vp dev
```

Open the printed address in **Chrome or Edge** (Safari has no Web MIDI). Plug in your piano, choose
**Connect piano**, and allow MIDI.

To check a change: `vp check`, `vp test` and `vp run test:e2e`. Run `vp dev` or `vp build` once before
the first `vp check`, because that writes the types of the Cloudflare bindings.
GitHub runs the same checks, side by side, on `main` and on pull requests.

## Bring your own music

| File                                   | What happens                                                                       |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| MusicXML (`.musicxml`, `.xml`, `.mxl`) | Best. Exact notes, rhythm, repeats, hands and any printed fingering.               |
| MIDI (`.mid`)                          | Works. Rhythm, hands and spelling are estimated, because MIDI does not store them. |
| PDF or photo                           | Not in the app. Export MusicXML from MuseScore instead: File, Export.              |

Adding music needs an account. What you add is only visible to you. Without an account you can learn
every public piece, and your progress stays in this browser. When you sign in you can take it along.

## The catalogue

The app offers whatever an admin has made public. The scores collected for it, about 9,400, are not
in git. Most, 8,688, are from [PDMX](https://zenodo.org/records/15571083), a collection of scores
shared as public domain on MuseScore. Another 690 are easy arrangements for beginners from
[G Major Music Theory](https://gmajormusictheory.org) and
[Making Music Fun](https://www.makingmusicfun.net), read from their PDFs.

To make the PDMX part:

1. Download `PDMX.csv`, `metadata.tar.gz` and `mxl.tar.gz` into one folder outside the project.
2. `node scripts/catalogue/select.ts <folder>` picks piano pieces with 100 views or 5 favourites.
3. `node scripts/catalogue/analyse.ts <folder>` runs each through the app's importer and engraver.
   It carries on where it stopped. Delete `picked/analysis-*.jsonl` to start over.

To add the beginner arrangements, with a second folder outside the project:

1. `node scripts/pdf-scores/collect.ts <sites>` saves the free scores, slowly, one at a time.
2. `node scripts/pdf-scores/convert.ts <sites>` turns them into MusicXML. A score is kept only when
   every symbol was understood and every bar adds up. `left-out.json` says why the others were not.
3. `node scripts/catalogue/analyse.ts <sites>/gmajor`, and the same for `<sites>/makingmusicfun`.

Then `node scripts/catalogue/build.ts <folder> <sites>` writes `catalogue/built/`. Leave out
`<sites>` for PDMX alone.

### A PDF of your own

`node scripts/pdf-scores/file.ts <score.pdf>` writes an `.mxl` file beside the PDF, to add in the app
like any other. It reads PDFs that MuseScore made, not scans or photos, and lists what to compare
with the PDF.

### Put them in the app

`node scripts/catalogue/pack.ts` writes `catalogue/upload/`, one file per piece with its title,
difficulty, source and licence inside. Sign in as the admin, drop a folder on the page, and choose
who can see the scores. Uploading the same folder again only sends what is missing or
has changed, and a changed piece takes the place of its older version, with its progress and favourites. With `vp dev` the
admin is whoever makes the account `admin@example.test`.

| Folder                   | Files | What it is                                                         |
| ------------------------ | ----- | ------------------------------------------------------------------ |
| `musescore-open-licence` | 1,055 | Free to publish as far as anyone can tell                          |
| `musescore-traditional`  | 264   | Called traditional by the uploader, but some are modern songs      |
| `musescore-to-check`     | 7,369 | Two licences that disagree, or a composer who is modern or unknown |
| `gmajor`                 | 452   | The site asks for permission before its files are in another app   |
| `makingmusicfun`         | 238   | The site has terms of its own                                      |

"Everyone, if the licence is open" makes only the first folder public, whatever you drop. Make
others public one by one, from the menu on each, once their rights are clear.

## Deploy

You need a Cloudflare account on the Workers Paid plan: checking a password takes more computing time
than the free plan allows for one request.

Put two secrets in `.env.deploy`, which git ignores:

```ini
ADMIN_EMAIL=you@example.com
BETTER_AUTH_SECRET=<what `openssl rand -hex 32` prints>
```

Then:

```sh
vp exec cf auth login
vp build
vp exec cf deploy --prebuilt --secrets-file .env.deploy            # also makes the database and bucket
vp exec cf d1 list                                                 # shows the id of the database
vp exec cf d1 migrations apply <database id>
```

**Then create the admin's account straight away.** Addresses are not verified, so whoever signs up
first with `ADMIN_EMAIL` is the admin. After that nobody else can use the address.

Later, `vp run deploy` is enough. When there is a new file in `migrations/`, apply it first.

## Practise

- **Listen** plays the passage and shows the hands.
- **Wait for me** holds at each note until you play it. Playing the first note starts it, so your
  hands can stay on the piano. Rhythm is judged against your own pace.
- **In time** counts you in and judges every note against the beat.
- Drag across bars on the sheet to practise just those. Click a note to jump to it.
- Settings, **Timing delay**: measure it once per piano and speaker set-up, so "late" means you and
  not the cable.

| Key         | Does                                              |
| ----------- | ------------------------------------------------- |
| Space       | Start, pause, continue                            |
| Enter       | The suggested next step after a pass              |
| R, L        | Start again, repeat these bars                    |
| Left, Right | Previous or next note                             |
| 1, 2, 3     | Listen, wait for me, in time                      |
| A to K      | Play notes without a piano. Z and X change octave |

MIDI reports which key you pressed, not which finger. The app shows fingering but cannot check it.

## Develop

`docs/ARCHITECTURE.md` explains how it fits together.

```sh
vp check --fix      # format, lint, types
vp test             # unit tests
vp run test:e2e     # the real app in Chrome with a simulated MIDI piano
vp build            # Cloudflare Worker output
```

## Credits

- 3D piano, hands and hand motion: [OpenPiano](https://github.com/qiao/openpiano), MIT, with changes
  from [Stave](https://github.com/noah-pham/stave), MIT. Hand mesh by Dan Ulrich, Blender Studio, CC0.
- Piano recordings: Salamander Grand Piano by Alexander Holm, CC BY 3.0. See `public/piano/CREDITS.txt`.
- Catalogue: [PDMX](https://zenodo.org/records/15571083) by Phillip Long, Zachary Novack, Taylor
  Berg-Kirkpatrick and Julian McAuley, CC BY 4.0.
- Engraving: [Verovio](https://www.verovio.org), LGPL 3.0.

## Licence

[MIT](LICENSE). Some parts come from others and keep their own licence:

- `vendor/openpiano/`: [OpenPiano](https://github.com/qiao/openpiano), MIT. The notices are in that folder.
- `public/piano/`: Salamander Grand Piano by Alexander Holm, CC BY 3.0. See `CREDITS.txt` there.
- `public/stage/`: hands by Dan Ulrich, CC0. See `credits.txt` there. The piano is from OpenPiano.

The scripts that read PDFs use [MuPDF](https://mupdf.com), which is AGPL. It is not part of the app.
No collected sheet music is in this repository, and this licence says nothing about its rights.
