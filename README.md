# ARENA — Multiplayer Game Ecosystem

A browser-based multiplayer game ecosystem with three 3D experiences: Tank Arena, Asteroid Run, and UFO Cow Abduction. The laptop runs the host screen and game simulation; every player joins from a phone browser and uses game-specific touch controls. No app install is required.

## Features

- Host a private room from the laptop; a four-character room code and QR join code are generated.
- Up to 12 phone players can join Tank Arena or Asteroid Run; UFO Cow Abduction supports 2–8 players. Rooms work over the same Wi-Fi locally or over the internet when the server is publicly deployed.
- Four selectable tank classes: Assault, Scout, Heavy, and Artillery.
- Every player receives a distinct tank colour, which is repeated on their phone controller.
- Random spawn pads, 3D tanks, tank-to-tank and tank-to-obstacle collisions, gravity, projectiles, damage, and respawning.
- A varied arena with roads, buildings, water, a bridge, rocky areas, hills, trees, and an industrial yard.
- Asteroid Run: cinematic 3D spaceships, a compact moving starfield, procedural asteroids, and last-pilot-standing survival rounds.
- UFO Cow Abduction: a 75-second pasture contest with steerable colour-coded saucers, charged tractor beams, battery drain/recharge, contested cows, timing bonuses, and high-score winners.
- A career-wins leaderboard saved by callsign across all three games, rounds, and rooms on the same persistent server filesystem.
- The laptop uses a cinematic, slightly angled top-down 3D camera with dynamic group framing, atmospheric fog, warm directional lighting, detailed terrain, and shadowing. Scroll to zoom.

## Requirements

- Windows, macOS, or Linux laptop/desktop.
- Node.js 20 or newer.
- Laptop and phones connected to the same Wi-Fi network.
- Internet access for the first dependency installation (`npm install`). After that, the game runs locally on the Wi-Fi network.

## Start on Windows (Command Prompt)

1. Install Node.js from <https://nodejs.org/> if it is not already installed. During setup, keep the option to add Node to PATH enabled.
2. Extract the ZIP folder.
3. Open the extracted `tank-arena` folder in File Explorer.
4. Click the folder address bar, type `cmd`, and press Enter. This opens Command Prompt in the correct folder.
5. Run these commands:

```bat
npm install
npm start
```

You can also double-click `START_GAME.bat`; it installs the dependencies the first time and starts the server.

Keep the Command Prompt window open while playing.

## How to play

1. On the laptop, open <http://localhost:3000> in Chrome or Edge.
2. Select **Create Game**. The laptop becomes the host screen.
3. On each phone, scan the QR code shown on the laptop. Alternatively, open the join URL shown below the QR code. For a local laptop-hosted session use the same Wi-Fi; for a public deployment, players can join over any internet connection.
4. Each player enters a callsign and joins. Tank class selection is used in Tank Arena; in Asteroid Run players spawn as colour-matched ships; in UFO Cow Abduction each player receives a colour-matched flying saucer.
5. Choose **Tank Arena**, **Asteroid Run**, or **UFO Cow Abduction** in the host Game Library.
6. Select the launch button on the laptop. Each phone switches to the matching colour controller.
7. In Tank Arena, use the left joystick to drive and the right joystick to aim/fire. In Asteroid Run, use the left joystick to steer and the right joystick for directional afterburner thrust. In UFO Cow Abduction, steer with the left joystick and hold the tractor-beam button with the right thumb; release during the lift timing window to capture cows.
8. After any game round, the host can rematch or return to the Game Library. The same crew can then choose a different game without scanning a new room code.

The laptop's home screen is the **Show Game / Host** mode. A phone can use the QR code, or open the same server address with `/controller` at the end to choose **Phone Controller** mode manually.

## Network / Windows firewall notes

- The host server listens on port `3000` on the laptop's network interfaces.
- If Windows asks whether Node.js can communicate on a network, allow it on **Private networks**.
- If phones cannot open the join link, make sure the phone and laptop are on the same Wi-Fi (not mobile data or a guest Wi-Fi that isolates devices).
- The QR code uses the laptop's detected local IPv4 address. If your laptop has several network adapters, check the printed phone URL in Command Prompt and use the address for the Wi-Fi adapter.
- If port 3000 is already in use, close the other program or start the server with a different port:

```bat
set PORT=3001
npm start
```

For a different port, use the corresponding `:3001` laptop URL. The generated phone URL uses the configured port.

## Project structure

```text
tank-arena/
  public/
    index.html       Host and phone-controller interface
    styles.css       Visual design and responsive layouts
    client.js        Three.js rendering, Cannon-es physics, and controls
  server.js          Express + Socket.IO room server
  package.json       Project dependencies and start command
  START_GAME.bat     Windows install-and-start helper
  README.md          Setup and play instructions
```

## Deploy publicly with Render (Node.js + Socket.IO)

This project must be deployed as a **Web Service**, not a Static Site, because the game uses an Express server and Socket.IO for live multiplayer controls.

### Deploy from GitHub

1. Push this updated project to your GitHub repository.
2. Open <https://render.com> and sign in with the GitHub account that owns the repository.
3. Choose **New → Blueprint** and select the `tank-arena` repository. Render reads the included `render.yaml` file and creates the web service.
   - Alternatively choose **New → Web Service**, select the repository, set **Runtime** to `Node`, **Build Command** to `npm install`, and **Start Command** to `npm start`.
4. Wait for the first deploy to finish. Open the `https://YOUR-SERVICE.onrender.com` URL shown by Render.
5. On that URL, choose **Show Game / Host** and create a room. The QR code now uses the deployed HTTPS domain, so phones can scan it from anywhere with internet access.

Render supports WebSocket connections for web services. Its Free web services can spin down after 15 minutes without inbound HTTP requests or WebSocket messages; the next visitor may need to wait for the service to wake up. See <https://render.com/docs/websocket> and <https://render.com/docs/free>.

### Important

- Use the Render **Web Service** URL, not a GitHub Pages URL.
- Keep the Render service running while the game is in use.
- All players must open the same deployed game URL and enter the room shown on the host laptop.
- This prototype keeps active rooms in server memory. A server restart or redeploy ends all active rooms; create a new room afterward.

## Notes

- The host laptop runs each game's simulation and rendering. Phone clients send control input through the Socket.IO server.
- The battlefield is designed for a landscape laptop display. Phones work in portrait or landscape; landscape gives a wider controller layout.


## Push the project to GitHub from Windows CMD

GitHub stores the project files, but GitHub Pages cannot run this game's Node.js + Socket.IO multiplayer server. These commands publish the source code to a GitHub repository; to play with phones, the Node server must still run on the laptop or on a Node.js hosting service.

1. Create an empty repository on GitHub (do not add a README or .gitignore there).
2. Open Command Prompt in the extracted `tank-arena` folder (File Explorer address bar → type `cmd` → Enter).
3. Replace `YOUR-USERNAME` in the repository URL below with your GitHub username, and run:

```bat
git init
git add .
git commit -m "Update Tank Arena multiplayer game"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/tank-arena.git
git push -u origin main
```

If CMD says that `origin` already exists, use this instead of `git remote add origin`:

```bat
git remote set-url origin https://github.com/YOUR-USERNAME/tank-arena.git
git push -u origin main
```

If Git is not recognised, install Git for Windows from <https://git-scm.com/download/win>, close CMD, open it again in the project folder, and repeat the commands. When GitHub asks you to sign in, complete the browser sign-in flow.

## Updated controls and camera

- Phone joysticks send input immediately as they move, plus a 25-times-per-second heartbeat.
- A dropped phone connection makes its tank stop instead of continuing to drive.
- Phone controllers now use two simultaneous 360-degree joysticks: left for movement, right for turret aim and automatic firing.
- Tank movement speeds are significantly higher, with smoother directional steering.
- Tank models include detailed running gear, individual tread shoes, road wheels, armour plates, lights, vents, turret hatches, gun mantlets, and antennae.
- The arena includes more cinematic lighting, a painted sky dome, procedural ground texture, richer fog, enhanced shadows, and extra world details.
- The camera follows the centre of the active player group and automatically zooms out to keep the outermost tanks visible. Use the mouse wheel to adjust zoom manually.


## Game library: Asteroid Run

The host room now includes a game library with three modes:

- **Tank Arena** — the original multiplayer tank battle with dual-stick phone controls.
- **Asteroid Run** — a 3D spaceship survival round. Players fly through an approaching asteroid field; collisions eliminate ships and the last remaining pilot wins.

### Asteroid Run controls

- Left phone joystick: 360-degree flight steering across the screen plane.
- Right phone joystick: directional afterburner thrust for quick evasive movement.
- Both sticks can be used at the same time.

The space scene uses one restrained point-cloud starfield (260 points), a small active asteroid pool (maximum 27), low-poly procedural rock geometry, and no real-time shadow maps or heavy post-processing. This is designed to keep rendering workload controlled on typical laptop GPUs.

### Wins and leaderboard

The Node server awards one win to the winning player (last surviving pilot or top-scoring abductor) and stores career totals in `data/leaderboard.json`. The same callsign is used as the player key (case-insensitive), so the record carries across rounds and new rooms on the same server data store. This is a callsign-based record, not a verified account identity; two people using the same callsign share that record. The Hall of Champions leaderboard is shown in the lobby and on the round result screen.

**Hosting note:** the JSON file is durable on a normal local server and across rounds while that file remains on disk. Standard ephemeral cloud instances can reset local files when redeployed or replaced. To guarantee long-term records on a cloud host, attach a persistent disk and set `LEADERBOARD_FILE` to a path on that disk (for example `/var/data/leaderboard.json`). The server supports this environment variable; without a persistent disk, a redeploy or instance replacement can reset the file.

### Ecosystem flow

1. Laptop host creates one room.
2. Host chooses Tank Arena, Asteroid Run, or UFO Cow Abduction from the Game Library.
3. Players scan the same QR code; their phone controller adapts to the selected game.
4. After an Asteroid Run or UFO Cow Abduction round finishes, the host can start a rematch or return to the lobby and select another game without making a new room.


### Asteroid Run visual and performance notes

- Ships are modelled in the same XY flight plane used by the joysticks. Their nose smoothly turns toward their velocity, with a small cinematic bank as they manoeuvre.
- Each pilot receives a distinct colour on the hull, wing lights, halo, and phone UI. Spawn positions are separated where possible.
- The space background uses a single 260-point star draw call, a small number of distant planets, and one low-poly asteroid pool capped at 27 active rocks. It avoids real-time shadow maps and costly post-processing to keep frame time manageable.
- Asteroids approach from depth, rotate in 3D, and eliminate a ship on impact. Spawn intervals tighten and asteroid speed rises as the round continues.


## Game library: UFO Cow Abduction

**UFO Cow Abduction** is a 2–8 player arcade high-score round. Each player pilots a coloured UFO over a stylised 3D pasture while cows run across the field at varied speeds and in different lanes. The round lasts 75 seconds; the highest score wins.

### Phone controls

- Left joystick: steer the UFO horizontally and across pasture lanes.
- Large tractor-beam button: press and hold to activate the beam. Charge widens the beam and increases its pulling strength, but drains battery.
- Release the button when a cow rises into the beam. A clean release captures the cow; a tighter timing window earns a perfect-abduction bonus.
- Battery slowly recharges while the beam is not active. Holding too long can overcharge the beam and lose the catch.

### Competition and scoring

- Several players can target the same cow. The strongest active beam controls its pull during that moment, so players can contest a cow before another saucer abducts it.
- Clean abductions award points; well-timed releases earn a bonus. The player with the most points when the 75-second timer ends wins the round.
- Cow rounds require at least 2 players and allow up to 8. The host start button remains disabled until at least two players have joined.
- The winner's career win is added to the same callsign-based leaderboard used by Tank Arena and Asteroid Run.

### Rendering and performance

- The pasture uses a procedural grass texture, low-poly barn and silo, rolling hills, perimeter fences, trees, hay bales, and restrained sunset lighting.
- Cows and UFOs are built from reusable Three.js geometry and shared materials. No real-time shadow maps, particle storms, or heavy post-processing are used.
- The host laptop renders the simulation; phones send movement and tractor-beam hold/release state over Socket.IO.

### Updated ecosystem flow

1. Host creates one room and selects any of the three games.
2. Players scan the same room QR code; the phone interface adapts to the selected game.
3. The host can rematch or return to the game library after a round, keeping the same room and crew.
