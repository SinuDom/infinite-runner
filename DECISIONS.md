# Decisions

The design was complete. These are the details it left open, or that had to be settled while building.

## Technology

- **three.js, Rapier and TypeScript instead of a game engine.** A visitor downloads less than 3 MB. An engine export would have used most of the 25 MB limit before the first model.
- **The mountain is computed before publishing.** `scripts/bake.ts` turns the listed points into terrain, paths and masks, and the browser loads one compressed file.
- **One simulation, 60 steps per second, on the host.** The tests and Practice run exactly the same code.
- **Guests walk on their own screen first.** The host follows as long as the position is believable, so walking feels immediate at 150 ms. Grips are shown at once and corrected if the host disagrees.
- **Delay buffer between 100 and 260 ms.** It grows only on uneven connections.
- **Room codes** use five letters without I, L, O, B, D, U, V, which are easy to mix up when spoken or read.

## The mountain

- **The temple tower is tall and carries a faint beam of light**, so it can be seen from the yard and every outdoor zone.
- **Light follows the furthest point the cart has reached,** not a clock.
- **Anchor posts on the steps** stand between the ramp and the stairs, where they do not block either.
- **Some scraps sit in cages** that open while somebody, or a dropped tool, rests on a plate nearby. Some are only visible with the lantern, and some are on top of blocks that have to be climbed.

## Playing

- **Steering:** W and S push and pull. A and D turn the cart. The front handles turn it most.
- **A parked cart** stays where it is after a return, until somebody grips it. Nobody has to run for the wedge first.
- **The wedge can be pulled out from a back handle,** so a team of two can start again on a ramp.
- **Climbing ledges:** jump at a wall of up to two metres and the porter pulls up. This works with the normal jump key.
- **A porter who falls down a cliff** and lands alive comes back beside the cart after about four seconds.
- **"Return to waystone"** can also be held on T at any time. It gathers the whole team.
- **Reaching a camp counts even without stopping.** The 40 points of repair need a rest there.
- **In camps the mountain answers harmlessly.** Birds fly up, nothing else.
- **Practice and hosted runs are saved separately.**
- **Awards:** a player without any of the listed achievements gets a friendly one, such as "Best Company".

## Look and sound

- **Reference pictures:** the request mentions a link with 100 more pictures, but no link arrived. The style comes from the seven pictures, the style guide and the shader in the art package.
- **Quality is chosen automatically** from the measured frame rate: first the resolution changes a little, then grass, shadows and distance. All levels keep the same colours and shadow edges.
- **A teammate directly in front of the camera is hidden** for that moment.
- **Colour-blind markers:** noise is also shown as a number, and the ring on an anchor post is broken when free and solid when a rope is tied.
- **Lamps do not cast shadows of their own.** The sun or the moon does.

## Publishing

- **Netlify adds a small badge script to sites on its free plan.** The security rules of this site only allow its own scripts, so the badge's inline part is refused and the browser console shows one message about it. The game itself does not cause any console errors.

## The second big round

The first version was finished but too easy: holding W for 1.3 km won the game, everybody had the same job, nothing chased the team, and nobody could lose. These changes answer that. Where they differ from the original request, the later wish of the owner counts.

- **Heave together.** Space while gripping. When everybody heaves on the beat, the cart surges and a combo builds up to five. Steep slopes are slow without it. It turns pushing from holding a key into doing something together.
- **A storm follows the team, and the mountain can win.** Inside the storm the bell cracks and lightning strikes. The bell can only be reforged a limited number of times. Camp fires keep the storm out, so a rest stays a rest.
- **Trouble on the road.** Gales, a loose wheel, rolling boulders, a thieving bird and a loose clapper come at random, never the same twice in a row, never on bridges, lifts or in camps. Each needs another reaction, so jobs split up by themselves.
- **One porter can ride on the cart.** The bell takes less damage and makes less noise, but the others lose a pair of hands.
- **Three levels, chosen in the lobby.** Stroll has no storm and cannot be lost. Climb is the normal game. Legend is for teams who know it.
- **Difficulty is measured, not guessed.** The test players have a skill setting, so the chance of winning can be compared for good and careless teams.
- **Two reviewers looked at two thirds of the game and only reported.** All changes were made by one hand.
- **The standard level was tightened again at the end.** After the world got denser, careless teams of three won too often. The storm is now faster, trouble comes more often and the bell can be reforged once instead of twice. Test teams at half skill still win, with a third to half of the bell left.
- **The porters are sculpted by code.** The first ones were built from tubes and looked it. `scripts/sculpt.ts` now describes each porter as smooth solid shapes that melt into each other: jaw, cheeks, ears, single clumps of hair, fingers, folded cloth. It turns them into one mesh each, removes everything hidden inside, and stores soft contact shadows. The result is one file, so the game does not have to compute it. No outside models are used.
- **Backs come first.** Players look at each other from behind nearly all the time, so every porter got a different back: cape and crossed straps, long plait, hood with a map tube, bedroll and hat.
- **Coats have bones of their own.** A front and a back flap follow the thighs. Without them the trousers came through the cloth at every step.
- **More than forty new kinds of things along the road.** They have their own random numbers, so nothing older moved. Large things are solid, plants are not, and nothing stands on the path. The nearest grass was thinned by a quarter to pay for them.
- **The storm is also felt at the edge of the screen.** Colours drain and frost creeps in, so nobody has to look back to know it is close.
- **Four silent gestures.** Wave, dance, sit and point make no noise, so they are safe in the snowfield, where shouting is not.
- **A skill called zerg was written and handed over as a file.** It is not part of this repository.
