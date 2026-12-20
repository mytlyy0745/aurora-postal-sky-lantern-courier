# aurora-postal-sky-lantern-courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/mytlyy0745/aurora-postal-sky-lantern-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/mytlyy0745/aurora-postal-sky-lantern-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**AURORA POSTAL — Sky Lantern Courier.** You fly the mail in a cream-and-crimson floatplane across one archipelago 4.4 km wide and 3.2 km deep: read the wind, drop glowing lantern crates onto village pads for the people waiting below, climb for the golden rings if the fuel allows, then bring her home to runway 01 through the windshear and sign the landing. Pure static files — no libraries, no network, no image or audio assets. Every pixel is Canvas 2D code and every sound is synthesized with WebAudio.

The game is built around a single honest simulation. `physics.js` flies a real position on the chart in metres, so the drop predictor, the chart, the PAPI, the fuel projection and the landing grader all read the same numbers instead of inventing their own. The scene cameras follow that state rather than a script — deliveries made, altitude, distance to the strip — so the takeoff lane, the noon lagoon and the aurora finale are moments a live pilot reaches by flying there; C or V then steps away from them to a true chase camera behind the wing, and again into the cockpit, before handing the frame back. Screenshot mode (`?shot=…`) is staging, and the code says so where it does it. The flight frames start from replayed routes whose deliveries, rings and, for the log, landing go through the same scoring and grading functions a live run uses, so the money has the arithmetic it would have had in the air; staging then stops the replay at a chosen second and places the aeroplane for the photograph, with position, attitude and fuel set in the code, and the cockpit frame goes further and hands the live cockpit a short-final approach in the shear (`stagedCockpitShot()` in `cockpit.js`). The spray frame is the exception in the other direction: it steps the real departure in sixtieths until she's on the step, so that second is one a player who touches nothing genuinely sees. Either way the renderers, the instruments and the scoring functions are the live ones, and `main.js` recomputes wind, navigation, fuel projection and warnings for the frozen state before it draws it; what staging chooses is where the aeroplane is and when the shutter falls, not how anything is drawn or scored.

## Three routes, three hours of the day

Routes unlock in order, and each one changes the light, the weather and the fuel you start with.

| Route | The flight |
| --- | --- |
| **Dawn Run** — 5 stops, 3 rings, par 3:45 | The longest line on the chart, with one big reversal, in a light north-westerly before sunrise. Gentle weather, but the tanks barely outlast par. |
| **Aurora Express** — 4 stops, 4 rings, par 2:58 | The centrepiece. Festival lanterns have to arrive before anyone lights them, so the route leaves at **noon over the coral lagoon** — the game's only daylight and its only top-down camera, where transparent shallows, coral heads and sandbars are readable from above. Once Lumen Bay and Tern Island have their crates the light fails as you work north into the **sunset** at Starling Point and Moss Harbor. Then, with the last crate down, being above 320 ft puts you **over the sea fog under the aurora in full storm**, with every village letting its lanterns go into one river of light running home. Altitude decides when that scene ends, not distance — it holds until you descend below 230 ft, so you come through the deck on your own schedule, into the shear on final. |
| **Volcano Final** — 3 stops, 2 rings, par 1:52 | Barely half the Dawn Run's distance and still the hard one. Ridge sink off the volcano, 19 kt with 14 kt gusts, the strongest low-level shear in the game, and tanks at 70% — flown gently there's plenty, flown flat out with a go-around there isn't. |

## The loop

1. **Briefing, and one real decision.** The briefing prints the route, the weather, the par and the fuel margin in words. Then you choose the load: keep the fuel, or offload 12 points of it for a spare festival crate strapped between the floats. Both endurances come from the physics projection, so the trade you read is the trade the simulation keeps.
2. **Take off from the water, then fly the legs.** Every route starts on the lane south of the home quay, already taxiing between the lantern buoys: full power, up through the hump, on the step past 50 kt and off at 63, with the harbour launch chasing her down the lane. Energy then trades between speed and height, bank raises the stall speed, gusts and thermals work on the aeroplane, and the autopilot has the first leg until you touch the controls. The chart (Tab) shows where you actually are, what's delivered and what's left.
3. **Drop the crates.** The predictor integrates the crate's real fall through the current wind and marks where it would land if you let go now — offset upwind or watch it drift. Accuracy is graded from the metres the crate actually came to rest from the pad (Bullseye to Scraped In), a miss halves the combo and costs a go-around, and the spare crate re-arms the winch in two seconds instead of seven.
4. **Take the risks you chose.** Rings sit above the cruise line, so each one is a climb you pick, scored by how centrally your flight path pierced the gate. A combo chain with a shrinking clock rewards keeping the route moving without erasing a good run for one slow approach.
5. **Land her.** On final the headwind falls away in a shear layer below about 380 ft, with a downdraft to match. Put her down, bounce and fly her back on, float long and go around, or ditch in the sea and take the tow home — the deliveries stay made, but the clock, the tanks and the bent airframe remember. Landing early is a plan too: the harbour crew refuels and patches her.
6. **Read the log.** The results ledger shows its own arithmetic — mail, rings, landing, time, style, and the settlement for the load choice, whether the spare crate was spent, brought home sealed, or never aboard. Three stars reward three different virtues: finish, beat par, fly it cleanly.

## What's simulated

- **Drop prediction and parcel ballistics** — the predictor integrates the same parcel model every frame, using the aeroplane's current wind, so the mark shows where the crate would land if you let go now. Once it's away, the crate inherits your velocity plus the wind, falls under a canopy through weather sampled at its own position, and lands where it lands — the gusts get their say too.
- **Water departures** — the ground state in `physics.js` runs the whole takeoff (6.2 kt a second on the floats, nose up past 50, airborne at 63, slower if she's bent), and the camera that films it reads that speed for everything wet: the wakes converge under the floats, the buoys sweep past at the speed she's actually making, and the rooster tails are ballistic water off the steps, not a loop. Ditching and floating use the same state, so a water landing you survive is one you can take off from again.
- **Rings** — an ellipsoid gate (150 m either side of its centre, 260 ft above or below it) tested against the flight-path segment, so a fast pass can't step over it between frames.
- **The load choice** — fuel against a spare crate, settled openly in the log at par's own rate, so insurance is legible without becoming a free lunch.
- **Weather, shear and go-arounds** — per-route wind, gusts, turbulence and thermals; a shear layer near the runway that takes the headwind and adds sink; a circuit that reopens when you fly past the far end instead of failing you.
- **Approach and landing grading** — glidepath deviation, cross-track, sampled approach stability, then sink, speed against Vref, centreline, touchdown point, alignment, bank and bounces, graded S to D.
- **Fuel as a plan** — endurance projected from your actual burn against the distance, turns, circuit and one go-around the rest of the route needs, with warnings while there's still time to act.
- **The postal chart** — a full hand-lettered chart of the archipelago on Tab, from the title, briefing, flight or pause, with the aeroplane plotted where physics flew it.
- **Three cameras on one key** — C or V cycles the scene cameras the route chooses, a true chase camera behind the wing, and the cockpit, on every route and in the pause as well as in flight. The chase view is the one you can simply fly from: the camera trails the heading by a slice of the bank and takes up only a third of the roll, so entering a turn swings the nose across the frame and tilts the horizon without bolting the world to the wing, and everything ahead of the nose is the simulation's own geography through one perspective — a terrain mesh sampled from `terrainHeightAt()`, the rings at their charted coordinates and heights and facing the leg that arrives at them, the villages and pads where `missions.js` put them, the runway in its own frame, and a lantern buoy every 150 metres along the legs, skipping the stretches that cross land. The choice the scene cameras price on a card is drawn in the world here instead: a gold line flies up through the gate and down to a drop point above the pad, a thinner cool line descends from now, both priced to mirror the HUD card's arithmetic figure for figure, while a dotted arc integrates the crate's real fall through the current wind so you can see whether letting go now is a plan or a wish. The one liberty is relief. The physics terrain is a sum of steep gaussians on a map compressed to 4.4 km, so the drawn heights run through a compressive curve that keeps the volcano a mountain and lets the villages sit on low green islands; positions, distances, ring heights and every HUD number stay the simulation's. Its HUD is the smallest in the game — destination, the ring or the crate, speed, height — because behind the wing the middle of the frame belongs to the flying.
- **The cockpit** — a full instrument seat, the second press of C: attitude, airspeed with a moving stall band and Vref bug, altimeter, vertical speed, engine cluster, runway and live PAPI in the glass on final.
- **A limited autopilot** — it flies cruise, drop runs, the approach join and final, then hands the aeroplane back once she's below 185 ft above the strip, because the landing is yours. It's good at the mail line, and the game doesn't pretend otherwise: lean on it, time the release off the predictor, and a bullseye is still there to be had. What it never does is the part worth scoring — its objective is only ever the next village or the runway, so the golden rings above the cruise line are yours to climb for, the style money shrinks the longer you let it fly, and the landing it can't sign for you at all.
- **Recipients** — twelve named people, one per stop, each with a face, a line before the drop and a different one after the crate is down.
- **A persistent flight log** — unlocks, per-route best score, time, stars, accuracy and best landing grade, attempts and lifetime totals in `localStorage`, sanitized field by field so a corrupt log can't take the title screen down. Only a finished route unlocks the next one or sets a time.
- **Synthesized audio** — engine note from the spooled rpm the physics computed, wind that rises with airspeed, stall buffet you hear before the nose drops, chimes for good news and plainer sounds for bad.
- **Accessibility** — a polite live region announces route selection, the briefing and load choice, key flight events such as stall, windshear, fuel critical, go-around and the autopilot hand-back, plus results and failures. Keyboard, pointer drag and gamepad all produce the same control object.

## Controls

| Input | What it does |
| --- | --- |
| `A` / `D` or `←` / `→` | Bank |
| `W` / `S` or `↑` / `↓` | Pitch (W climbs) |
| `Shift` / `Ctrl`, or `R` / `F` | Throttle up / down |
| `1` `2` `3` `4` | Throttle detents: idle, approach, cruise, full |
| `Space` | Release a crate (also: start from the briefing, fly it again on the results screen, take the tow after a ditching) |
| `H` | Autopilot on / off — touching the controls also takes her back |
| `C` or `V` | Cycle cameras: scene cameras → chase behind the wing → cockpit |
| `Tab` or `N` | The postal chart |
| `E` | Take off again when afloat; also toggles the load choice in the briefing |
| `Enter` | Confirm: briefing, departure, next route |
| `P` or `Esc` | Pause (Esc, P, Enter and Backspace all close the chart) |
| `M` | Mute |
| `Backspace` | Back to the title (from the pause, briefing, results or crash screen) |
| `←` / `→` on the title and briefing | Choose the route; choose fuel or the spare crate |
| Mouse or touch drag | Fly toward the pointer; click route cards and briefing choices; double-click releases a crate |
| Gamepad | Left stick flies, triggers and right stick share the throttle, face buttons take the winch, autopilot and view, D-pad selects |

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Node 22, standard library only, no build step. `game/` is plain static files, so any static server works just as well; the game needs no network once it's loaded. `--port 3000` moves the port.

## Where everything lives

The simulation and the scoring live in the first three files. Everything after them is a camera or an instrument reading that state, and the systems inside each file are named rather than left to an outline to guess at.

| File | What it owns |
| --- | --- |
| `game/src/physics.js` | The simulation: position in metres, energy, stall and spin, **route weather and windshear**, **drop prediction and parcel ballistics**, ring gates, **approach state and landing grading**, fuel projection, **the autopilot**, ground handling, fuel stops, the tow home, and which camera the flight has earned. |
| `game/src/missions.js` | Routes as data (stops, rings, weather, pars, starting fuel), scoring with one invariant, the combo clock, **the load-choice settlement**, stars and failures, and **the persistent flight log**. |
| `game/src/main.js` | The runtime: screens, the fixed-substep flight loop, events into sound and one line of text, the chart key, the briefing decision, scene hysteresis for the lagoon and aurora, the three-camera cycle on C, screen-reader announcements, and screenshot staging, fenced off and labelled as such. |
| `game/src/world.js` | Screen composition — and inside it **the full postal chart** (regions, lettering, routes, the aeroplane's real position), the dawn fjord, the volcano dusk, delivery celebrations, title route cards, briefing, pause, results ledger and crash screens. |
| `game/src/hud.js` | The scene-view instruments — and inside it **the twelve recipients** with their before-and-after lines, the minimap, heading tape, warnings in the simulation's priority order, and **landing guidance with a live touchdown forecast**. |
| `game/src/cockpit.js` | The courier's seat: aged-paper dials in brass cases, the approach through the glass with a live PAPI, and tower calls driven by `physics.approachState()` rather than a script. |
| `game/src/chase.js` | **The camera you fly from**, the first press of C: behind the wing with a little lag in the turn, the whole archipelago in one perspective from the simulation's terrain, rings, villages, pads, runway and lantern buoys, the ring-or-direct choice drawn as two priced lines in the world with the crate's predicted fall dotted through the wind, one light per route, and the game's smallest HUD. It knows nothing about screenshots — it never reads `shotMode`, so live on C and in a staged frame it photographs the state it's handed in exactly the same way. |
| `game/src/spray.js` | **The water takeoff every route starts with**: the lane each route points at its first stop, the harbour-launch camera low off her port quarter, and the spray, wakes and buoys projected in that camera's own metres so they follow the simulated speed — glass at taxi pace, white water at sixty knots. It also films floating, splashdowns and taking off again. |
| `game/src/lagoon.js` | Noon over the coral lagoon: the top-down track-up camera, transparent shallows, channel buoys, the predictor's mark on the water and her shadow on the sandbars. |
| `game/src/aurora.js` | The finale above the sea fog: the curtain in storm, lantern streams rising through the cloud deck, and the river of light down the leg home. |
| `game/src/terrain.js` | The procedural archipelago: volcano, lighthouse, villages, rice terraces, the lit runway, cloud passages, rings and the delivery moment. Deterministic from hashes, so the world is identical on every load. |
| `game/src/aircraft-render.js` | A real little 3D model of the floatplane, projected through a model camera that reframes by scene, and reused by the chase view, shaded per surface against the sun. |
| `game/src/instruments.js` | Round gauges whose limits move with the simulation: the stall band for this bank and damage, the Vref bug, height above ground once the ground gets close, and the warning lamp that lights the gauge a danger belongs to. |
| `game/src/input.js` | Keyboard, pointer and gamepad into one control object, with edge-triggered actions so key repeat can't strobe the pause screen. |
| `game/src/aircraft.js` | Flight state and the stick's answer: bank, pitch and throttle smoothing that `physics.js` then puts through real air. |
| `game/src/audio.js` | The offline WebAudio mix that follows the simulation: rpm, wind, buffet, chimes and honest warnings. |
| `game/src/particles.js` | Event-driven lantern effects: delivery celebrations, ring bursts, splashdown spray, speed streaks and the flocks. |
| `game/src/palette.js` | Colour, time-of-day palettes and the deterministic hash helpers everything scatters from. |
| `serve.ts` / `main.ts` | A tiny static server for local play, and the make.fun entry packager. |

---

<sub>Entered on [make.fun](https://make.fun/?ref=89k0z65b&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
