# Scout 1:24 kit builder

A one-page website for building your own 1:24 scale Scout Traveler or Terra. Pick the truck, its options and
the filaments you own, look at it in 3D, and download one 3mf with every plate laid out and grouped by color.

Everything runs in your browser. Nothing is uploaded.

**Status: early.** The parts fit together on screen and the plates slice, but nobody has printed and built a
whole kit yet.

## Printing a kit

1. Open the 3mf in OrcaSlicer. It is set up for a Bambu Lab P2S with a 0.4 nozzle. For another printer, choose
   yours in the slicer; the bed has to be 256 x 256 mm or larger.
2. Match the filaments in the file to the spools you load. TPU (the tires) goes on the outside spool, not
   through an AMS.
3. Slice every plate and look for warnings before you print, above all on the body and the chassis.
4. Use "Play build" on the page to see the order the parts go together.

No AMS? Choose "paint" under Lights and color the small lights with a paint pen.

## Running it on your own computer

The page loads its parts with `fetch`, so it needs a web server, not a double click:

    python3 -m http.server 8000

Then open http://localhost:8000

## What is in here

| Path | What |
|---|---|
| `index.html` | the page |
| `js/pack.js` | lays out the plates and writes the 3mf |
| `data/` | the 3D view, the part list and the print settings |
| `print/` | every part in its print position, at full resolution |
| `js/vendor/` | three.js r128 and its OrbitControls (MIT license, see `LICENSE-three.txt`) |

These files are generated from a separate CAD project, so a change made here is overwritten by the next update.

## Not official

This is a fan project. It is not made, endorsed or sponsored by Scout Motors. "Scout", "Traveler" and "Terra"
belong to their owners.
