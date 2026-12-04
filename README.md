# Dental clinic building — walkable website

A first-person walk through the four floors (ground parking, 2F dental clinic, 3F dental supplier office,
4F storage, AC plant and event space).
Static files only: no build step, no server code.

**Design concept only — not for construction.**

## Try it on this computer

    python3 -m http.server 8765 --directory web

then open http://localhost:8765. (Opening `index.html` by double-click does not work: browsers block the model download from `file://`.)

## Controls

| Key | Action |
|---|---|
| W A S D / arrows | walk |
| Mouse | look (click the page first; Esc releases the mouse) |
| Shift | walk faster |
| 1 2 3 4 | jump to the ground, 2nd, 3rd or 4th floor lift lobby |
| N | day / night |
| L | interior lights on / off |

The stairs work: walk up or down them.

## Publish on GitHub Pages

1. Create a repository and put the **contents of this `web` folder** at its root (so `index.html` is at the top).
2. Repository → Settings → Pages → Source: "Deploy from a branch", branch `main`, folder `/ (root)`.
3. The site appears at `https://<account>.github.io/<repository>/` after a minute or two.

The `.nojekyll` file must stay: it tells GitHub Pages to serve the files as they are.

## Regenerating the assets

Everything in `assets/` is written by `dental_clinic/web_export.py` from the same script that builds the video scene:

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python dental_clinic/web_export.py

It bakes the lighting twice (daylight only, interior lights only), which takes about an hour.

## Credits

Furniture and vehicle models are from Sketchfab under Creative Commons licences; the list with authors is behind the
**Credits** button on the page and must stay there. Textures, plants, tree and sky: Poly Haven (CC0). Rendering: three.js (MIT).
