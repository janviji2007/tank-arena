# TANK ARENA — Local Multiplayer 3D Game

A browser-based, cinematic top-down 3D tank arena. The laptop runs the host screen and simulation; every player joins from a phone browser and uses two virtual joysticks to drive and aim/fire. No app or account is required.

## Features

- Host a private room from the laptop; a four-character room code and QR join code are generated.
- Up to 12 phone players can join over the same Wi-Fi network.
- Four selectable tank classes: Assault, Scout, Heavy, and Artillery.
- Every player receives a distinct tank colour, which is repeated on their phone controller.
- Random spawn pads, 3D tanks, tank-to-tank and tank-to-obstacle collisions, gravity, projectiles, damage, and respawning.
- A varied arena with roads, buildings, water, a bridge, rocky areas, hills, trees, and an industrial yard.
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
3. On each phone, scan the QR code shown on the laptop. Alternatively, open the join URL shown below the QR code. The phone and laptop must be on the same Wi-Fi.
4. Each player enters a callsign, chooses a tank class, and joins. The host screen shows the roster and each player's colour.
5. Select **Start Game** on the laptop.
6. Keep the laptop browser on the game screen. Each phone changes to its matching colour controller.
7. Use the **left joystick** to drive freely in any direction. Use the **right joystick** to aim the turret and automatically fire while it is pushed. Both joysticks can be used at the same time.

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

- This is a local-network game prototype. It does not require a cloud account or an external game service.
- The host laptop runs the physics simulation and rendering. Phone clients send control input through the local Socket.IO server.
- The arena is designed for a landscape laptop display. Phones work in portrait or landscape; landscape gives a wider controller layout.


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
