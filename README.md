# Alpenglow

A single-page Three.js meadow with a controllable rabbit, built for browsers with WebGL 2. All of the geometry, textures, and animation data needed at runtime are served locally. The reference screenshot is not used in the scene.

## Run locally

Double-click **Alpenglow.html** to play offline. It contains the complete scene, models, scripts and textures.

For development use Node.js 22.12 or newer. Run `npm ci` on a fresh checkout, then `npm run dev`. Open the local URL printed by Vite. Use `npm run build` to regenerate both the standalone HTML and the static site in `dist`. Use `npm run preview` to test the build. Serve the `dist` files over HTTP at the site root.

## Explore

| Action | Input |
| --- | --- |
| Move relative to the view | WASD or arrow keys |
| Sprint | Hold Shift while moving |
| Jump | Space |
| Orbit the rabbit | Drag the landscape |
| Zoom | Wheel or camera distance slider |
| Face north | N or compass |
| Return to the ridge | R |
| Show or hide the interface | H |
| Settings and pause | Escape or sliders |
| Fullscreen | F where supported |

Touch devices have a movement stick and jump button. Push the stick to its edge to sprint. Drag the rest of the view to orbit. The speaker toggles synthesized wind and birdsong. Sound starts muted.

The explorable area is bounded by a 564 m × 564 m square. The rabbit stays on dry land and collides with tree trunks and the cabin exteriors. The farther mountain ranges provide the horizon. The sun stays at a fixed low angle.

## Implementation

- `src/world.js` defines the terrain, lake basin, tree distribution, and cabin foundations. The height grid is shared between placement, movement and vegetation shaders.
- `src/nature.js` shades the landscape and sky. Terrain and mountains are split into tiles for frustum culling. A static canopy shadow texture complements the moving directional shadow map.
- `src/meadow.js` reuses instanced grass, seed heads and flowers around the camera. Wind and displacement near the rabbit run in the vertex shader.
- `src/lake.js` combines displaced water geometry with animated ripples, reflection rendering, depth-dependent color and shoreline shading.
- `src/forest.js` switches nearby firs to 3D meshes, uses transparent tree cutouts in the distance and for the aspens, and places the cabin models, reeds and stones.
- `src/play.js` handles keyboard, mouse, touch, camera collision, jumping and audio. `src/rabbit.js` animates the joints of the rabbit.
- Graphics defaults to Auto. Select High for the densest grass or Performance for fewer blades and lower pixel count.

## Assets and sources

The bundled models are in [public/models](public/models). The generation scripts are optional and are not run by the site.

- [White Pet Rabbit by Mint](https://mint.gg/free-3d-models/white-pet-rabbit), CC0. The downloaded mesh and PBR textures were adapted with a skeleton, vertex weights and fur. Rebuild with `python scripts/rabbit.py`, which fetches the original unless given a local GLB.
- [Alpine cabin](public/models/cabin.glb), modeled in Blender with procedural roof tiles, weathered timbers and a woodpile. See [the wood scan credits and regeneration guide](scripts/cabin-assets/README.md).
- [Fir](public/models/fir.glb) and tree cutouts generated with `node scripts/trees.mjs`.
- Mountain height and lighting data generated with `python scripts/peaks.py` using NumPy and Pillow.
- CC0 materials from Poly Haven include [Grass Ground](https://polyhaven.com/a/grass_ground), [Leafy Grass](https://polyhaven.com/a/leafy_grass), [Rock Ground](https://polyhaven.com/a/rock_ground) and [Rocky Terrain](https://polyhaven.com/a/rocky_terrain).

## Edit in Blender

Open the files in [blender](blender) with Blender 5.2 or newer. Their image textures are packed. The website reads GLBs separately, so saving Blender edits leaves the current website intact.

| File | Editable contents |
| --- | --- |
| [Rabbit.blend](blender/Rabbit.blend) | Pose the Rabbit armature in Pose Mode. Body, guard hairs, eyes, glints and whiskers are separate. |
| [Cabin.blend](blender/Cabin.blend) | The Cabin collection has 21 parts, including hinged doors, wall sections, firewood, tile sets and roof framing. The building is an exterior model. |
| [Fir.blend](blender/Fir.blend) | Edit the trunk, dry twigs and four foliage sections. Use Material Preview for needle transparency. |
| Alpenglow.blend | The assembled valley includes the terrain and mountains, animated lake, rocks, reeds, trees, cabins, rabbit and a sample patch of grass and flowers. |

In the combined scene, use the Outliner to select a model or the first hut's individual parts. Other huts and nearby firs are collection instances. Use **Make Instances Real** for an independent object, then **Make Single User** for separate mesh data. Distant trees and aspens use textured planes. The rabbit is rigged in its rest pose. Real-time hopping, grass wind, camera-facing trees, and atmospheric lighting are implemented by the website. The lake has Blender shape keys for its waves.

To assemble a new combined file from the three standalone sources, run the following from the project root with Node.js, installed project dependencies and Blender on PATH.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/editable-scene.py
```

This regenerates `blender/Alpenglow.blend`. Save edits under another name first. The three `scripts/editable-<model>.py` scripts regenerate their corresponding standalone sources and can overwrite edits, so use them only for rebuilding.

When sending changed models back to the website, export a separate GLB and test it in a working copy first. The current cabin and fir loaders consume one baked mesh each. The rabbit uses a specific skeleton, scale, pivot layout and mesh named `Coat`, plus facial details added in `src/rabbit.js`. Match those conventions or adapt the loaders before replacing the original GLBs. Run `npm run build` to refresh the offline version after changes.

