# OpenPiano (vendored)

Code and assets from [OpenPiano](https://github.com/qiao/openpiano) at commit
`e868211014a4e4963b6491fc2f164488f46d2d39`, MIT licence (see `LICENSE`).

| Folder | From | What Stave uses it for |
| --- | --- | --- |
| `stage/` | `packages/stage/src` | WebGL upright piano, hands, lens |
| `motion/` | `packages/motion/src` | key action, hand motion and camera views |
| `fingering/` | `packages/fingering/src` | which finger plays each note |
| `score/` | `packages/score/src/types.ts` | note types only |
| `audio/` | `packages/audio/src` | `instrument.ts` (room, limiter, voices) and `calibration.json` |

Assets: `public/stage/` (piano and hand meshes, baked lighting plates; hand mesh
CC0, see `public/stage/credits.txt`) and `public/piano/` (Salamander grand
recordings, CC BY 3.0, see `public/piano/CREDITS.txt`).

Stave's changes are marked with `Stave:` comments:

- `stage/stage.ts`: crop the frame to the lesson's keys (`setCrop`), lesson key
  colours (`setMarks`), keys pressed on the screen (`setLiveTravel`), plate size,
  first angle and prefetch options, `camera` for hit tests. The focus follows the
  hands on screen; upstream averages eight more poses per frame, which stalls the
  first frame after a jump. A frame with an unchanged pose keeps its shadow and
  reflection.
- `stage/materials.ts`: sample the baked plates with the full-frame camera
  (`uPlate`) and paint lesson colours into the keys (`uMarks`).
- `audio/instrument.ts`: imports its two types from `audio/types.ts`, and `hold`
  sounds a key until it is let go.

`stage/index.ts` also exports the `Crop` type. Everything else is unchanged, so a newer OpenPiano can be diffed in.

Piano Lessons' changes are marked with `Piano Lessons:` comments:

- `stage/assets.ts`: loads from `/stage/` instead of `import.meta.env.BASE_URL`.
- `stage/stage.ts`: no blur, haze or dust in the cropped view, `setNames` prints note names on the
  keys under the hands, hands always start on the keys, `dispose` frees the WebGL context.
- `stage/materials.ts`: stronger lesson colours, and the note names.
- `motion/action.ts`: a hand never goes to the lap in a long rest. A hand without notes stays there.
