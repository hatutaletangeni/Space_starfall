# Space Starfall · handbook field guide

This update builds on the flight, graphics recovery and sampling fixes in [#171](https://github.com/hatutaletangeni/Space_starfall/pull/171). Both standalone editions work offline. Keep a full archive including photos before changing editions or moving a save. A local browser save can be specific to a file path.

## Three things to try

1. Open **Mission → Navigate → Quick start**. Skip or replay it at any time. In **Graphics & photo**, start with Classic. Try Enhanced for surface lighting and edge smoothing, or Cinematic for bloom. Check the actual rendering path in the panel. If steering feels sluggish, lower the resolution limit or return to Classic. **Capture view → Save PNG** saves the current canvas. Only a powered remote camera and successful downlink count as mission photo evidence.
2. Open the chart with **M**, search for **comet**, expand a system and select a nucleus. Align with **G**, approach with **Shift+W**, release warp and let relative motion settle. Hold **C** to descend in Assisted flight. If contact is rejected, brake and retry. On EVA, attach the safety line near the ramp before exploring. Use the multitool spectrometer, stay on the surveyed patch while extracting and return to the ship to stow the 2 kg ice lot. Save and reload. Check both the hold and the remaining deposit. A line limits travel to 60 game units and protects work during jets.
3. At a gas giant, open **Mission → Explore → Atmospheric probe**. For a physical sample, coast at 120–200 km below 200 m/s and keep the link alive through the winch cycle. For a deeper reading, release an independent probe at 120–400 km below 12 km/s. Check the parts list before committing 3 kg of hardware and 250 kJ. The probe descends on its own, with up to ten simulation minutes of battery. Blackouts interrupt telemetry. Heat, pressure and power can end the mission. Each save supports twelve drops, one active at a time. Only the winch returns a sample.

## How to check all six programmes

| Programme | Evidence to inspect | Remaining acceptance work |
|---|---|---|
| Graphics | Flight visuals and optics browser tests exercise exhaust, landed hull, zoom, rendering modes, PNG and fallback. [Frame times](../reports/handbook-frame-times.md) give a software baseline. | Compare moving shadows, water, weather, star colour, rings, vehicles and wildlife across day and night on actual GPUs. The material model groups meshes. It does not provide individually authored surfaces for every object. |
| Worlds | Comet and giant sampler tests cover moving targets, finite ice, charged hardware, telemetry and saved cargo. Existing climate, gravity and resource tests cover the underlying models. | Fly a complete approach from another system, compare seasons and hazards, then visit a cave and an ocean. Comet shape and loss are approximate. No permanent floating base is included. |
| Vehicles | Continuous flight, orbital propulsion and remote imaging tests exercise piloting, cargo, staging and cameras. | Carry the same mined lot through a truck ramp, two-world flight, delivery and reload in one campaign. Check autonomous routes and repair along the way. |
| Industry | Use Records to expand each expedition requirement. Check the original receipts for ore, refined products, installed machinery, powered transport, gas release and habitat consumption. | Complete the [8K acceptance run](STARFALL_8K_RELEASE_ACCEPTANCE.md) with no debug supplies or substituted stages. Check greenhouse and climate changes over time. |
| Ecology and science | Ecology browser tests and remote camera tests exercise encounters and image transfer. Compare field observations, remote media and their original identifiers after reload. | Follow a habitat over multiple seasons, inspect locomotion and population changes, and verify cave and ruin records in a full archive. |
| UX and stability | Quick start, keyboard focus, reduced motion, touch paths, historical imports, context recovery and standalone parity have separate checks. | Repeat on physical touch hardware with an old save and a fresh start. Inspect legibility, thermal slowdown and background recovery. |

## Release evidence

Local checks include 408 passing Node tests, both standalone parity checks and Chromium scenarios for both editions. Three historical imports cover 9536bc4, f6fa832 and 1d2b9a4. The comet test supplies the initial approach and uses runtime calls for survey and transfer. The giant tests supply an equipped carrier. These controlled scenarios cannot certify a human campaign.

For handbook lesson 53 keep one continuous save, the full media export, the frame-time JSON, the exact game revision and the device details. Record failures alongside successful stages. Hardware and full industrial campaign acceptance remain open.
