# Alpenglow project preference

The owner wants incremental improvements that preserve the original graphics, golden-hour lighting, scenery and atmosphere. Use the [original in-browser view](Alpenglow-preview.jpg) and the web scene in commit `48e6a11` as the visual baseline.

For future iterations, keep the original ridge composition and rendering quality unless the owner asks to change them. Match the existing warm, translucent controls and keep the meadow visible during play. Compare the same starting view after changes. Keep keyboard, touch, graphics presets and the offline build working.

The first multiplayer arrival and solo player start at the original ridge. Later visitors appear nearby. Keep the map aligned with world geometry, preserve opt-in voice, and verify that disconnected players disappear from both the scene and the map. Run `npm test` and `npm run build`. Check multiplayer with two independent tabs on the same server and solo play by opening `Alpenglow.html` offline.
