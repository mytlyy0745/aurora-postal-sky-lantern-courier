# aurora-postal-sky-lantern-courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/mytlyy0745/aurora-postal-sky-lantern-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/mytlyy0745/aurora-postal-sky-lantern-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)


**AURORA POSTAL — Sky Lantern Courier.** You fly the mail in a cream-and-crimson floatplane across one archipelago 4.4 km wide and 3.2 km deep: read the wind, drop glowing lantern crates onto village pads for the people waiting below, climb for the lantern postal gates if the fuel allows, then bring her home to runway 01 through the windshear and sign the waybill. Pure static files — no libraries, no network, no image or audio assets. Every pixel is Canvas 2D code and every sound is synthesized with WebAudio.

`physics.js` flies a real position on the chart in metres, so the drop predictor, the chart, the PAPI, the fuel projection, the radio and the landing grader all read the same numbers instead of inventing their own. The scene cameras follow that state rather than a script — deliveries made, altitude, distance to the strip. C or V then steps away from them to a true chase camera behind the wing, and again into the cockpit, before handing the frame back.

## The four screenshots

| | |
| --- | --- |
| ![Noon over the coral lagoon, Tern Island's crate under its canopy](screenshots/1-lagoon.jpg) | ![Sunset: the choice between the last lantern gate and Moss Harbor direct](screenshots/2-flight.jpg) |
| **1 — The lagoon at noon.** Lumen Bay has its mail and Tern Island's crate is falling through the real wind, three seconds before it comes down 28 m out.  | **2 — The fork at sunset.** Starling Point's bullseye is still being celebrated behind her while the card prices the fork: 282 m to the last gate and a climb to pay for it, or go direct and keep the seconds. |
| ![The cockpit on short final, in the windshear](screenshots/3-cockpit.jpg) | ![Touchdown: the signed waybill on runway 01](screenshots/4-touchdown.jpg) |
| **3 — The cockpit in the shear.** 240 m from the threshold, the headwind gone, 3 kt under Vref with the throttle already answering. | **4 — The waybill signed.** The rollout finished before anything was claimed: two stars, an A landing, 4/4 mail, 39% fuel, 6% damage — and the time star lost by six seconds, because the last gate really did spend the cushion. The stub names the next route it opened. |

Screenshot mode (`?shot=…`, the four above are `shots.json`) is staging, and the code says so where it does it. The Express frames replay one flight whose deliveries and gates go through the live scoring functions, so the money has the arithmetic it would have had in the air; staging then stops the replay at a chosen second and places the aeroplane for the photograph. The cockpit frame goes further and hands the live cockpit a short-final approach in the shear (`stagedCockpitShot()`), while the touchdown frame lets that same replay land — the forecast becomes the touchdown, the clock runs the rollout at 9.5 kt a second, and `finishMission()` signs it, which is why it lands six seconds past par instead of posing inside it. The spray frame isn't staged at all: it steps the real departure until she's on the step. Either way the renderers, instruments and scoring are the live ones, recomputed for the frozen state; staging chooses where she is and when the shutter falls, not how anything is drawn or scored.

## Three routes, three hours of the day

Routes unlock in order, and each one changes the light, the weather and the fuel you start with.

| Route | The flight |
| --- | --- |
| **Dawn Run** — 5 stops, 3 gates, par 3:45 | The longest line on the chart, with one big reversal, in a light north-westerly before sunrise. Gentle weather, but the tanks barely outlast par. |
| **Aurora Express** — 4 stops, 4 gates, par 2:58 | The centrepiece. Festival lanterns have to arrive before anyone lights them, so the route leaves at **noon over the coral lagoon** — the game's only daylight and only top-down camera. Once Lumen Bay and Tern Island have their crates the light fails as you work north into the **sunset** at Starling Point and Moss Harbor. Then, with the last crate down, being above 320 ft puts you **over the sea fog under the aurora in full storm**, with every village letting its lanterns go into one river of light running home. Altitude ends that scene, not distance: it holds until you descend below 230 ft, into the shear on final. |
| **Volcano Final** — 3 stops, 2 gates, par 1:52 | Barely half the Dawn Run's distance and still the hard one. Ridge sink off the volcano, 19 kt with 14 kt gusts, the strongest low-level shear in the game, and tanks at 70% — flown gently there's plenty, flown flat out with a go-around there isn't. |

## The loop

1. **Briefing, and one real decision.** The briefing prints route, weather, par and fuel margin, then you choose the load: keep the fuel, or offload 12 points of it for a spare festival crate strapped between the floats. Both endurances come from the physics projection.
2. **Take off from the water, then fly the legs.** Every route starts on the lane south of the home quay, already taxiing between the lantern buoys: full power, up through the hump, on the step past 50 kt and off at 63. The autopilot catches the climb until you touch the controls. Tab shows the chart; B opens the handbook.
3. **Drop the crates.** The predictor integrates the crate's real fall through the current wind and marks where it would land if you let go now — offset upwind or watch it drift. Accuracy is graded from the metres the crate actually came to rest from the pad (Bullseye inside 20 m to Scraped In at 115), a miss halves the combo and costs a go-around, and the spare crate re-arms the winch in two seconds instead of seven.
4. **Take the risks you chose.** The lantern gates stand above the cruise line, so each one is a climb you pick, scored by how centrally your flight path pierced the opening. Where the detour is in doubt the HUD prices it against going direct — seconds, points, reserve left. A combo chain with a shrinking clock rewards keeping the route moving without erasing a good run for one slow approach.
5. **Land her.** On final the headwind falls away in a shear layer below about 380 ft, with a downdraft to match. Put her down, bounce and fly her back on, float long and go around, or ditch in the sea and take the tow home — the clock, tanks and bent airframe remember. Landing early is a plan too: twenty-five seconds while the harbour crew refuels toward 92% and patches her. Contact with the mail done cuts to the rollout camera; nothing is signed while she's still rolling, so the only number on screen is the speed coming off at 9.5 kt a second. At walking pace the log signs itself and the waybill slides in on the strip — stars, the score against this route's previous best, the landing grade, mail/fuel/damage in boxes on the form, whether par survived and by how many seconds it didn't, and a perforated stub naming the next route.
6. **Read the log.** Enter, Space or E opens the harbour ledger from that waybill; a key pressed during the rollout can't skip the moment. The ledger shows its own arithmetic — mail, gates, landing, time, style, and the settlement for the load choice, whether the spare crate was spent, brought home sealed, or never aboard. Three stars reward three different virtues: finish, beat par, fly it cleanly.

## What's simulated

- **Drop prediction and parcel ballistics** — the predictor integrates the same parcel model every frame in the current wind. Once away, the crate inherits your velocity plus the wind and falls through weather sampled at its own position — the gusts get their say too.
- **The lantern postal gates** — two timber masts bolted to reef rocks in the channel, one great red beam across their heads, bunting on the high rope, six big paper lanterns and the envelope banner on the low one. The scene cameras and cockpit draw that same structure, near and far; threading it lights the banner first and runs the fuse along the beam. Under the carpentry it's an ellipsoid (150 m either side of its centre, 260 ft above or below it) tested against the flight-path segment at its closest approach, so a fast pass can't step over it between frames and a wide first pass doesn't spend it. The code still calls them `rings` in places, because that's what they were before the villages built them properly.
- **Water departures** — the ground state in `physics.js` runs the whole takeoff (6.2 kt a second on the floats, nose up past 50, airborne at 63, slower if she's bent); the camera reads that speed for everything wet, down to ballistic rooster tails off the steps. Ditching and floating use the same state, so a water landing you survive is one you can take off from again.
- **The load choice** — fuel against a spare crate, settled openly in the log at par's own rate.
- **Weather, shear and go-arounds** — per-route wind, gusts, turbulence and thermals; a shear layer near the runway that takes the headwind and adds sink; a circuit that reopens when you fly past the far end instead of failing you.
- **Approach and landing grading** — glidepath deviation, cross-track, sampled approach stability, then sink, speed against Vref, centreline, touchdown point, alignment, bank and bounces, graded S to D.
- **Fuel as a plan** — endurance projected from your actual burn against the distance, turns, circuit and one go-around the rest of the route needs, with warnings while there's still time to act.
- **The postal chart** — a hand-lettered chart on Tab or N, from title, briefing, flight or pause, with the aeroplane plotted where physics flew it.
- **Three cameras on one key** — C or V cycles the scene cameras the route chooses, a true chase camera behind the wing, and the cockpit, on every route and in the pause as well as in flight. The chase view is the one you can simply fly from: the camera trails the heading by a slice of the bank and takes up only a third of the roll, and everything ahead of the nose is the simulation's own geography through one perspective — terrain sampled from `terrainHeightAt()`, gates at their charted coordinates and heights, villages, pads, the runway in its own frame, and a lantern buoy every 150 metres along the legs. The choice the scene cameras price on a card is drawn in the world here: two priced lines, gold up through the gate and cool descending from now, mirroring the HUD card's arithmetic figure for figure, plus a dotted arc of the crate's real fall. The one liberty is relief, compressed so the volcano stays a mountain and the villages sit low; positions, distances and every HUD number stay the simulation's. Its HUD is the smallest in the game, because behind the wing the middle of the frame belongs to the flying.
- **The cockpit** — a full instrument seat, the second press of C: a moving stall band and Vref bug, runway and live PAPI in the glass on final, and the next lantern gate standing in the real sea ahead of the nose once it's inside 600 m and roughly ahead.
- **A limited autopilot** — it flies cruise, drop runs, the approach join and final, then hands her back below 185 ft above the strip. It's good at the mail line, and a bullseye is still there if you time the release. What it never does is the part worth scoring: the gates are yours to climb for, the style money shrinks the longer you let it fly, and it can't sign the landing.
- **Recipients** — twelve named people, one per stop, each with a face, a line before the drop and a different one after the crate is down.
- **A working radio on 121.50** — Harbor Tower and the village ground stations answer the same event list the simulation produces, so nobody invents a moment or a number. The village confirms your crate in the scoring entry's own metres and hands over the next leg's distance and bearing; a miss gets the wind down there instead of sympathy. The tower clears runway 01 when she's established on final, does the whole shear subtraction out loud — the wind above the layer, what the layer left, and the reserve seconds next to whether the circuit is affordable — and reads the bounce, the go-around and the graded touchdown back in the grader's figures. One voice holds the frequency: routine traffic queues one deep and goes stale, while a shear, dry tanks or a clearance steps on it. The strip queues last under the dangers; the cockpit keeps its own tower card. Staging never feeds the radio an event.
- **The pilot's handbook** — B (or ?) opens a four-spread printed handbook from any screen, and reading it holds the flight still the way the chart does. *Flying her* covers controls and energy, down to the 46-knot stall; *The mail* has the three runs, the crate grades in metres and the load trade; *Weather, fuel, damage* explains the shear layer, a fuel gauge read against the rest of the route, and damage that leaks; *Score and the log* says what a run pays, what the landing is graded on, and what the log keeps. Arrow keys turn the pages; B, Esc, P, Enter or Backspace puts it away and returns to wherever it was opened from.
- **A persistent flight log** — unlocks, per-route bests, attempts and lifetime totals in `localStorage`, sanitized field by field. Only a finished route unlocks the next one or sets a time.
- **A flight recorder, and an incident report that knows which ending it was** — the recorder samples altitude, terrain, speed, sink, bank, fuel, damage, stall and shear four times a second, keeps the last twelve seconds, and notes the events worth remembering (a stall, the shear, dry tanks, one minute of light). When a route ends badly the harbour office files that, not a generic crash screen: a red stamp says DITCHED, TERRAIN, AIRFRAME, DRY TANKS or AFTER DARK before you read a figure, the profile draws your real altitude over the ground you crossed so a mountain rising into a level aeroplane doesn't look like a descent into flat sea, and on an impact the bars put sink, speed and bank against the limits for the surface you actually hit — the floats take 3.2 m/s, the strip 4.0 — while a dry-tanks or after-dark ending gets tanks, light and damage instead. The causes come off the samples (a stall at the end, the knots the shear took, how broken she already was), and one line says what would have saved her. The tow, when there is one, is priced first: fifty seconds, tanks back to 55% if they were below it, the wing still bent, and the light that would leave — marked TIGHT when it is, useless when the tow itself would land after dark. Terrain, a broken airframe and nightfall don't get a tow. Delivered mail stays delivered either way.
- **Hands on the aeroplane** — pitch answers at full rate and eases back to trim over about a second and a half, so a tap can hold six degrees through the flare; bank keeps its quicker centring. The last key down wins its axis, and a mouse press has to drag or hold before it takes the stick, so the first click of a double-click release can't haul her toward the cursor.
- **Synthesized audio** — engine note from the spooled rpm the physics computed, wind that rises with airspeed, stall buffet you hear before the nose drops, chimes for good news and plainer sounds for bad. A release the winch can't make knocks low and short, the crate arming gets its own latch tick, and every radio transmission opens with squelch.
- **Accessibility** — a polite live region announces selection, briefing, stall, windshear, fuel critical, go-around, the hand-back, results and failures. 

## Controls

| Input | What it does |
| --- | --- |
| `A` / `D` or `←` / `→` | Bank |
| `W` / `S` or `↑` / `↓` | Pitch (W climbs) |
| `Shift` / `Ctrl`, or `R` / `F` | Throttle up / down |
| `1` `2` `3` `4` | Throttle detents: idle, approach, cruise, full |
| `Space` | Release a crate (also: start from the briefing, open the log from the waybill, fly it again on the results screen, take the tow after a ditching — or fly it again when there's no tow) |
| `H` | Autopilot on / off — touching the controls also takes her back |
| `C` or `V` | Cycle cameras: scene cameras → chase behind the wing → cockpit |
| `Tab` or `N` | The postal chart |
| `B` or `?` | The pilot's handbook, from any screen (`←` / `→` turn pages; `B`, `Esc`, `P`, `Enter` or `Backspace` closes it) |
| `E` | Take off again when afloat; also toggles the load choice in the briefing and opens the log from the waybill |
| `Enter` | Confirm: briefing, departure, the flight log from the waybill, next route; fly it again from an incident report |
| `P` or `Esc` | Pause (Esc, P, Enter and Backspace all close the chart) |
| `M` | Mute |
| `Backspace` | Back to the title (from the pause, briefing, waybill, results or incident report) |
| `←` / `→` on the title and briefing | Choose the route; choose fuel or the spare crate |
| Mouse | Drag to fly toward the pointer; click route cards and briefing choices; double-click releases a crate |
| Touch | A floating stick under one thumb, held THR +/−, RELEASE, and a small row for Enter, pause, autopilot, camera and E — the buttons press the same keys a keyboard would, so every screen already knows what they mean. Route and load are tapped on the cards themselves. The chart, the handbook, mute and Backspace aren't on the overlay |
| Gamepad | Left stick flies, triggers and right stick share the throttle, face buttons take the winch, autopilot, view and E, D-pad selects |

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Node 22, standard library only, no build step; any static server works too. `--port 3000` moves the port.

## Where everything lives

The simulation and scoring live in the first three files; everything after them is a camera or an instrument reading that state.

| File | What it owns |
| --- | --- |
| `game/src/physics.js` | The simulation: position in metres, energy, stall and spin, **route weather and windshear**, **drop prediction and parcel ballistics**, the lantern gates' ellipsoid and closest-approach test, **approach state and landing grading**, fuel projection, **the autopilot**, ground handling, fuel stops, the tow home, and which camera the flight has earned. |
| `game/src/missions.js` | Routes as data (stops, gates, weather, pars, starting fuel), scoring with one invariant, the combo clock, **the load-choice settlement**, stars and failures, and **the persistent flight log**. |
| `game/src/main.js` | The runtime: screens, the fixed-substep flight loop, events into sound, radio and one line of text, the chart key, the briefing decision, scene hysteresis for the lagoon and aurora, the three-camera cycle on C, screen-reader announcements, and screenshot staging, fenced off and labelled as such. |
| `game/src/world.js` | Screen composition, **the full postal chart**, dawn fjord, volcano dusk, the gate-or-direct fork, celebrations, title, briefing, pause, ledger. |
| `game/src/hud.js` | Scene instruments, **the twelve recipients**, minimap, warnings in priority order, the gate's price, and **landing guidance with a live touchdown forecast**. |
| `game/src/cockpit.js` | The courier's seat: aged-paper dials in brass cases, the approach through the glass with a live PAPI, the next lantern gate when it's earned the windshield, and tower calls driven by `physics.approachState()` rather than a script. |
| `game/src/chase.js` | **The camera you fly from**, the first press of C: the whole archipelago in one perspective, the gate-or-direct choice as two priced lines in the world, and the game's smallest HUD. It never reads `shotMode`. |
| `game/src/spray.js` | **The water takeoff every route starts with**: the lane each route points at its first stop, the harbour-launch camera low off her port quarter, and the spray, wakes and buoys projected in that camera's own metres so they follow the simulated speed. It also films floating and taking off again. |
| `game/src/lagoon.js` | Noon over the coral lagoon: the top-down track-up camera, transparent shallows, channel buoys, the predictor's mark on the water and her shadow on the sandbars. |
| `game/src/aurora.js` | The finale above the sea fog: the curtain in storm, lantern streams rising through the cloud deck, and the river of light down the leg home. |
| `game/src/finale.js` | **The rollout every route ends in**: the camera a finished route cuts to at contact on runway 01 — one ground plane in true perspective, the town and tower at their real distances — and the waybill that slides in once the ground model signs the log at walking pace, every figure read off the signed mission, including the score against the route's previous best when a live run actually saved one, the seconds the time star was lost by, and the stub naming the next route. Enter opens the harbour ledger from there. |
| `game/src/terrain.js` | The procedural archipelago: volcano, lighthouse, villages, rice terraces, the lit runway, cloud passages, **the built lantern postal gates** near and far, and the delivery moment. |
| `game/src/aircraft-render.js` | A real little 3D model of the floatplane, projected through a model camera that reframes by scene, reused by the chase view. |
| `game/src/instruments.js` | Gauges whose limits move with the simulation: stall band for this bank and damage, Vref bug, height above ground when it gets close. |
| `game/src/incident.js` | **The flight recorder and the judgement**: four samples a second for twelve seconds plus every notable event, then the report built from them — which of the five endings it was, contact figures against the sea's or the strip's limits, the causes the samples support, what would have saved her, and the tow priced in the light it would leave. |
| `game/src/incident-card.js` | That report as the harbour office's form: airmail border, the red stamp, the altitude-over-terrain profile with stall ticks, limit bars, and the decision with its price on it. Its debug crashes put a live aeroplane where the real physics finishes the job. |
| `game/src/radio.js` | **The station on the other end of 121.50**: Harbor Tower and the village grounds, listening to the simulation's events plus the geometry of final for the landing clearance, with a one-voice frequency, priorities and a stale-call rule. It owns the amber radio strip that queues last under the dangers. |
| `game/src/pilot-handbook.js` | The printed handbook B opens anywhere: four tabbed spreads on controls and energy, the mail, weather and tanks, and the log, drawn as a book and announced page by page to the live region. |
| `game/src/input.js` | Keyboard, mouse, touch and gamepad into one control object, with edge-triggered actions so key repeat can't strobe the pause screen, the last key down winning its axis, and the phone's floating stick and buttons. |
| `game/src/aircraft.js` | Flight state and the stick's answer: bank, pitch and throttle smoothing that `physics.js` then puts through real air. |
| `game/src/audio.js` | The offline WebAudio mix that follows the simulation: rpm, wind, buffet, chimes, squelch and honest warnings. |
| `game/src/particles.js` | Event-driven lantern effects: delivery celebrations, the fuse running along a gate's beam, splashdown spray, speed streaks and the flocks. |
| `game/src/palette.js` | Colour, time-of-day palettes and the deterministic hash helpers everything scatters from. |
| `serve.ts` / `main.ts` | A tiny static server for local play, and the make.fun entry packager. |

---

<sub>Entered on [make.fun](https://make.fun/?ref=89k0z65b&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
