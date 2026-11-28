# Boundless Link

A solo and co-op browser platformer. Clear the opening climb, then keep walking past the summit beacon into an endless trail of floating gardens.

The first 30 trails use distinct layouts. Trails are shuffled in groups of nine, with a monster arena on every tenth trail. After trail 30, the trails reshuffle and continue. Gates need both their hidden key and their puzzle solved.

## Run locally

Use Node.js 20.19+ or 22.12+ and run:

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Choose **Solo Adventure** to explore as one climber, **Local co-op on this device** to share a keyboard, or **Host a room** to invite a friend online. No API key is needed.

- First climber or online player: **A / D** to move, **Space** to jump, **E** to brace.
- Second climber on a shared keyboard: **Left / Right** to move, **Up** to jump, **Down** to brace.
- In local play, press **Q** to swap climbers if you’re practicing alone. Touch controls appear on touch devices.

In co-op, stand on the plates together, line up the chain across the pylons, calm wisps, and jump beneath the bells together. In solo, trigger each plate, pylon, or bell in turn and hold **Brace** near wisps to calm them with your lantern. Jump into floating buds to solve a Bloom Gate. Spring flowers launch you toward optional drifting gems. Lanterns mark checkpoints, and the order of puzzles and island layouts varies from run to run.

At a math vault, stand on an answer and hold **Brace**. In an arena, dodge the monster's attack, then get close and hold **Brace** while it recovers to land a lantern strike.

Jump quickly across cracked road slabs before they fall. The swinging blade and fireball guard separate stretches. Walk off the bank to enter the water, then use **W/S** or **Up/Down** to move out of the sharks' marked lanes. Hold **Jump** for a swim boost. At trail 30, the Hollow Titan rotates through lightning, shockwaves, and sweeping fire. During recovery, both climbers need to hold **Brace** on separate runes to charge a lantern surge. In solo, activate both runes in turn.

On Android, turn your phone sideways for a wider view of the trail. The directional pad and shield are on the left, and Jump is on the right. Portrait also works. Laptop players can use the keyboard in the same room.

## Play on separate devices

On the same network, open the host computer’s LAN address on port 3000, host a room, and use **Chat** to type to your partner. Both players must select **Join voice** and allow microphone access before voice connects. **Mute mic** stops your microphone output, and **Leave voice** releases it. Browsers require HTTPS or localhost for microphone access, so a plain HTTP LAN address can use text chat.

## Prepare for Vercel

The included `vercel.json` builds the Vite site into `dist` using `npm run build:client`. Solo and shared-keyboard mode run entirely in the browser.

For online rooms, use a single persistent Node service for room state, gameplay, chat, and WebRTC signaling. Vercel supports WebSockets, but separate players can connect to different Function instances. One persistent room service keeps the authoritative simulation together. [Vercel WebSocket guide](https://vercel.com/kb/guide/real-time-chat-websockets)

The included `render.yaml` configures a single free Render web service for the room server. Import this repository as a Render Blueprint, then use the service's generated `onrender.com` hostname for the WebSocket URL below. The free instance may take about a minute to start after being idle.

1. On the Node host, build with `npm ci` and `npm run build`, and start with `npm start`. Set `CLIENT_ORIGINS` to the exact Vercel site origin, such as `https://your-project.vercel.app`. Add any other approved origins as a comma-separated list. The server listens on `PORT` and exposes `/api/health` and `/ws`.
2. In the Vercel project, set `VITE_GAME_WS_URL` to the public secure WebSocket URL of the Node service, such as `wss://your-game-server.example/ws`. Add it before building because Vite reads it at build time.
3. If voice has to work on networks that block peer-to-peer traffic, supply a TURN service using `VITE_VOICE_ICE_SERVERS`. This variable is public in the browser. Use browser-safe credentials and keep any administrative secrets off the client. Text chat works independently of voice.

Room progress and chat are session-only. Use the same backend URL for both players.
