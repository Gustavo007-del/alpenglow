# Alpenglow project preference

The owner wants incremental improvements that preserve the original graphics, golden-hour lighting, scenery and atmosphere. Use the [original in-browser view](Alpenglow-preview.jpg) and the web scene in commit `48e6a11` as the visual baseline.

For future iterations, keep the original ridge composition and rendering quality unless the owner asks to change them. Match the existing warm, translucent controls and keep the meadow visible during play. Compare the same starting view after changes. Keep keyboard, touch, graphics presets and the offline build working.

The live site is https://alpenglow-zeta.vercel.app. All hosted arrivals, including the first, should spawn randomly in different open parts of the meadow. The original ridge remains available with R and in offline play. Keep one shared online world across networks, align the map with world geometry, preserve opt-in voice, and verify that disconnected players disappear from both the scene and map. Run `npm test` and `npm run build`. Check multiplayer with two independent connections and solo play by opening `Alpenglow.html` offline.
