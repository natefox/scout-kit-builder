# Scout 1:24 kit builder

**Try it: https://natefox.github.io/scout-kit-builder/**

A one-page website for building your own 1:24 scale Scout Traveler or Terra. Pick the colors, the options and your print bed size, look at the truck
in 3D, and download print-ready plates, laid out and grouped by color. It works with Bambu Studio, OrcaSlicer and PrusaSlicer, and there are plain files
for the others.

Everything runs in your browser. Nothing is uploaded.

**Status: early.** The parts fit together on screen and the plates slice, but nobody has printed and built a whole kit yet.

## Printing a kit

1. Choose the print bed size on the page:
   - **Large, 250 x 250 mm and up:** every part prints in one piece.
   - **Small, 180 x 180 mm and up:** the chassis, and the Traveler's body, come in two halves that you glue together.
2. Choose your slicer:
   - **Bambu Studio / Orca:** one 3mf project with every plate and all the settings. It starts out as a Bambu Lab P2S (small beds: A1 mini) with a 0.4 nozzle
     and Generic filaments. Choose your own printer and filament there. The parts keep their own layers, walls, infill and supports.
   - **PrusaSlicer / Other:** a zip with one plain 3mf per plate and READ_ME_FIRST.txt, which lists the settings and the colors to load. PrusaSlicer reads the
     settings from the files. In any other slicer, set them yourself.
3. Match the colors in the file to the spools you load. TPU (the tires) goes on the outside spool, not through an AMS.
4. Slice every plate and look for warnings before you print, above all on the body and the chassis.
5. Use "Play build" on the page to see the order the parts go together.

No AMS or other multi-color unit? Choose "paint pen" under Lights and color the small lights by hand.

## Running it on your own computer

The page loads its parts with fetch, so it needs a web server, not a double click:

    python3 serve.py

That opens the page in your browser. Ctrl+C in the terminal stops it.

## What is in here

| Path | What |
|---|---|
| `index.html` | the page |
| `js/pack.js` | lays out the plates and writes the files |
| `data/` | the 3D view, the part list and the print settings |
| `print/` | every part in its print position, at full resolution |
| `js/vendor/` | three.js r128 and its OrbitControls (MIT license, see LICENSE-three.txt) |
| `serve.py` | a small web server for looking at the page on your own computer |

These files are generated from a separate CAD project, so a change made here is overwritten by the next update.

## License

The parts, the page and the kits it makes are under [CC BY-NC-SA 4.0](LICENSE). You can print, share and change them, as long as you

- name this project and link to it,
- do not sell the parts, the files or prints of them, and
- share your changes under the same license.

three.js in `js/vendor/` is not ours and has its own MIT license.

## Not official

This is a fan project. It is not made, endorsed or sponsored by Scout Motors. "Scout", "Traveler" and "Terra" belong to their owners, and the license above does not cover them.
