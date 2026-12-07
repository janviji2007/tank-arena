import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const socket = window.io();
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const params = new URLSearchParams(location.search);
const isController = location.pathname.startsWith('/controller') || params.get('mode') === 'controller';

const TANKS = {
  assault: { title: 'ASSAULT TANK', short: 'ASSAULT', stats: 'BALANCED / ALL-ROUND', speed: 10, turn: 1.8, mass: 7, armor: 100, damage: 25, reload: 0.48, scale: 1 },
  scout: { title: 'SCOUT TANK', short: 'SCOUT', stats: 'FAST / LIGHT ARMOUR', speed: 14, turn: 2.45, mass: 4, armor: 75, damage: 18, reload: 0.34, scale: 0.82 },
  heavy: { title: 'HEAVY TANK', short: 'HEAVY', stats: 'SLOW / HIGH ARMOUR', speed: 7, turn: 1.25, mass: 12, armor: 150, damage: 35, reload: 0.72, scale: 1.16 },
  artillery: { title: 'ARTILLERY TANK', short: 'ARTILLERY', stats: 'RANGE / POWER', speed: 8.2, turn: 1.45, mass: 7, armor: 90, damage: 42, reload: 0.9, scale: 1.05 }
};

if (isController) initController();
else initHost();

function initHost() {
  $('#hostApp').classList.remove('hidden');
  let roomCode = '';
  let joinUrl = '';
  let engine = null;
  let latestPlayers = [];

  socket.on('connect', () => { $('#serverStatus').textContent = 'SERVER READY'; });
  socket.on('disconnect', () => { $('#serverStatus').textContent = 'SERVER OFFLINE'; });

  $('#createRoomBtn').addEventListener('click', () => {
    $('#createRoomBtn').disabled = true;
    socket.emit('create-room', {}, result => {
      $('#createRoomBtn').disabled = false;
      if (!result?.ok) return;
      roomCode = result.roomCode;
      joinUrl = result.joinUrl;
      $('#roomCode').textContent = roomCode;
      $('#joinUrl').textContent = joinUrl;
      $('#qrImage').src = result.qrUrl;
      $('#hostLanding').classList.add('hidden');
      $('#lobbyScreen').classList.remove('hidden');
    });
  });

  $('#copyJoinUrl').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      $('#copyJoinUrl').textContent = 'COPIED';
      setTimeout(() => { $('#copyJoinUrl').textContent = 'COPY'; }, 1300);
    } catch {
      $('#copyJoinUrl').textContent = 'COPY LINK ABOVE';
    }
  });

  $('#backToLanding').addEventListener('click', () => location.reload());

  socket.on('lobby-update', data => {
    if (data.roomCode !== roomCode) return;
    latestPlayers = data.players || [];
    renderPlayerList(latestPlayers);
    if (engine && data.status === 'playing') {
      engine.syncPlayers(latestPlayers);
      $('#gamePlayerCount').textContent = String(latestPlayers.length).padStart(2, '0');
    }
  });

  $('#startGameBtn').addEventListener('click', () => {
    const button = $('#startGameBtn');
    button.disabled = true;
    socket.emit('start-game', { roomCode }, result => {
      if (!result?.ok) {
        button.disabled = false;
        showLobbyMessage(result?.error || 'Could not start the game.');
        return;
      }
      latestPlayers = result.players || latestPlayers;
      $('#lobbyScreen').classList.add('hidden');
      $('#gameScreen').classList.remove('hidden');
      $('#gameRoomCode').textContent = roomCode;
      $('#gamePlayerCount').textContent = String(latestPlayers.length).padStart(2, '0');
      engine = new TankArena($('#gameViewport'), latestPlayers, showGameToast, (playerId, health, alive = true) => {
        socket.emit('tank-health', { roomCode, playerId, health, alive });
      });
      engine.start();
    });
  });

  socket.on('player-input', data => {
    if (engine) engine.setInput(data.playerId, data.input);
  });
  socket.on('player-left', data => {
    if (engine) engine.removePlayer(data.playerId);
    if (engine) $('#gamePlayerCount').textContent = String(engine.playerCount).padStart(2, '0');
  });
  $('#endGameBtn').addEventListener('click', () => location.reload());

  function showLobbyMessage(message) {
    const tag = $('.waiting-tag');
    tag.textContent = message.toUpperCase();
    setTimeout(() => { tag.innerHTML = '<i></i> WAITING FOR PLAYERS'; }, 2200);
  }
  function showGameToast(message) {
    const toast = $('#gameToast');
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(showGameToast.timer);
    showGameToast.timer = setTimeout(() => toast.classList.add('hidden'), 1700);
  }
}

function renderPlayerList(players) {
  $('#playerCount').textContent = String(players.length).padStart(2, '0');
  $('#startGameBtn').disabled = players.length === 0;
  const list = $('#playerList');
  list.innerHTML = '';
  if (!players.length) {
    list.innerHTML = '<div class="empty-players"><div class="empty-radar">⌖</div><strong>NO TANKS DETECTED</strong><span>Players will appear here when they join.</span></div>';
    return;
  }
  players.forEach((player, index) => {
    const card = document.createElement('div');
    card.className = 'player-card';
    const color = document.createElement('div');
    color.className = 'player-color';
    color.style.setProperty('--player-color', player.color);
    const info = document.createElement('div');
    info.className = 'player-info';
    const name = document.createElement('strong');
    name.textContent = player.name;
    const tank = document.createElement('span');
    tank.textContent = (TANKS[player.tankType]?.short || 'ASSAULT') + ' CLASS';
    const number = document.createElement('div');
    number.className = 'player-index';
    number.textContent = String(index + 1).padStart(2, '0');
    info.append(name, tank);
    card.append(color, info, number);
    list.append(card);
  });
}

function initController() {
  $('#controllerApp').classList.remove('hidden');
  const roomInput = $('#roomInput');
  roomInput.value = (params.get('room') || '').toUpperCase();
  let selectedTank = 'assault';
  let assignedPlayer = null;
  let input = { forward: 0, turn: 0, fire: false };
  let sendLoop = null;

  $$('.tank-choice').forEach(button => {
    button.addEventListener('click', () => {
      selectedTank = button.dataset.tank;
      $$('.tank-choice').forEach(item => item.classList.toggle('selected', item === button));
    });
  });
  roomInput.addEventListener('input', () => { roomInput.value = roomInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });

  $('#joinGameBtn').addEventListener('click', () => {
    const roomCode = roomInput.value.trim().toUpperCase();
    const name = $('#playerName').value.trim() || 'Tank';
    $('#joinError').textContent = '';
    if (roomCode.length !== 4) {
      $('#joinError').textContent = 'ENTER THE 4-LETTER ROOM CODE.';
      return;
    }
    $('#joinGameBtn').disabled = true;
    socket.emit('join-room', { roomCode, name, tankType: selectedTank }, result => {
      $('#joinGameBtn').disabled = false;
      if (!result?.ok) {
        $('#joinError').textContent = result?.error || 'COULD NOT JOIN THIS ROOM.';
        return;
      }
      assignedPlayer = result.player;
      showJoinedPlayer(assignedPlayer, roomCode);
      if (result.status === 'playing') showControllerControls();
    });
  });

  socket.on('game-start', () => { if (assignedPlayer) showControllerControls(); });
  socket.on('host-disconnected', () => {
    stopSending();
    $('#controllerJoin').classList.add('hidden');
    $('#controllerWaiting').classList.add('hidden');
    $('#controllerControls').classList.add('hidden');
    $('#hostLost').classList.remove('hidden');
  });
  socket.on('controller-status', data => {
    if (typeof data.health === 'number') {
      $('#healthValue').textContent = `${Math.round(data.health)}%`;
      $('#healthFill').style.width = `${data.health}%`;
    }
  });
  $('#leaveRoomBtn').addEventListener('click', () => location.href = '/controller');

  function showJoinedPlayer(player, roomCode) {
    const tank = TANKS[player.tankType] || TANKS.assault;
    document.documentElement.style.setProperty('--player-color', player.color);
    $('#controllerJoin').classList.add('hidden');
    $('#controllerWaiting').classList.remove('hidden');
    $('#playerColorBadge').style.background = player.color;
    $('#controllerRoomLabel').textContent = roomCode;
    $('#controllerCallsign').textContent = player.name.toUpperCase();
    $('#assignedTankName').textContent = tank.title;
    $('#assignedTankStats').textContent = tank.stats;
    $('#assignedTankVisual').style.background = player.color;
    $('#assignedTankVisual').style.borderColor = shadeColor(player.color, -48);
  }

  function showControllerControls() {
    if (!assignedPlayer || !$('#controllerControls').classList.contains('hidden')) return;
    $('#controllerWaiting').classList.add('hidden');
    $('#controllerControls').classList.remove('hidden');
    $('#controlRoomLabel').textContent = roomInput.value;
    $('#controlCallsign').textContent = assignedPlayer.name.toUpperCase();
    $('#controllerColorLine').style.background = assignedPlayer.color;
    $('#healthValue').textContent = '100%';
    document.documentElement.style.setProperty('--player-color', assignedPlayer.color);
    wireControls();
    // Send immediately, then keep a heartbeat so the host never relies on a single touch event.
    const sendInput = () => {
      if (socket.connected && assignedPlayer) {
        socket.emit('player-input', { playerId: assignedPlayer.id, input: { ...input } });
      }
    };
    sendInput();
    sendLoop = setInterval(sendInput, 50);
  }

  function wireControls() {
    const held = { forward: false, reverse: false, left: false, right: false };
    const update = () => {
      input.forward = Number(held.forward) - Number(held.reverse);
      input.turn = Number(held.right) - Number(held.left);
      // Send on every press/release as well as the heartbeat below.
      if (socket.connected && assignedPlayer) {
        socket.emit('player-input', { playerId: assignedPlayer.id, input: { ...input } });
      }
    };

    $$('[data-control]').forEach(button => {
      const key = button.dataset.control;
      const down = event => {
        event.preventDefault();
        held[key] = true;
        button.classList.add('pressed');
        if (event.pointerId !== undefined) {
          try { button.setPointerCapture(event.pointerId); } catch {}
        }
        update();
      };
      const up = event => {
        if (event) event.preventDefault();
        if (!held[key]) return;
        held[key] = false;
        button.classList.remove('pressed');
        update();
      };
      button.addEventListener('pointerdown', down, { passive: false });
      button.addEventListener('pointerup', up, { passive: false });
      button.addEventListener('pointercancel', up, { passive: false });
      button.addEventListener('lostpointercapture', up);
      button.addEventListener('contextmenu', event => event.preventDefault());
      window.addEventListener('blur', up);
    });

    const fire = $('#fireButton');
    const fireDown = event => {
      event.preventDefault();
      input.fire = true;
      fire.classList.add('pressed');
      if (event.pointerId !== undefined) {
        try { fire.setPointerCapture(event.pointerId); } catch {}
      }
      if (socket.connected && assignedPlayer) socket.emit('player-input', { playerId: assignedPlayer.id, input: { ...input } });
    };
    const fireUp = event => {
      if (event) event.preventDefault();
      if (!input.fire) return;
      input.fire = false;
      fire.classList.remove('pressed');
      if (socket.connected && assignedPlayer) socket.emit('player-input', { playerId: assignedPlayer.id, input: { ...input } });
    };
    fire.addEventListener('pointerdown', fireDown, { passive: false });
    fire.addEventListener('pointerup', fireUp, { passive: false });
    fire.addEventListener('pointercancel', fireUp, { passive: false });
    fire.addEventListener('lostpointercapture', fireUp);
    fire.addEventListener('contextmenu', event => event.preventDefault());
    window.addEventListener('blur', fireUp);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        Object.keys(held).forEach(key => { held[key] = false; });
        input = { forward: 0, turn: 0, fire: false };
        $$('[data-control]').forEach(button => button.classList.remove('pressed'));
        fire.classList.remove('pressed');
        if (socket.connected && assignedPlayer) socket.emit('player-input', { playerId: assignedPlayer.id, input: { ...input } });
      }
    });
  }

  function stopSending() {
    if (socket.connected && assignedPlayer) {
      socket.emit('player-input', { playerId: assignedPlayer.id, input: { forward: 0, turn: 0, fire: false } });
    }
    if (sendLoop) clearInterval(sendLoop);
    sendLoop = null;
  }
  window.addEventListener('pagehide', stopSending);
}

function shadeColor(color, amount) {
  if (!color.startsWith('#')) return '#344337';
  const num = parseInt(color.slice(1), 16);
  const r = Math.max(0, Math.min(255, (num >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00ff) + amount));
  const b = Math.max(0, Math.min(255, (num & 0x0000ff) + amount));
  return `#${(r << 16 | g << 8 | b).toString(16).padStart(6, '0')}`;
}

class TankArena {
  constructor(container, players, toast, healthUpdate = () => {}) {
    this.container = container;
    this.toast = toast;
    this.healthUpdate = healthUpdate;
    this.playerCount = 0;
    this.tanks = new Map();
    this.bullets = [];
    this.clock = new THREE.Clock();
    this.running = false;
    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    this.world.broadphase = new CANNON.NaiveBroadphase();
    this.world.solver.iterations = 10;
    this.world.defaultContactMaterial.friction = 0.45;
    this.world.defaultContactMaterial.restitution = 0.08;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#8eaa8a');
    this.scene.fog = new THREE.Fog('#8eaa8a', 235, 430);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 420);
    this.camera.up.set(0, 0, -1);
    this.camera.position.set(0, 150, 0.01);
    this.camera.lookAt(0, 0, 0);
    this.cameraTarget = new THREE.Vector3(0, 0, 0);
    this.cameraZoom = 1;
    this.cameraFitHeight = 150;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.append(this.renderer.domElement);
    this.buildLighting();
    this.buildWorld();
    this.syncPlayers(players);
    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    this.renderer.domElement.addEventListener('wheel', event => {
      event.preventDefault();
      this.cameraZoom = THREE.MathUtils.clamp(this.cameraZoom + Math.sign(event.deltaY) * 0.08, 0.72, 1.9);
    }, { passive: false });
    this.resize();
  }

  buildLighting() {
    this.scene.add(new THREE.HemisphereLight('#eff7e6', '#354239', 2.05));
    const sun = new THREE.DirectionalLight('#fff0cd', 2.5);
    sun.position.set(-35, 65, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -75; sun.shadow.camera.right = 75;
    sun.shadow.camera.top = 75; sun.shadow.camera.bottom = -75;
    sun.shadow.bias = -0.00025;
    this.scene.add(sun);
  }

  buildWorld() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: '#829b70', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    const groundBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(groundBody);

    // A subtle tactical grid and broken road network.
    const grid = new THREE.GridHelper(120, 60, '#c1d1a4', '#9fb48b');
    grid.position.y = 0.025;
    grid.material.transparent = true;
    grid.material.opacity = 0.15;
    this.scene.add(grid);
    this.addTerrainPatch(-27, -22, 17, 13, '#c0ae72', 0.035);
    this.addTerrainPatch(27, 23, 19, 14, '#c3b57e', 0.036);
    this.addTerrainPatch(-29, 26, 15, 11, '#658c75', 0.038);
    this.addTerrainPatch(29, -25, 17, 12, '#6a9179', 0.039);
    this.addWater(-25, 3, 10, 7, true);
    this.addWater(25, -4, 8, 11);
    this.addRoad(0, 0, 9, 120, '#68736b');
    this.addRoad(0, 0, 120, 8, '#68736b');
    this.addRoadMarkings();

    // Rocky ridges, buildings, a bridge, and a small industrial yard.
    this.addBuilding(-40, -37, 12, 8, 5.5, '#9b8d74', '#5c6257');
    this.addBuilding(-35, -25, 8, 7, 4, '#a98f6a', '#6c5d4d');
    this.addBuilding(39, 35, 12, 9, 5, '#918d7d', '#555c5d');
    this.addBuilding(29, 40, 7, 7, 3.8, '#b09b77', '#6e6252');
    this.addBuilding(42, -37, 10, 7, 4.7, '#8d9a8a', '#525e57');
    this.addBridge(-25, 3, 3.8, 18);
    this.addRockCluster(-10, -30, 7);
    this.addRockCluster(12, 30, 8);
    this.addRockCluster(39, 4, 6);
    this.addHill(-44, 12, 9, 4.5);
    this.addHill(45, -9, 8, 4);
    this.addIndustrialYard(-4, 39);
    this.addTreeCluster(-15, 18, 9);
    this.addTreeCluster(15, -18, 10);
    this.addTreeCluster(34, 15, 7);
    this.addTreeCluster(-36, -8, 7);
    this.addBoundary();
    this.addSpawnPads();
  }

  addTerrainPatch(x, z, width, depth, color, y) {
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color, roughness: 1 }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.set(width, depth, 1);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    for (let i = 0; i < 12; i++) {
      const pebble = new THREE.Mesh(new THREE.SphereGeometry(0.16 + Math.random() * 0.18, 7, 5), new THREE.MeshStandardMaterial({ color: '#80775c', roughness: 1 }));
      pebble.position.set(x + (Math.random() - .5) * width * 1.6, y + .12, z + (Math.random() - .5) * depth * 1.6);
      pebble.scale.y = .35;
      pebble.castShadow = true;
      this.scene.add(pebble);
    }
  }

  addWater(x, z, rx, rz, bridgeGap = false) {
    const bank = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: '#9b9b76', roughness: 1 }));
    bank.rotation.x = -Math.PI / 2; bank.scale.set(rx + 1.3, rz + 1.3, 1); bank.position.set(x, .05, z); this.scene.add(bank);
    const water = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: '#4b8790', roughness: .22, metalness: .2, transparent: true, opacity: .94 }));
    water.rotation.x = -Math.PI / 2; water.scale.set(rx, rz, 1); water.position.set(x, .09, z); this.scene.add(water);
    const rippleMat = new THREE.MeshBasicMaterial({ color: '#b2d2c1', transparent: true, opacity: .25, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) {
      const ripple = new THREE.Mesh(new THREE.RingGeometry(.5 + i * .55, .56 + i * .55, 48), rippleMat);
      ripple.rotation.x = -Math.PI / 2; ripple.position.set(x + (i - 1) * 1.7, .115, z + (i % 2 ? 1 : -1)); this.scene.add(ripple);
    }
    // Low collidable shoreline berms keep tanks out of the ponds.
    this.addBoxObstacle(x - rx, z, .8, 1.15, rz * 2, '#8e9471');
    this.addBoxObstacle(x + rx, z, .8, 1.15, rz * 2, '#8e9471');
    for (const side of [-1, 1]) {
      const edgeZ = z + side * rz;
      if (bridgeGap) {
        const segment = (rx * 2 - 4.6) / 2;
        this.addBoxObstacle(x - (4.6 / 2 + segment / 2), edgeZ, segment, 1.15, .8, '#8e9471');
        this.addBoxObstacle(x + (4.6 / 2 + segment / 2), edgeZ, segment, 1.15, .8, '#8e9471');
      } else {
        this.addBoxObstacle(x, edgeZ, rx * 2, 1.15, .8, '#8e9471');
      }
    }
  }

  addRoad(x, z, width, length, color) {
    const road = new THREE.Mesh(new THREE.BoxGeometry(width, .08, length), new THREE.MeshStandardMaterial({ color, roughness: .92 }));
    road.position.set(x, .055, z); road.receiveShadow = true; this.scene.add(road);
  }

  addRoadMarkings() {
    const paint = new THREE.MeshStandardMaterial({ color: '#d7cda4', roughness: 1 });
    for (let z = -54; z <= 54; z += 6) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(.17, .025, 2.3), paint);
      dash.position.set(0, .11, z); this.scene.add(dash);
    }
    for (let x = -54; x <= 54; x += 6) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(2.3, .025, .17), paint);
      dash.position.set(x, .11, 0); this.scene.add(dash);
    }
  }

  addBoxObstacle(x, z, width, height, depth, color, options = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshStandardMaterial({ color, roughness: .88 }));
    mesh.position.set(x, height / 2 + (options.yOffset || 0), z);
    mesh.castShadow = true; mesh.receiveShadow = true; this.scene.add(mesh);
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(width / 2, height / 2, depth / 2)) });
    body.position.set(x, height / 2 + (options.yOffset || 0), z);
    this.world.addBody(body);
    return { mesh, body };
  }

  addBuilding(x, z, width, depth, height, wallColor, roofColor) {
    this.addBoxObstacle(x, z, width, height, depth, wallColor);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width + .5, .65, depth + .5), new THREE.MeshStandardMaterial({ color: roofColor, roughness: .9 }));
    roof.position.set(x, height + .25, z); roof.castShadow = true; this.scene.add(roof);
    const rooftop = new THREE.Mesh(new THREE.BoxGeometry(width * .35, .9, depth * .3), new THREE.MeshStandardMaterial({ color: '#59655d' }));
    rooftop.position.set(x + width * .12, height + .9, z - depth * .1); rooftop.castShadow = true; this.scene.add(rooftop);
    // A low access wall makes the building footprint readable from above.
    for (let i = -1; i <= 1; i += 2) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(1.2, .2, .35), new THREE.MeshStandardMaterial({ color: '#3d4b48', metalness: .3 }));
      vent.position.set(x + i * width * .27, height + .62, z + depth * .24); this.scene.add(vent);
    }
  }

  addCylinderObstacle(x, z, radiusX, radiusZ, color) {
    const radius = Math.max(.4, Math.min(radiusX, radiusZ));
    const height = 1.2;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.08, height, 10), new THREE.MeshStandardMaterial({ color, roughness: 1 }));
    mesh.position.set(x, height / 2, z); mesh.castShadow = true; this.scene.add(mesh);
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(radius, radius, height, 10) });
    body.position.set(x, height / 2, z); this.world.addBody(body);
  }

  addBridge(x, z, width, length) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width, .14, length), new THREE.MeshStandardMaterial({ color: '#7c6044', roughness: .95 }));
    deck.position.set(x, .07, z); deck.castShadow = true; deck.receiveShadow = true; this.scene.add(deck);
    // The arena ground remains continuous beneath this low visual bridge deck,
    // so tanks can cross it without a vertical collision step.
    for (let side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(.25, .8, length), new THREE.MeshStandardMaterial({ color: '#4f493d' }));
      rail.position.set(x + side * (width / 2 - .15), .43, z); rail.castShadow = true; this.scene.add(rail);
    }
    for (let i = -length / 2 + 1; i < length / 2; i += 1.2) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(width - .5, .035, .09), new THREE.MeshStandardMaterial({ color: '#4b463b' }));
      seam.position.set(x, .15, z + i); this.scene.add(seam);
    }
  }

  addRockCluster(x, z, count) {
    for (let i = 0; i < count; i++) {
      const radius = .7 + Math.random() * 1.1;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(radius, 0), new THREE.MeshStandardMaterial({ color: ['#777d72', '#8b8d7c', '#686f69'][i % 3], roughness: 1 }));
      rock.position.set(x + (Math.random() - .5) * 9, radius * .52, z + (Math.random() - .5) * 8);
      rock.scale.y = .55 + Math.random() * .45;
      rock.rotation.set(Math.random(), Math.random() * 3, Math.random());
      rock.castShadow = true; rock.receiveShadow = true; this.scene.add(rock);
      const body = new CANNON.Body({ mass: 0, shape: new CANNON.Sphere(radius * .83) });
      body.position.set(rock.position.x, radius * .55, rock.position.z); this.world.addBody(body);
    }
  }

  addHill(x, z, radius, height) {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 7, 2), new THREE.MeshStandardMaterial({ color: '#768b69', roughness: 1 }));
    hill.position.set(x, height / 2 - .05, z); hill.rotation.y = .35; hill.castShadow = true; this.scene.add(hill);
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Sphere(radius * .68) });
    body.position.set(x, height * .42, z); this.world.addBody(body);
  }

  addTreeCluster(x, z, count) {
    for (let i = 0; i < count; i++) {
      const px = x + (Math.random() - .5) * 13;
      const pz = z + (Math.random() - .5) * 13;
      if (Math.abs(px) < 8 || Math.abs(pz) < 8) continue;
      const height = 2.1 + Math.random() * 1.3;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.24, .38, height, 7), new THREE.MeshStandardMaterial({ color: '#6e5941', roughness: 1 }));
      trunk.position.set(px, height / 2, pz); trunk.castShadow = true; this.scene.add(trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25 + Math.random() * .45, 1), new THREE.MeshStandardMaterial({ color: ['#4f7555', '#62835d', '#557a62'][i % 3], roughness: 1 }));
      crown.position.set(px, height + .6, pz); crown.scale.y = .8; crown.castShadow = true; this.scene.add(crown);
      const body = new CANNON.Body({ mass: 0, shape: new CANNON.Cylinder(.48, .48, height + 1.3, 7) });
      body.position.set(px, (height + 1.3) / 2, pz); this.world.addBody(body);
    }
  }

  addIndustrialYard(x, z) {
    const containers = [
      [x - 7, z - 3, 8, 2.7, 3.3, '#a45d4b'],
      [x + 5, z - 3, 7, 2.7, 3.3, '#557a82'],
      [x - 2, z + 6, 6, 2.7, 3.2, '#b18d52']
    ];
    for (const [cx, cz, w, h, d, color] of containers) {
      this.addBoxObstacle(cx, cz, w, h, d, color);
      for (let i = -2; i <= 2; i++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(.09, h - .3, d + .03), new THREE.MeshStandardMaterial({ color: '#34494a', metalness: .35, roughness: .65 }));
        rib.position.set(cx + i * (w / 5), h / 2, cz); this.scene.add(rib);
      }
    }
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.55, .55, 1.5, 10), new THREE.MeshStandardMaterial({ color: '#aa9d71', roughness: .9 }));
    barrel.rotation.z = Math.PI / 2; barrel.position.set(x + 12, .65, z + 7); this.scene.add(barrel);
    this.addCylinderObstacle(x + 12, z + 7, .75, .75, '#817b5c');
  }

  addBoundary() {
    const wallMat = new THREE.MeshStandardMaterial({ color: '#566b57', roughness: 1 });
    const positions = [[0, -60, 120, 2], [0, 60, 120, 2], [-60, 0, 2, 120], [60, 0, 2, 120]];
    for (const [x, z, w, d] of positions) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 2.3, d), wallMat);
      mesh.position.set(x, 1.1, z); mesh.castShadow = true; this.scene.add(mesh);
      const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(w / 2, 1.15, d / 2)) });
      body.position.set(x, 1.1, z); this.world.addBody(body);
    }
    for (let i = -5; i <= 5; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(.25, 2.8, .25), new THREE.MeshStandardMaterial({ color: '#c0c69a' }));
      post.position.set(i * 10, 1.4, -59); this.scene.add(post);
    }
  }

  addSpawnPads() {
    this.spawnPoints = [];
    const coords = [[-46,-46],[-23,-48],[0,-47],[23,-48],[46,-46],[48,-20],[47,20],[46,46],[22,48],[0,47],[-23,48],[-47,43],[-48,18],[-47,-18]];
    coords.forEach(([x,z], i) => {
      this.spawnPoints.push({ x, z });
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, .08, 24), new THREE.MeshStandardMaterial({ color: '#bac28b', roughness: 1, transparent: true, opacity: .42 }));
      pad.position.set(x, .07, z); pad.receiveShadow = true; this.scene.add(pad);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.85, .07, 5, 24), new THREE.MeshBasicMaterial({ color: '#e0e6ac', transparent: true, opacity: .62 }));
      ring.rotation.x = Math.PI / 2; ring.position.set(x, .14, z); this.scene.add(ring);
      const marker = new THREE.Mesh(new THREE.BoxGeometry(.28, .04, 1.15), new THREE.MeshBasicMaterial({ color: '#e0e6ac', transparent: true, opacity: .5 }));
      marker.position.set(x, .13, z); marker.rotation.y = i * .7; this.scene.add(marker);
    });
  }

  randomSpawn() {
    const choices = [...this.spawnPoints].sort(() => Math.random() - .5);
    for (const point of choices) {
      const occupied = [...this.tanks.values()].some(tank => Math.hypot(tank.body.position.x - point.x, tank.body.position.z - point.z) < 6);
      if (!occupied) return { x: point.x + (Math.random() - .5) * 2.2, z: point.z + (Math.random() - .5) * 2.2 };
    }
    return { x: (Math.random() - .5) * 82, z: (Math.random() - .5) * 82 };
  }

  makeTankMesh(player) {
    const group = new THREE.Group();
    const color = new THREE.Color(player.color);
    const main = new THREE.MeshStandardMaterial({ color, roughness: .68, metalness: .16 });
    const dark = new THREE.MeshStandardMaterial({ color: '#26332c', roughness: .85, metalness: .12 });
    const edge = new THREE.MeshStandardMaterial({ color: '#aab59a', roughness: .55, metalness: .35 });
    const glass = new THREE.MeshStandardMaterial({ color: '#1f4447', roughness: .25, metalness: .45 });
    const scale = (TANKS[player.tankType] || TANKS.assault).scale;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.85, .72, 2.55), main);
    hull.position.y = .02; hull.castShadow = true; hull.receiveShadow = true; group.add(hull);
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(.48, .68, 2.82), dark);
      track.position.set(side * 1.05, -.04, 0); track.castShadow = true; group.add(track);
      for (let i = -1; i <= 1; i++) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.22, .22, .12, 12), edge);
        wheel.rotation.z = Math.PI / 2; wheel.position.set(side * 1.3, -.13, i * .72); group.add(wheel);
      }
    }
    const upper = new THREE.Mesh(new THREE.BoxGeometry(1.05, .28, 1.14), dark);
    upper.position.set(0, .46, -.05); group.add(upper);
    const turret = new THREE.Group();
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(.72, .82, .48, 10), main);
    turretBase.position.y = .61; turretBase.castShadow = true; turret.add(turretBase);
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(.24, .28, .12, 10), edge);
    hatch.position.set(-.18, .9, -.12); turret.add(hatch);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(.25, .23, player.tankType === 'artillery' ? 2.05 : 1.55), dark);
    barrel.position.set(0, .68, 1.03); barrel.castShadow = true; turret.add(barrel);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(.18, .2, .15, 10), edge);
    muzzle.rotation.x = Math.PI / 2; muzzle.position.set(0, .68, player.tankType === 'artillery' ? 2.08 : 1.83); turret.add(muzzle);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(.22, .17, .28), glass);
    sight.position.set(.31, .81, -.12); turret.add(sight);
    group.add(turret);
    const badge = this.makeNameSprite(player.name, player.color);
    badge.position.set(0, 2.15, 0); badge.scale.set(4.2, .75, 1); group.add(badge);
    group.scale.setScalar(scale);
    this.scene.add(group);
    return { group, mainMaterial: main, turret };
  }

  makeNameSprite(name, color) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 96;
    const context = canvas.getContext('2d');
    context.fillStyle = 'rgba(11,18,22,.78)';
    context.beginPath(); context.roundRect(8, 10, 496, 76, 12); context.fill();
    context.fillStyle = color; context.fillRect(20, 25, 7, 46);
    context.fillStyle = '#f3f2e9'; context.font = 'bold 35px Arial'; context.fillText(String(name).toUpperCase().slice(0, 16), 43, 60);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    return sprite;
  }

  addPlayer(player) {
    if (this.tanks.has(player.id)) return;
    const spec = TANKS[player.tankType] || TANKS.assault;
    const spawn = this.randomSpawn();
    const body = new CANNON.Body({ mass: spec.mass, shape: new CANNON.Box(new CANNON.Vec3(1.02 * spec.scale, .48 * spec.scale, 1.38 * spec.scale)), linearDamping: .18, angularDamping: 1 });
    body.position.set(spawn.x, .52 * spec.scale, spawn.z);
    body.fixedRotation = true;
    body.updateMassProperties();
    body.allowSleep = false;
    body.userData = { tankId: player.id };
    this.world.addBody(body);
    const visual = this.makeTankMesh(player);
    const tank = {
      id: player.id, name: player.name, color: player.color, tankType: player.tankType,
      spec, body, group: visual.group, mainMaterial: visual.mainMaterial,
      input: { forward: 0, turn: 0, fire: false }, yaw: Math.random() * Math.PI * 2,
      cooldown: Math.random() * .3, health: spec.armor, maxHealth: spec.armor,
      alive: true, fireWasDown: false, hitFlash: 0
    };
    body.quaternion.setFromEuler(0, tank.yaw, 0);
    this.tanks.set(player.id, tank);
    this.playerCount = this.tanks.size;
    this.toast(`${player.name.toUpperCase()} ENTERED THE BATTLE`);
  }

  syncPlayers(players) {
    const ids = new Set(players.map(player => player.id));
    [...this.tanks.keys()].forEach(id => { if (!ids.has(id)) this.removePlayer(id); });
    players.forEach(player => this.addPlayer(player));
  }

  removePlayer(id) {
    const tank = this.tanks.get(id);
    if (!tank) return;
    this.world.removeBody(tank.body);
    this.scene.remove(tank.group);
    this.tanks.delete(id);
    this.playerCount = this.tanks.size;
  }

  setInput(id, input) {
    const tank = this.tanks.get(id);
    if (!tank) return;
    tank.input = {
      forward: THREE.MathUtils.clamp(Number(input?.forward) || 0, -1, 1),
      turn: THREE.MathUtils.clamp(Number(input?.turn) || 0, -1, 1),
      fire: Boolean(input?.fire)
    };
    tank.lastInputAt = performance.now();
  }

  fire(tank) {
    const direction = new CANNON.Vec3(Math.sin(tank.yaw), 0, Math.cos(tank.yaw));
    const scale = tank.spec.scale;
    const start = new CANNON.Vec3(
      tank.body.position.x + direction.x * (1.95 * scale),
      tank.body.position.y + .48,
      tank.body.position.z + direction.z * (1.95 * scale)
    );
    const body = new CANNON.Body({ mass: .45, shape: new CANNON.Sphere(.24), linearDamping: 0, material: new CANNON.Material({ friction: 0, restitution: .2 }) });
    body.position.copy(start);
    body.velocity.set(direction.x * 31 + tank.body.velocity.x, 1.4, direction.z * 31 + tank.body.velocity.z);
    body.userData = { bullet: true, ownerId: tank.id, damage: tank.spec.damage };
    body.allowSleep = false;
    this.world.addBody(body);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(.24, 10, 8), new THREE.MeshStandardMaterial({ color: '#ffeaa2', emissive: '#d9822b', emissiveIntensity: 1.5, roughness: .25 }));
    mesh.castShadow = true; this.scene.add(mesh);
    const light = new THREE.PointLight('#ffb65e', 2.2, 5); this.scene.add(light);
    const bullet = { body, mesh, light, age: 0, dead: false, ownerId: tank.id };
    body.addEventListener('collide', event => {
      const hit = event.body;
      if (hit.userData?.tankId && hit.userData.tankId !== tank.id) {
        const target = this.tanks.get(hit.userData.tankId);
        if (target && target.alive) this.damageTank(target, tank.spec.damage);
      }
      bullet.dead = true;
    });
    this.bullets.push(bullet);
  }

  damageTank(tank, damage) {
    tank.health -= damage;
    this.healthUpdate(tank.id, Math.max(0, (tank.health / tank.maxHealth) * 100), tank.health > 0);
    tank.hitFlash = .16;
    tank.mainMaterial.emissive = new THREE.Color('#ff4b37');
    tank.mainMaterial.emissiveIntensity = .85;
    if (tank.health <= 0) {
      tank.health = tank.maxHealth;
      this.healthUpdate(tank.id, 100, true);
      tank.body.velocity.set(0, 0, 0);
      tank.body.angularVelocity.set(0, 0, 0);
      const spawn = this.randomSpawn();
      tank.body.position.set(spawn.x, .52 * tank.spec.scale, spawn.z);
      tank.yaw = Math.random() * Math.PI * 2;
      tank.body.quaternion.setFromEuler(0, tank.yaw, 0);
      this.toast(`${tank.name.toUpperCase()} RESPAWNED`);
    }
  }

  update(delta) {
    const dt = Math.min(delta, .04);
    for (const tank of this.tanks.values()) {
      if (!tank.alive) continue;
      // If a phone loses its connection while a button is held, release the tank safely.
      if (tank.lastInputAt && performance.now() - tank.lastInputAt > 350) {
        tank.input = { forward: 0, turn: 0, fire: false };
      }
      tank.cooldown -= dt;
      tank.yaw += tank.input.turn * tank.spec.turn * dt;
      tank.body.quaternion.setFromEuler(0, tank.yaw, 0);
      tank.body.aabbNeedsUpdate = true;
      const forwardX = Math.sin(tank.yaw);
      const forwardZ = Math.cos(tank.yaw);
      const targetSpeed = tank.input.forward * tank.spec.speed;
      const targetX = forwardX * targetSpeed;
      const targetZ = forwardZ * targetSpeed;
      const response = Math.min(1, (tank.input.forward ? 18 : 14) * dt);
      tank.body.velocity.x += (targetX - tank.body.velocity.x) * response;
      tank.body.velocity.z += (targetZ - tank.body.velocity.z) * response;
      tank.body.velocity.y = Math.max(-8, tank.body.velocity.y);
      if (tank.input.fire && tank.cooldown <= 0) {
        this.fire(tank);
        tank.cooldown = tank.spec.reload;
      }
      tank.group.rotation.y = tank.yaw;
      if (tank.hitFlash > 0) {
        tank.hitFlash -= dt;
        if (tank.hitFlash <= 0) { tank.mainMaterial.emissive.set('#000000'); tank.mainMaterial.emissiveIntensity = 0; }
      }
    }
    this.world.step(1 / 60, dt, 5);
    // Render the meshes from the physics transforms after the world has advanced.
    for (const tank of this.tanks.values()) {
      tank.group.position.set(tank.body.position.x, tank.body.position.y, tank.body.position.z);
      tank.group.rotation.y = tank.yaw;
    }
    this.updateDynamicCamera(dt);
    for (const bullet of this.bullets) {
      bullet.age += dt;
      bullet.mesh.position.copy(bullet.body.position);
      bullet.light.position.copy(bullet.body.position);
      if (bullet.age > 2.7 || bullet.dead || Math.abs(bullet.body.position.x) > 64 || Math.abs(bullet.body.position.z) > 64) bullet.dead = true;
    }
    const survivors = [];
    for (const bullet of this.bullets) {
      if (bullet.dead) {
        this.world.removeBody(bullet.body); this.scene.remove(bullet.mesh); this.scene.remove(bullet.light);
      } else survivors.push(bullet);
    }
    this.bullets = survivors;
  }

  updateDynamicCamera(delta) {
    const active = [...this.tanks.values()].filter(tank => tank.alive);
    let minX = -12, maxX = 12, minZ = -12, maxZ = 12;
    if (active.length) {
      minX = Math.min(...active.map(tank => tank.body.position.x));
      maxX = Math.max(...active.map(tank => tank.body.position.x));
      minZ = Math.min(...active.map(tank => tank.body.position.z));
      maxZ = Math.max(...active.map(tank => tank.body.position.z));
    }

    // Fit the complete player group, with room for tank dimensions and name tags.
    const margin = 11;
    const spanX = Math.max(24, maxX - minX + margin * 2);
    const spanZ = Math.max(24, maxZ - minZ + margin * 2);
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const aspect = Math.max(0.55, this.camera.aspect || 1);
    const fitForDepth = spanZ / (2 * tanHalfFov);
    const fitForWidth = spanX / (2 * tanHalfFov * aspect);
    const desiredHeight = THREE.MathUtils.clamp(Math.max(fitForDepth, fitForWidth, 66) * this.cameraZoom, 66, 245);
    const centerX = (minX + maxX) / 2;
    const centerZ = (minZ + maxZ) / 2;
    const smooth = 1 - Math.exp(-Math.max(0.001, delta) * 3.4);

    this.cameraTarget.x = THREE.MathUtils.lerp(this.cameraTarget.x, centerX, smooth);
    this.cameraTarget.z = THREE.MathUtils.lerp(this.cameraTarget.z, centerZ, smooth);
    this.cameraFitHeight = THREE.MathUtils.lerp(this.cameraFitHeight, desiredHeight, smooth);
    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, this.cameraTarget.x, smooth);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, this.cameraTarget.z, smooth);
    this.camera.position.y = this.cameraFitHeight;
    this.camera.lookAt(this.cameraTarget.x, 0, this.cameraTarget.z);
  }

  start() {
    this.running = true;
    const animate = () => {
      if (!this.running) return;
      requestAnimationFrame(animate);
      const dt = this.clock.getDelta();
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  resize() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }
}
