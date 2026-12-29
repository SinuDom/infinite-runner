# Carry the Bell

A very heavy bell. A very large mountain.

Two to four friends push a bronze bell on a wooden cart up a mountain and hang it in the temple at the top. It is a third-person co-op physics comedy that runs in the browser. There is also a solo practice mode.

**Play:** https://rockgame-art.netlify.app

You need a computer with a keyboard and mouse, or a gamepad. One person clicks **Host** and shares the five-letter code or the link. The others click **Join**. No account and no microphone are needed.

## How it plays

Everybody grips a handle and pushes. Alone that is slow, so **heave together**: press Space on the beat and the cart surges. A **storm** follows you up the mountain. If it swallows the cart, the bell cracks, and a broken bell can only be reforged so often. On the way there is **trouble**: gales, rolling boulders, a loose wheel, a bird that steals tools. Somebody has to let go and deal with it. One porter may ride on the cart and steady the bell, but then a pair of hands is missing. Rest at the camp fires, buy upgrades with bronze scraps, stay quiet in the snow, and hang the bell in the temple.

**The mountain is a giant, and it is asleep.** The road rises and falls with its breath. A stone hand blocks the way until every finger is tickled up at the same time. The cave is its ear, where every sound counts more. Near the top its eyes open, and then nobody moves. Quiet teams pass a sleeping giant, loud ones a grumpy one.

**In three places the cart cannot pass.** Lift the bell off, take a corner each and carry it on poles across old boards. It swings: walk in step, steady it, stay on the boards and duck under the low trunks. If it swings too far it breaks loose. Mules take the corners nobody has a hand for, so it also works alone.

| Level | Storm | Reforging | The giant | Along the way |
|---|---|---|---|---|
| Stroll | None | Always | Sleeps deeply | Trouble is rare, the bell swings gently |
| Climb | Follows you | Once | Wakes from noise | Trouble can come in pairs, snow makes you cold, more wolves |
| Legend | Fast | Never | Wakes quickly | All of it, sooner and harder |

## Controls

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Move, look | W A S D, mouse | Sticks |
| Jump, climb up, heave while pushing | Space | A |
| Run | Shift | L3 |
| Grip or release a handle | E | X |
| Interact, take or place a tool | F | Y |
| Brace | Right mouse button | LT |
| Use or throw a tool | Left mouse button | RT |
| Shove | Q | B |
| Shouts and gestures | Hold C, or keys 1 to 0 | LB |
| Ping | G or middle mouse button | RB |
| Put the tool back | R | D-pad down |
| Return to the last waystone | Hold T | D-pad up |
| Pause | Escape | Menu |

Keys can be changed in the settings.

## Run it on your own computer

You need Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open the address that is printed. Rooms work locally too: open the page in two windows, host in one and join in the other.

To try the finished build with the same security headers as the real site:

```bash
npm run build
```

```bash
npm run preview
```

## Publish it

The repository works on Netlify as it is. `netlify.toml` holds the build command, the folder to publish, the function and the caching rules. Connect the repository to a Netlify project, or run `npx netlify deploy --build --prod`. There are no keys or environment variables to set.

The only thing on the server is one small function, `netlify/functions/room.mts`. It passes the connection offer and answer between players and keeps them in Netlify Blobs for ten minutes at most. After that the players' browsers talk to each other directly.

### Players behind strict networks

A direct connection is not possible between some networks, mostly in offices and schools. The game then says so after 15 seconds. The connection helper is a single setting, `stun` in `src/config.ts`. A relay (TURN) server can be added there, but free ones are rare, so none is included.

## Tests

| Command | What it checks |
|---|---|
| `npm run typecheck` | Types |
| `npm run test:sim -- 4` | Bots play the whole mountain with 1 to 4 players. Add `45 -loud` for a run where the mountain keeps answering, `skill=0.5` for a clumsy team, `level=2` for Legend |
| `npm run test:rules` | Push strength, zone reactions, upgrades, lost carts, every kind of trouble, losing, room function |
| `npm run test:returns` | Every waystone and camp gives the cart back safely |
| `npm run test:scraps` | All 20 scraps can be reached |
| `npm run test:online -- 4 150 2` | Real browsers play together with 150 ms delay and 2 percent loss. Needs Playwright and a running preview |
| `npm run test:menus` | Saving, starting again, wrong codes, old versions, remapped keys, gamepad. Needs the same |
| `npm run test:sound` | Plays and measures every sound. Needs Playwright and a running preview |

Add `?lag=150&loss=2` to the address to feel a bad connection yourself, and `?debug` to reach the game from the browser console.

## Where things are

| Folder | Content |
|---|---|
| `src/sim` | The rules and physics. No graphics, so it also runs in the tests |
| `src/world` | The route, the terrain and everything that stands on it |
| `src/render` | Models, materials, light and effects |
| `src/audio` | Synthesised sounds and music |
| `src/net` | WebRTC, packets and the room client |
| `src/game` | Camera, input, screens and the game loop |
| `scripts/bake.ts` | Computes the mountain once and writes `public/world.bin` |
| `scripts/sculpt.ts` | Shapes the four porters and writes `public/porters.bin` |

All models, textures, sounds and music are made by the code in this repository. The fonts are Cabin and Marcellus (SIL Open Font Licence, see `public/font-licences.txt`). The code uses three.js (MIT) and Rapier (Apache 2.0).

Smaller decisions are listed in [DECISIONS.md](DECISIONS.md).
