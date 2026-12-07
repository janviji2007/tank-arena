import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const socket = window.io();
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const params = new URLSearchParams(location.search);
const isController = location.pathname.startsWith('/controller') || params.get('mode') === 'controller';

const TANKS = {
  assault: { title: 'ASSAULT TANK', short: 'ASSAULT', stats: 'BALANCED / ALL-ROUND', speed: 16, mass: 7, armor: 100, damage: 25, reload: 0.48, scale: 1 },
  scout: { title: 'SCOUT TANK', short: 'SCOUT', stats: 'FAST / LIGHT ARMOUR', speed: 21, mass: 4, armor: 75, damage: 18, reload: 0.34, scale: 0.82 },
  heavy: { title: 'HEAVY TANK', short: 'HEAVY', stats: 'SLOW / HIGH ARMOUR', speed: 11.5, mass: 12, armor: 150, damage: 35, reload: 0.72, scale: 1.16 },
  artillery: { title: 'ARTILLERY TANK', short: 'ARTILLERY', stats: 'RANGE / POWER', speed: 13.2, mass: 7, armor: 90, damage: 42, reload: 0.9, scale: 1.05 }
};

if (isController) initController();
else initHost();

function initHost() {
  $('#hostApp').classList.remove('hidden');
  let roomCode = '';
  let joinUrl = '';
  let engine = null;
  let latestPlayers = [];
  let selectedGame = 'tank-arena';

  socket.on('connect', () => { $('#serverStatus').textContent = 'SERVER READY'; });
  socket.on('disconnect', () => { $('#serverStatus').textContent = 'SERVER OFFLINE'; });

  $('#createRoomBtn').addEventListener('click', () => {
    $('#createRoomBtn').disabled = true;
    socket.emit('create-room', {}, result => {
      $('#createRoomBtn').disabled = false;
      if (!result?.ok) return;
      roomCode = result.roomCode;
      joinUrl = result.joinUrl;
      selectedGame = 'tank-arena';
      $('#roomCode').textContent = roomCode;
      $('#joinUrl').textContent = joinUrl;
      $('#qrImage').src = result.qrUrl;
      $('#hostLanding').classList.add('hidden');
      $('#lobbyScreen').classList.remove('hidden');
      renderGameSelection();
      loadLeaderboard();
    });
  });

  $$('[data-game-mode]').forEach(button => {
    button.addEventListener('click', () => {
      if (!roomCode) return;
      socket.emit('select-game', { roomCode, game: button.dataset.gameMode }, result => {
        if (!result?.ok) return showLobbyMessage(result?.error || 'Could not select game.');
        selectedGame = result.game;
        renderGameSelection();
      });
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

  socket.on('game-selected', data => {
    if (data.roomCode !== roomCode) return;
    selectedGame = data.game || 'tank-arena';
    renderGameSelection();
    renderPlayerList(latestPlayers, selectedGame);
  });

  socket.on('lobby-update', data => {
    if (data.roomCode !== roomCode) return;
    latestPlayers = data.players || [];
    selectedGame = data.game || selectedGame;
    renderPlayerList(latestPlayers, selectedGame);
    renderGameSelection();
    if (data.leaderboard) renderLeaderboard(data.leaderboard, $('#lobbyLeaderboard'));
    if (engine && data.status === 'playing') {
      engine.syncPlayers(latestPlayers);
      $('#gamePlayerCount').textContent = String(engine.playerCount).padStart(2, '0');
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
      selectedGame = result.game || selectedGame;
      $('#lobbyScreen').classList.add('hidden');
      $('#gameScreen').classList.remove('hidden');
      $('#gameRoomCode').textContent = roomCode;
      $('#gamePlayerCount').textContent = String(latestPlayers.length).padStart(2, '0');
      launchGame(latestPlayers, selectedGame);
    });
  });

  socket.on('player-input', data => {
    if (engine) engine.setInput(data.playerId, data.input);
  });
  socket.on('player-left', data => {
    if (engine) engine.removePlayer(data.playerId);
    if (engine) $('#gamePlayerCount').textContent = String(engine.playerCount).padStart(2, '0');
  });

  socket.on('space-game-over', payload => {
    if (selectedGame !== 'asteroid-dodge') return;
    $('#spaceGameOver').classList.remove('hidden');
    const winner = payload?.winner;
    $('#spaceWinnerTitle').innerHTML = winner
      ? `${escapeHtml(winner.name).toUpperCase()} <span>WINS.</span>`
      : `NO PILOT <span>SURVIVED.</span>`;
    $('#spaceWinnerSub').textContent = winner
      ? 'Last ship in the flight zone. The win has been added to the all-time record.'
      : 'The asteroid field overwhelmed the entire fleet this round.';
    $('#spaceWinnerStat').textContent = winner
      ? `${String(winner.wins).padStart(2, '0')} / TOTAL CAREER WINS`
      : 'NO WIN RECORDED';
    renderLeaderboard(payload?.leaderboard || [], $('#spaceLeaderboard'));
    renderLeaderboard(payload?.leaderboard || [], $('#lobbyLeaderboard'));
    if (engine?.finish) engine.finish();
  });

  socket.on('cow-game-over', payload => {
    if (selectedGame !== 'ufo-cow-abduction') return;
    $('#spaceGameOver').classList.remove('hidden');
    const winner = payload?.winner;
    $('#roundOverEyebrow').textContent = 'UFO COW ABDUCTION / ROUND COMPLETE';
    $('#spaceWinnerTitle').innerHTML = winner
      ? `${escapeHtml(winner.name).toUpperCase()} <span>SNATCHES THE WIN.</span>`
      : `THE PASTURE <span>WINS.</span>`;
    $('#spaceWinnerSub').textContent = winner
      ? `A clean abduction run: ${winner.cows} cows captured for ${winner.score} points. Career win recorded.`
      : 'No successful abductions were recorded this round.';
    $('#spaceWinnerStat').textContent = winner
      ? `${winner.score} POINTS · ${winner.cows} COWS · ${winner.wins} CAREER WINS`
      : 'NO WIN RECORDED';
    renderLeaderboard(payload?.leaderboard || [], $('#spaceLeaderboard'));
    renderLeaderboard(payload?.leaderboard || [], $('#lobbyLeaderboard'));
    if (engine?.finish) engine.finish();
  });

  $('#spaceRematchBtn').addEventListener('click', () => {
    $('#spaceRematchBtn').disabled = true;
    socket.emit('restart-game', { roomCode }, result => {
      $('#spaceRematchBtn').disabled = false;
      if (!result?.ok) return showGameToast(result?.error || 'Could not restart the round.');
      latestPlayers = result.players || latestPlayers;
      selectedGame = result.game || selectedGame;
      $('#spaceGameOver').classList.add('hidden');
      $('#gamePlayerCount').textContent = String(latestPlayers.length).padStart(2, '0');
      launchGame(latestPlayers, selectedGame);
    });
  });

  const returnToLibrary = () => {
    socket.emit('return-to-lobby', { roomCode }, result => {
      if (!result?.ok) return showGameToast(result?.error || 'Could not return to lobby.');
    });
  };
  $('#spaceLobbyBtn').addEventListener('click', returnToLibrary);
  $('#gameLobbyBtn').addEventListener('click', returnToLibrary);

  socket.on('return-to-lobby', data => {
    if (data.roomCode !== roomCode) return;
    if (engine?.stop) engine.stop();
    engine = null;
    selectedGame = data.game || selectedGame;
    $('#spaceGameOver').classList.add('hidden');
    $('#gameScreen').classList.add('hidden');
    $('#lobbyScreen').classList.remove('hidden');
    renderGameSelection();
    renderPlayerList(latestPlayers, selectedGame);
    loadLeaderboard();
  });

  function launchGame(players, game) {
    if (engine?.stop) engine.stop();
    $('#spaceGameOver').classList.add('hidden');
    const isSpace = game === 'asteroid-dodge';
    const isCow = game === 'ufo-cow-abduction';
    $('#gameScreen').classList.toggle('space-mode', isSpace);
    $('#gameScreen').classList.toggle('cow-mode', isCow);
    $('#cowScoreboard').classList.toggle('hidden', !isCow);
    $('#gameHudTitle').textContent = isSpace ? 'ASTEROID RUN / LAST PILOT STANDING' : isCow ? 'UFO COW ABDUCTION / 01:15' : 'BATTLE IN PROGRESS';
    $('#gameHudInstructions').textContent = isSpace
      ? 'EVADE THE ASTEROID FIELD · LAST SHIP ALIVE WINS'
      : isCow ? 'STEER YOUR SAUCER · CHARGE THE BEAM · RELEASE ON THE LIFT'
      : 'DYNAMIC TOP-DOWN VIEW · ALL PLAYERS IN FRAME';
    $('.hud-brand').innerHTML = `<span class="brand-mark small">A</span><span>ARENA / <b>${isSpace ? 'ASTEROID RUN' : isCow ? 'UFO COW ABDUCTION' : 'TANK ARENA'}</b></span>`;
    $('.hud-stat span').textContent = isSpace ? 'SURVIVORS' : isCow ? 'ABDUCTORS' : 'OPERATIVES';
    const healthUpdate = (playerId, health, alive = true, score = null, cows = null) => {
      socket.emit('tank-health', { roomCode, playerId, health, alive, ...(score == null ? {} : { score }), ...(cows == null ? {} : { cows }) });
    };
    if (isSpace) {
      engine = new SpaceSurvival($('#gameViewport'), players, showGameToast, healthUpdate, winner => {
        socket.emit('space-game-over', { roomCode, winnerId: winner?.id || null });
      });
    } else if (isCow) {
      engine = new UFOCowAbduction($('#gameViewport'), players, showGameToast, healthUpdate, result => {
        socket.emit('cow-game-over', { roomCode, winnerId: result?.winner?.id || null, scores: result?.scores || [] });
      });
    } else {
      engine = new TankArena($('#gameViewport'), players, showGameToast, healthUpdate);
    }
    engine.start();
  }

  function renderGameSelection() {
    $$('[data-game-mode]').forEach(button => {
      const selected = button.dataset.gameMode === selectedGame;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
    const startText = selectedGame === 'asteroid-dodge' ? 'LAUNCH ASTEROID RUN'
      : selectedGame === 'ufo-cow-abduction' ? 'START UFO COW ABDUCTION' : 'START TANK ARENA';
    $('#startGameBtn span').textContent = startText;
    $('#lobbyPlayerLimit').textContent = selectedGame === 'ufo-cow-abduction' ? '2–8 PLAYERS · 75 SECOND ROUND' : 'MAXIMUM 12 PLAYERS';
    renderPlayerList(latestPlayers, selectedGame);
  }

  async function loadLeaderboard() {
    try {
      const response = await fetch('/api/leaderboard');
      if (!response.ok) return;
      const data = await response.json();
      renderLeaderboard(data.leaderboard || [], $('#lobbyLeaderboard'));
    } catch { /* leaderboard remains available from room events */ }
  }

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

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function renderLeaderboard(rows, target) {
  if (!target) return;
  target.innerHTML = '';
  if (!rows?.length) {
    target.innerHTML = '<div class="leaderboard-empty">NO WINS RECORDED YET</div>';
    return;
  }
  rows.forEach(entry => {
    const row = document.createElement('div');
    row.className = 'leaderboard-row';
    const rank = document.createElement('span');
    rank.className = 'leaderboard-rank';
    rank.textContent = String(entry.rank).padStart(2, '0');
    const name = document.createElement('strong');
    name.textContent = entry.name;
    const wins = document.createElement('b');
    wins.textContent = `${entry.wins} W`;
    row.append(rank, name, wins);
    target.append(row);
  });
}

function renderPlayerList(players, game = 'tank-arena') {
  $('#playerCount').textContent = String(players.length).padStart(2, '0');
  const cowMode = game === 'ufo-cow-abduction';
  const minimumPlayers = cowMode ? 2 : 1;
  const maximumPlayers = cowMode ? 8 : 12;
  $('#startGameBtn').disabled = players.length < minimumPlayers || players.length > maximumPlayers;
  const waitingTag = $('.waiting-tag');
  if (waitingTag) waitingTag.innerHTML = cowMode && players.length < 2
    ? '<i></i> NEED 2–8 PLAYERS TO START'
    : cowMode ? '<i></i> ABDUCTION CREW READY' : '<i></i> WAITING FOR PLAYERS';
  const list = $('#playerList');
  list.innerHTML = '';
  if (!players.length) {
    list.innerHTML = `<div class="empty-players"><div class="empty-radar">⌖</div><strong>${game === 'asteroid-dodge' ? 'NO PILOTS DETECTED' : game === 'ufo-cow-abduction' ? 'NO UFO PILOTS DETECTED' : 'NO TANKS DETECTED'}</strong><span>Players will appear here when they join.</span></div>`;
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
    tank.textContent = game === 'asteroid-dodge' ? `${Number(player.wins || 0)} CAREER WINS` : game === 'ufo-cow-abduction' ? `${Number(player.wins || 0)} CAREER WINS / UFO PILOT` : (TANKS[player.tankType]?.short || 'ASSAULT') + ' CLASS';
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
  let selectedGame = 'tank-arena';
  let assignedPlayer = null;
  let input = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, fire: false };
  let sendLoop = null;
  let beamHoldStartedAt = 0;
  let beamPointerId = null;

  $$('.tank-choice').forEach(button => {
    button.addEventListener('click', () => {
      selectedTank = button.dataset.tank;
      $$('.tank-choice').forEach(item => item.classList.toggle('selected', item === button));
    });
  });
  roomInput.addEventListener('input', () => { roomInput.value = roomInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });

  $('#joinGameBtn').addEventListener('click', () => {
    const roomCode = roomInput.value.trim().toUpperCase();
    const name = $('#playerName').value.trim() || 'Pilot';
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
      selectedGame = result.game || 'tank-arena';
      assignedPlayer = result.player;
      applyJoinGameMode();
      showJoinedPlayer(assignedPlayer, roomCode);
      if (result.status === 'playing') showControllerControls();
    });
  });

  socket.on('game-selected', data => {
    if (data.roomCode !== roomInput.value.trim().toUpperCase()) return;
    selectedGame = data.game || 'tank-arena';
    applyJoinGameMode();
    if (assignedPlayer) showJoinedPlayer(assignedPlayer, roomInput.value.trim().toUpperCase());
    if (!$('#controllerControls').classList.contains('hidden')) applyControllerGameMode();
  });

  socket.on('game-start', data => {
    selectedGame = data?.game || selectedGame;
    if (assignedPlayer) showControllerControls();
  });
  socket.on('return-to-lobby', data => {
    stopSending();
    selectedGame = data?.game || selectedGame;
    $('#controllerControls').classList.add('hidden');
    if (assignedPlayer) {
      $('#controllerWaiting').classList.remove('hidden');
      applyJoinGameMode();
      showJoinedPlayer(assignedPlayer, roomInput.value.trim().toUpperCase());
    }
  });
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
    if (typeof data.wins === 'number' && assignedPlayer) {
      assignedPlayer.wins = data.wins;
      $('#controllerWins').textContent = `${data.wins} RECORDED WINS`;
    }
    if (selectedGame === 'ufo-cow-abduction' && typeof data.score === 'number') {
      $('#controllerScoreValue').textContent = `${data.score} POINTS · ${data.cows || 0} COWS`;
    }
    if (selectedGame === 'asteroid-dodge' && data.alive === false) {
      $('#controlCallsign').textContent = 'SHIP LOST';
      $('#controlInstruction').textContent = 'HULL BREACHED · WATCH THE SURVIVING PILOTS';
      $('#controllerControls').classList.add('pilot-eliminated');
    } else if (data.alive === true) {
      $('#controllerControls').classList.remove('pilot-eliminated');
    }
  });
  socket.on('space-game-over', data => {
    if (selectedGame !== 'asteroid-dodge') return;
    const winnerIsMe = data?.winner?.id && assignedPlayer && data.winner.id === assignedPlayer.id;
    $('#controlCallsign').textContent = winnerIsMe ? 'VICTORIOUS' : 'ROUND COMPLETE';
    $('#controlInstruction').textContent = winnerIsMe ? 'LAST PILOT STANDING · WIN RECORDED' : 'ASTEROID RUN COMPLETE · WAIT FOR THE NEXT ROUND';
    if (winnerIsMe && typeof data.winner.wins === 'number') {
      assignedPlayer.wins = data.winner.wins;
      $('#controllerWins').textContent = `${data.winner.wins} RECORDED WINS`;
    }
  });

  socket.on('cow-game-over', data => {
    if (selectedGame !== 'ufo-cow-abduction') return;
    const winnerIsMe = data?.winner?.id && assignedPlayer && data.winner.id === assignedPlayer.id;
    $('#controlCallsign').textContent = winnerIsMe ? 'ABDUCTION ACE' : 'ROUND COMPLETE';
    $('#controlInstruction').textContent = winnerIsMe
      ? 'TOP PASTURE SCORE · CAREER WIN RECORDED'
      : 'PASTURE CLOSED · WAIT FOR THE NEXT ROUND';
    if (winnerIsMe && typeof data.winner.wins === 'number') {
      assignedPlayer.wins = data.winner.wins;
      $('#controllerWins').textContent = `${data.winner.wins} RECORDED WINS`;
    }
    const myScore = (data?.scores || []).find(row => row.id === assignedPlayer?.id);
    if (myScore) $('#controllerScoreValue').textContent = `${myScore.score} POINTS · ${myScore.cows} COWS`;
    releaseBeamButton();
  });

  $('#leaveRoomBtn').addEventListener('click', () => location.href = '/controller');

  function applyJoinGameMode() {
    const isSpace = selectedGame === 'asteroid-dodge';
    const isCow = selectedGame === 'ufo-cow-abduction';
    $('#controllerApp').classList.toggle('space-mode', isSpace);
    $('#controllerApp').classList.toggle('cow-mode', isCow);
    $('#tankChoiceGroup').classList.toggle('hidden', !(!isSpace && !isCow));
    $('#controllerJoinTitle').innerHTML = isSpace ? 'CHOOSE YOUR<br /><span>FLIGHT PATH.</span>'
      : isCow ? 'PILOT YOUR<br /><span>SAUCER.</span>' : 'CHOOSE YOUR<br /><span>WAR MACHINE.</span>';
    $('#controllerJoinIntro').textContent = isSpace
      ? 'Join the host screen and pilot your ship through an incoming asteroid field. Your ship colour is assigned when you enter the room.'
      : isCow ? 'Join the pasture and pilot your coloured UFO. Steer with the left thumb, then hold and release the tractor beam to abduct cows.'
      : 'Join the host screen and take control of your tank. Your colour is assigned when you enter the room.';
  }

  function showJoinedPlayer(player, roomCode) {
    const isSpace = selectedGame === 'asteroid-dodge';
    const isCow = selectedGame === 'ufo-cow-abduction';
    const tank = TANKS[player.tankType] || TANKS.assault;
    document.documentElement.style.setProperty('--player-color', player.color);
    $('#controllerJoin').classList.add('hidden');
    $('#controllerWaiting').classList.remove('hidden');
    $('#playerColorBadge').style.background = player.color;
    $('#controllerRoomLabel').textContent = roomCode;
    $('#controllerCallsign').textContent = player.name.toUpperCase();
    $('#assignedTankName').textContent = isSpace ? 'PILOT SHIP' : isCow ? 'TRACTOR UFO' : tank.title;
    $('#assignedTankStats').textContent = isSpace ? 'FLIGHT / EVADE / SURVIVE' : isCow ? 'HOVER / CHARGE / ABDUCT' : tank.stats;
    $('#assignedTankVisual').style.background = player.color;
    $('#assignedTankVisual').style.borderColor = shadeColor(player.color, -48);
    $('#assignedTankVisual').classList.toggle('space-unit', isSpace);
    $('#assignedTankVisual').classList.toggle('ufo-unit', isCow);
    $('#controllerWins').textContent = `${Number(player.wins || 0)} RECORDED WINS`;
  }

  function applyControllerGameMode() {
    const isSpace = selectedGame === 'asteroid-dodge';
    const isCow = selectedGame === 'ufo-cow-abduction';
    $('#controllerApp').classList.toggle('space-mode', isSpace);
    $('#controllerApp').classList.toggle('cow-mode', isCow);
    $('#controllerControls').classList.toggle('cow-mode', isCow);
    input.fire = false;
    $('#controllerModeTitle').textContent = isSpace ? 'PILOT ONLINE' : isCow ? 'TRACTOR UFO ONLINE' : 'TANK ONLINE';
    $('#controllerHealthLabel').textContent = isSpace ? 'HULL' : isCow ? 'BATTERY' : 'ARMOUR';
    $('#controlInstruction').textContent = isSpace
      ? 'LEFT STICK: FLIGHT CONTROL · RIGHT STICK: DIRECTIONAL AFTERBURNER'
      : isCow ? 'STEER YOUR UFO WITH THE LEFT STICK · HOLD THE BEAM, THEN RELEASE TO SNATCH'
      : 'LEFT STICK: MOVE IN ANY DIRECTION · RIGHT STICK: AIM + AUTO FIRE';
    $('#moveStickTitle').textContent = isSpace ? 'FLIGHT' : isCow ? 'UFO FLIGHT' : 'MOVE';
    $('#moveStickSub').textContent = isSpace ? '360° NAVIGATION' : isCow ? 'HOVER / POSITION' : '360° DRIVE';
    $('#moveStickHint').textContent = isSpace ? 'PUSH TO STEER' : isCow ? 'POSITION OVER A COW' : 'PUSH TO DRIVE';
    $('#aimStickTitle').textContent = isSpace ? 'AFTERBURNER' : 'AIM / FIRE';
    $('#aimStickSub').textContent = isSpace ? 'DIRECTIONAL THRUST' : '360° TURRET + SHOOT';
    $('#aimStickHint').textContent = isSpace ? 'PUSH FOR A BURST' : 'PUSH TO AIM · AUTO FIRE';
    $('#aimJoystick').setAttribute('aria-label', isSpace ? 'Directional afterburner joystick' : 'Aim and fire joystick');
    $('#cowBeamModule').classList.toggle('hidden', !isCow);
    $('#aimModule').classList.toggle('hidden', isCow);
    $('#controllerBottomHint').textContent = isCow ? 'LEFT THUMB STEERS · RIGHT THUMB HOLDS BEAM' : 'KEEP BOTH THUMBS ON THE STICKS';
    $('#controllerScoreValue').textContent = '0 POINTS · 0 COWS';
    $('#beamChargeFill').style.width = '0%';
    $('#beamChargeReadout').textContent = 'RELEASE IN THE SWEET SPOT';
  }

  function showControllerControls() {
    if (!assignedPlayer) return;
    input = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, fire: false };
    releaseBeamButton(false);
    ['moveKnob', 'aimKnob'].forEach(id => { const knob = $('#' + id); if (knob) knob.style.transform = 'translate3d(0,0,0)'; });
    $$('.joystick-pad').forEach(pad => pad.classList.remove('active'));
    $('#controllerWaiting').classList.add('hidden');
    $('#controllerControls').classList.remove('hidden');
    $('#controllerControls').classList.remove('pilot-eliminated');
    $('#controlRoomLabel').textContent = roomInput.value;
    $('#controlCallsign').textContent = assignedPlayer.name.toUpperCase();
    $('#controllerColorLine').style.background = assignedPlayer.color;
    $('#healthValue').textContent = '100%';
    $('#healthFill').style.width = '100%';
    document.documentElement.style.setProperty('--player-color', assignedPlayer.color);
    applyControllerGameMode();
    if ($('#controllerControls').dataset.wired !== 'true') {
      wireControls();
      $('#controllerControls').dataset.wired = 'true';
    }
    const sendInput = () => {
      if (selectedGame === 'ufo-cow-abduction' && input.fire && beamHoldStartedAt) {
        const held = Math.min(3, (performance.now() - beamHoldStartedAt) / 1000);
        $('#beamChargeFill').style.width = `${Math.min(100, held / 2.2 * 100)}%`;
        $('#beamChargeReadout').textContent = held < .55 ? 'CHARGING · HOLD A LITTLE LONGER'
          : held <= 1.75 ? 'SWEET SPOT · RELEASE NOW' : 'OVERCHARGING · RELEASE!';
      }
      if (socket.connected && assignedPlayer) {
        socket.emit('player-input', { playerId: assignedPlayer.id, input: { ...input } });
      }
    };
    sendInput();
    if (sendLoop) clearInterval(sendLoop);
    sendLoop = setInterval(sendInput, 40);
  }

  function wireControls() {
    const sticks = [
      { id: 'moveJoystick', knobId: 'moveKnob', xKey: 'moveX', yKey: 'moveY', kind: 'move' },
      { id: 'aimJoystick', knobId: 'aimKnob', xKey: 'aimX', yKey: 'aimY', kind: 'aim' }
    ];
    const activePointers = new Map();

    const sendNow = () => {
      if (selectedGame === 'tank-arena') input.fire = Math.hypot(input.aimX, input.aimY) > 0.2;
      else if (selectedGame === 'asteroid-dodge') input.fire = false;
      if (socket.connected && assignedPlayer) {
        socket.emit('player-input', { playerId: assignedPlayer.id, input: { ...input } });
      }
    };

    const resetStick = (stick) => {
      input[stick.xKey] = 0;
      input[stick.yKey] = 0;
      const pad = $('#' + stick.id);
      const knob = $('#' + stick.knobId);
      if (pad) pad.classList.remove('active');
      if (knob) knob.style.transform = 'translate3d(0,0,0)';
      activePointers.delete(stick.kind);
      sendNow();
    };

    sticks.forEach(stick => {
      const pad = $('#' + stick.id);
      const knob = $('#' + stick.knobId);
      if (!pad || !knob) return;

      const updateStick = event => {
        const rect = pad.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const maxRadius = Math.min(rect.width, rect.height) * 0.34;
        let dx = event.clientX - centerX;
        let dy = event.clientY - centerY;
        const distance = Math.hypot(dx, dy);
        if (distance > maxRadius) {
          const factor = maxRadius / distance;
          dx *= factor;
          dy *= factor;
        }
        const x = dx / maxRadius;
        const y = dy / maxRadius;
        input[stick.xKey] = Math.abs(x) < 0.055 ? 0 : x;
        input[stick.yKey] = Math.abs(y) < 0.055 ? 0 : y;
        knob.style.transform = `translate3d(${dx}px,${dy}px,0)`;
        pad.classList.toggle('active', Math.hypot(x, y) > 0.12);
        sendNow();
      };

      pad.addEventListener('pointerdown', event => {
        event.preventDefault();
        if (activePointers.has(stick.kind)) return;
        activePointers.set(stick.kind, event.pointerId);
        try { pad.setPointerCapture(event.pointerId); } catch {}
        updateStick(event);
      }, { passive: false });

      pad.addEventListener('pointermove', event => {
        if (activePointers.get(stick.kind) !== event.pointerId) return;
        event.preventDefault();
        updateStick(event);
      }, { passive: false });

      const release = event => {
        if (event && activePointers.get(stick.kind) !== event.pointerId) return;
        if (event) event.preventDefault();
        resetStick(stick);
      };
      pad.addEventListener('pointerup', release, { passive: false });
      pad.addEventListener('pointercancel', release, { passive: false });
      pad.addEventListener('lostpointercapture', event => {
        if (activePointers.get(stick.kind) === event.pointerId) release(event);
      });
      pad.addEventListener('contextmenu', event => event.preventDefault());
    });

    const beamButton = $('#beamHoldButton');
    const beamDown = event => {
      if (selectedGame !== 'ufo-cow-abduction' || beamPointerId !== null) return;
      event.preventDefault();
      beamPointerId = event.pointerId;
      try { beamButton.setPointerCapture(event.pointerId); } catch {}
      beamHoldStartedAt = performance.now();
      input.fire = true;
      beamButton.classList.add('charging');
      $('#beamChargeReadout').textContent = 'BEAM CHARGING… RELEASE ON THE LIFT';
      sendNow();
    };
    const beamUp = event => {
      if (beamPointerId === null || (event && event.pointerId !== beamPointerId)) return;
      if (event) event.preventDefault();
      beamPointerId = null;
      releaseBeamButton();
      sendNow();
    };
    if (beamButton) {
      beamButton.addEventListener('pointerdown', beamDown, { passive: false });
      beamButton.addEventListener('pointerup', beamUp, { passive: false });
      beamButton.addEventListener('pointercancel', beamUp, { passive: false });
      beamButton.addEventListener('lostpointercapture', event => { if (beamPointerId === event.pointerId) beamUp(event); });
      beamButton.addEventListener('contextmenu', event => event.preventDefault());
    }

    const releaseAll = () => {
      sticks.forEach(stick => {
        input[stick.xKey] = 0;
        input[stick.yKey] = 0;
        $('#' + stick.id)?.classList.remove('active');
        const knob = $('#' + stick.knobId);
        if (knob) knob.style.transform = 'translate3d(0,0,0)';
      });
      activePointers.clear();
      beamPointerId = null;
      releaseBeamButton();
      input.fire = false;
      sendNow();
    };
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  }

  function releaseBeamButton(resetText = true) {
    beamPointerId = null;
    input.fire = false;
    beamHoldStartedAt = 0;
    const button = $('#beamHoldButton');
    if (button) button.classList.remove('charging');
    const fill = $('#beamChargeFill');
    if (fill) fill.style.width = '0%';
    const readout = $('#beamChargeReadout');
    if (readout && resetText) readout.textContent = 'RELEASE IN THE SWEET SPOT';
  }

  function stopSending() {
    input = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, fire: false };
    releaseBeamButton(false);
    if (socket.connected && assignedPlayer) {
      socket.emit('player-input', { playerId: assignedPlayer.id, input: { moveX: 0, moveY: 0, aimX: 0, aimY: 0, fire: false } });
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
    this.scene.background = new THREE.Color('#aab9aa');
    this.scene.fog = new THREE.FogExp2('#aab9aa', 0.0028);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 420);
    this.camera.up.set(0, 0, -1);
    this.camera.position.set(0, 150, 34);
    this.camera.lookAt(0, 0, 0);
    this.cameraTarget = new THREE.Vector3(0, 0, 0);
    this.cameraZoom = 1;
    this.cameraFitHeight = 150;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.22;
    this.renderer.sortObjects = true;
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
    this.scene.add(new THREE.HemisphereLight('#e8f3e7', '#27372f', 1.55));
    this.scene.add(new THREE.AmbientLight('#aebcaf', 0.42));
    const sun = new THREE.DirectionalLight('#ffe0b0', 3.15);
    sun.position.set(-42, 78, 34);
    sun.castShadow = true;
    sun.shadow.mapSize.set(3072, 3072);
    sun.shadow.camera.left = -82; sun.shadow.camera.right = 82;
    sun.shadow.camera.top = 82; sun.shadow.camera.bottom = -82;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 190;
    sun.shadow.bias = -0.00012;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 4;
    this.scene.add(sun);
    this.sunLight = sun;

    const warmRim = new THREE.DirectionalLight('#b5d5e2', 0.8);
    warmRim.position.set(55, 32, -46);
    this.scene.add(warmRim);

    // A painted atmospheric dome gives the arena a horizon instead of a flat background.
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4; skyCanvas.height = 256;
    const ctx = skyCanvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, '#465c67');
    gradient.addColorStop(0.48, '#879d9c');
    gradient.addColorStop(0.78, '#c2c9ad');
    gradient.addColorStop(1, '#d9d1b3');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 4, 256);
    const skyTexture = new THREE.CanvasTexture(skyCanvas);
    skyTexture.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(330, 32, 20), new THREE.MeshBasicMaterial({ map: skyTexture, side: THREE.BackSide, fog: false }));
    this.scene.add(sky);
  }

  makeGroundTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#879875'; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5200; i++) {
      const x = Math.random() * 512, y = Math.random() * 512;
      const r = 0.4 + Math.random() * 2.2;
      ctx.fillStyle = Math.random() > 0.52 ? 'rgba(45,59,43,0.10)' : 'rgba(220,205,153,0.13)';
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.8, r, Math.random() * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = 'rgba(62,75,52,0.12)'; ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath(); ctx.moveTo(Math.random() * 512, Math.random() * 512);
      ctx.lineTo(Math.random() * 512, Math.random() * 512); ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(10, 10);
    texture.anisotropy = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8);
    return texture;
  }

  buildWorld() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ map: this.makeGroundTexture(), color: '#e0e1c9', roughness: 1 }));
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
    this.addWatchTower(43, 20);
    this.addBunker(-43, -4);
    this.addDebrisField(5, -42, 14);
    this.addSandbagLine(-10, 20, 9, Math.PI / 2);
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
    const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: .82, metalness: .08 });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width + .7, .65, depth + .7), roofMat);
    roof.position.set(x, height + .25, z); roof.castShadow = true; roof.receiveShadow = true; this.scene.add(roof);
    const rooftop = new THREE.Mesh(new THREE.BoxGeometry(width * .34, .9, depth * .3), new THREE.MeshStandardMaterial({ color: '#59655d', roughness: .75, metalness: .22 }));
    rooftop.position.set(x + width * .12, height + .9, z - depth * .1); rooftop.castShadow = true; this.scene.add(rooftop);
    // Rooftop HVAC, parapets and vents add readable architectural scale from the camera.
    for (let i = -1; i <= 1; i += 2) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(1.2, .2, .35), new THREE.MeshStandardMaterial({ color: '#3d4b48', metalness: .3, roughness: .6 }));
      vent.position.set(x + i * width * .27, height + .62, z + depth * .24); this.scene.add(vent);
      const window = new THREE.Mesh(new THREE.BoxGeometry(width * .22, .52, .08), new THREE.MeshStandardMaterial({ color: '#344e52', roughness: .25, metalness: .45, emissive: '#182a2c', emissiveIntensity: .3 }));
      window.position.set(x + i * width * .22, height * .55, z + depth / 2 + .045); this.scene.add(window);
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(width * .22, .24, .25), roofMat);
      parapet.position.set(x + i * width * .27, height + .64, z - depth * .38); this.scene.add(parapet);
    }
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(.035, .05, 1.4, 6), new THREE.MeshStandardMaterial({ color: '#394744', metalness: .55, roughness: .35 }));
    antenna.position.set(x - width * .32, height + 1.35, z - depth * .28); antenna.castShadow = true; this.scene.add(antenna);
    const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(.11, 8, 6), new THREE.MeshStandardMaterial({ color: '#d16b48', emissive: '#7a291a', emissiveIntensity: .4 }));
    antennaTip.position.set(x - width * .32, height + 2.08, z - depth * .28); this.scene.add(antennaTip);
  }

  addWatchTower(x, z) {
    const metal = new THREE.MeshStandardMaterial({ color: '#4c5a53', metalness: .52, roughness: .52 });
    const wood = new THREE.MeshStandardMaterial({ color: '#79694c', roughness: .9 });
    for (const dx of [-1.6, 1.6]) for (const dz of [-1.6, 1.6]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(.22, 6.2, .22), metal);
      leg.position.set(x + dx, 3.1, z + dz); leg.rotation.z = dx * dz > 0 ? .06 : -.06; leg.castShadow = true; this.scene.add(leg);
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.4, .38, 4.4), wood);
    deck.position.set(x, 5.4, z); deck.castShadow = true; deck.receiveShadow = true; this.scene.add(deck);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.5, 2.8), new THREE.MeshStandardMaterial({ color: '#717b70', roughness: .82 }));
    cabin.position.set(x, 6.3, z); cabin.castShadow = true; this.scene.add(cabin);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.35, .85, 4), new THREE.MeshStandardMaterial({ color: '#414e49', roughness: .75 }));
    roof.position.set(x, 7.48, z); roof.rotation.y = Math.PI / 4; roof.castShadow = true; this.scene.add(roof);
    const platformLight = new THREE.PointLight('#f5c77d', 1.1, 13); platformLight.position.set(x, 5.9, z); this.scene.add(platformLight);
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(1.95, 3.1, 1.95)) });
    body.position.set(x, 3.1, z); this.world.addBody(body);
  }

  addBunker(x, z) {
    this.addBoxObstacle(x, z, 10, 2.7, 7, '#606d63');
    const roof = new THREE.Mesh(new THREE.BoxGeometry(10.7, .42, 7.7), new THREE.MeshStandardMaterial({ color: '#424f48', roughness: .92 }));
    roof.position.set(x, 2.8, z); roof.castShadow = true; this.scene.add(roof);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(4.4, .32, .12), new THREE.MeshStandardMaterial({ color: '#152322', metalness: .35, roughness: .28, emissive: '#101b19' }));
    slit.position.set(x, 1.9, z + 3.58); this.scene.add(slit);
    for (let side = -1; side <= 1; side += 2) {
      const sandbag = new THREE.Mesh(new THREE.BoxGeometry(1.5, .52, .72), new THREE.MeshStandardMaterial({ color: '#a59c7a', roughness: 1 }));
      sandbag.position.set(x + side * 3.3, .3, z + 4.7); sandbag.rotation.y = side * -.12; sandbag.castShadow = true; this.scene.add(sandbag);
    }
  }

  addDebrisField(x, z, count) {
    const materials = ['#6c6e61', '#8a816c', '#4d5e59'].map(color => new THREE.MeshStandardMaterial({ color, roughness: 1 }));
    for (let i = 0; i < count; i++) {
      const w = .35 + Math.random() * 1.2, h = .15 + Math.random() * .38, d = .3 + Math.random() * 1.1;
      const piece = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials[i % materials.length]);
      piece.position.set(x + (Math.random() - .5) * 17, h / 2, z + (Math.random() - .5) * 12);
      piece.rotation.y = Math.random() * Math.PI; piece.rotation.z = (Math.random() - .5) * .3; piece.castShadow = true; this.scene.add(piece);
    }
  }

  addSandbagLine(x, z, count, angle = 0) {
    const material = new THREE.MeshStandardMaterial({ color: '#b0a17b', roughness: 1 });
    for (let i = 0; i < count; i++) {
      const bag = new THREE.Mesh(new THREE.SphereGeometry(.58, 10, 7), material);
      bag.scale.set(1.25, .62, .78);
      const offset = i - (count - 1) / 2;
      bag.position.set(x + Math.cos(angle) * offset * 1.02, .34, z + Math.sin(angle) * offset * 1.02);
      bag.castShadow = true; bag.receiveShadow = true; this.scene.add(bag);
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
    const main = new THREE.MeshStandardMaterial({ color, roughness: .52, metalness: .24 });
    const dark = new THREE.MeshStandardMaterial({ color: '#202a29', roughness: .9, metalness: .12 });
    const edge = new THREE.MeshStandardMaterial({ color: '#9da995', roughness: .48, metalness: .48 });
    const glass = new THREE.MeshStandardMaterial({ color: '#193d48', roughness: .18, metalness: .6, emissive: '#0a2025', emissiveIntensity: .2 });
    const rubber = new THREE.MeshStandardMaterial({ color: '#151b1b', roughness: .98 });
    const lightMat = new THREE.MeshStandardMaterial({ color: '#f4dba2', emissive: '#f8b85e', emissiveIntensity: 1.25, roughness: .28 });
    const scale = (TANKS[player.tankType] || TANKS.assault).scale;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.9, .7, 2.62), main);
    hull.position.y = .04; hull.castShadow = true; hull.receiveShadow = true; group.add(hull);

    // Lower hull lip and sloped front glacis.
    const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(1.72, .22, 2.48), dark);
    lowerHull.position.set(0, -.32, 0); lowerHull.castShadow = true; group.add(lowerHull);
    // Instanced running-gear parts keep the richer model light enough for 12 tanks.
    const treadGeometry = new THREE.BoxGeometry(.13, .09, .145);
    const treadTop = new THREE.InstancedMesh(treadGeometry, edge, 32);
    const treadBottom = new THREE.InstancedMesh(treadGeometry, dark, 32);
    const wheelGeometry = new THREE.CylinderGeometry(.235, .235, .16, 16);
    const wheelInstances = new THREE.InstancedMesh(wheelGeometry, edge, 10);
    const hubGeometry = new THREE.CylinderGeometry(.095, .095, .18, 12);
    const hubInstances = new THREE.InstancedMesh(hubGeometry, dark, 10);
    const instanceTransform = new THREE.Object3D();
    treadTop.castShadow = treadBottom.castShadow = wheelInstances.castShadow = hubInstances.castShadow = true;
    treadTop.receiveShadow = treadBottom.receiveShadow = wheelInstances.receiveShadow = hubInstances.receiveShadow = true;
    const glacis = new THREE.Mesh(new THREE.BoxGeometry(1.52, .18, .62), main);
    glacis.position.set(0, .32, 1.12); glacis.rotation.x = -.24; glacis.castShadow = true; group.add(glacis);
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(.5, .72, 2.94), rubber);
      track.position.set(side * 1.08, -.04, 0); track.castShadow = true; track.receiveShadow = true; group.add(track);
      const trackOuter = new THREE.Mesh(new THREE.BoxGeometry(.08, .48, 2.72), dark);
      trackOuter.position.set(side * 1.35, -.03, 0); trackOuter.castShadow = true; group.add(trackOuter);
      // Individual tread shoes and road wheels make the running gear read as a real vehicle.
      const sideIndex = side === -1 ? 0 : 1;
      for (let i = 0; i < 16; i++) {
        const z = -1.32 + i * .176;
        instanceTransform.position.set(side * 1.365, .31, z);
        instanceTransform.rotation.set(0, 0, 0);
        instanceTransform.updateMatrix();
        treadTop.setMatrixAt(sideIndex * 16 + i, instanceTransform.matrix);
        instanceTransform.position.set(side * 1.365, -.38, z);
        instanceTransform.updateMatrix();
        treadBottom.setMatrixAt(sideIndex * 16 + i, instanceTransform.matrix);
      }
      for (let i = -2; i <= 2; i++) {
        const index = sideIndex * 5 + i + 2;
        instanceTransform.position.set(side * 1.34, -.12, i * .49);
        instanceTransform.rotation.set(0, 0, Math.PI / 2);
        instanceTransform.updateMatrix();
        wheelInstances.setMatrixAt(index, instanceTransform.matrix);
        hubInstances.setMatrixAt(index, instanceTransform.matrix);
      }
      const sideSkirt = new THREE.Mesh(new THREE.BoxGeometry(.12, .25, 1.72), main);
      sideSkirt.position.set(side * 1.34, .23, -.04); sideSkirt.castShadow = true; group.add(sideSkirt);
      for (let i = -1; i <= 1; i++) {
        const bolt = new THREE.Mesh(new THREE.SphereGeometry(.055, 8, 6), edge);
        bolt.position.set(side * 1.42, .24, i * .56); group.add(bolt);
      }
      const headlight = new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, .12, 12), lightMat);
      headlight.rotation.x = Math.PI / 2; headlight.position.set(side * .66, .18, 1.34); group.add(headlight);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(.16, .13, .08), new THREE.MeshStandardMaterial({ color: '#a83d32', emissive: '#4b100d', emissiveIntensity: .55 }));
      tail.position.set(side * .72, .12, -1.34); group.add(tail);
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(.13, .16, .42, 10), dark);
      exhaust.position.set(side * .62, .47, -1.03); exhaust.rotation.x = .16; exhaust.castShadow = true; group.add(exhaust);
    }
    treadTop.instanceMatrix.needsUpdate = true;
    treadBottom.instanceMatrix.needsUpdate = true;
    wheelInstances.instanceMatrix.needsUpdate = true;
    hubInstances.instanceMatrix.needsUpdate = true;
    group.add(treadTop, treadBottom, wheelInstances, hubInstances);

    const engineDeck = new THREE.Mesh(new THREE.BoxGeometry(1.05, .16, .68), dark);
    engineDeck.position.set(0, .43, -.82); engineDeck.castShadow = true; group.add(engineDeck);
    for (let i = -3; i <= 3; i++) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(.09, .035, .48), edge);
      vent.position.set(i * .13, .53, -.82); vent.rotation.z = -.12; group.add(vent);
    }
    const upper = new THREE.Mesh(new THREE.BoxGeometry(1.22, .25, 1.22), dark);
    upper.position.set(0, .43, -.03); group.add(upper);

    const turret = new THREE.Group();
    const turretRing = new THREE.Mesh(new THREE.CylinderGeometry(.82, .88, .16, 20), edge);
    turretRing.position.y = .59; turretRing.castShadow = true; turret.add(turretRing);
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(.76, .84, .52, 12), main);
    turretBase.position.y = .78; turretBase.castShadow = true; turretBase.receiveShadow = true; turret.add(turretBase);
    const turretRoof = new THREE.Mesh(new THREE.BoxGeometry(1.18, .22, 1.18), main);
    turretRoof.position.set(0, 1.05, -.05); turretRoof.rotation.y = Math.PI / 4; turretRoof.castShadow = true; turret.add(turretRoof);
    const mantle = new THREE.Mesh(new THREE.BoxGeometry(.54, .4, .38), dark);
    mantle.position.set(0, .78, .72); mantle.castShadow = true; turret.add(mantle);
    const barrelLength = player.tankType === 'artillery' ? 2.35 : player.tankType === 'heavy' ? 1.95 : 1.75;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.14, .19, barrelLength, 14), edge);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, .8, .72 + barrelLength / 2); barrel.castShadow = true; turret.add(barrel);
    const barrelBand = new THREE.Mesh(new THREE.CylinderGeometry(.205, .205, .16, 14), dark);
    barrelBand.rotation.x = Math.PI / 2; barrelBand.position.set(0, .8, .99); turret.add(barrelBand);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(.17, .19, .17, 14), dark);
    muzzle.rotation.x = Math.PI / 2; muzzle.position.set(0, .8, .72 + barrelLength); turret.add(muzzle);
    const muzzleInner = new THREE.Mesh(new THREE.CylinderGeometry(.105, .105, .176, 12), rubber);
    muzzleInner.rotation.x = Math.PI / 2; muzzleInner.position.set(0, .8, .73 + barrelLength); turret.add(muzzleInner);
    const hatchRing = new THREE.Mesh(new THREE.TorusGeometry(.29, .055, 8, 18), edge);
    hatchRing.rotation.x = Math.PI / 2; hatchRing.position.set(-.24, 1.18, -.19); turret.add(hatchRing);
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(.23, .25, .13, 14), dark);
    hatch.position.set(-.24, 1.16, -.19); turret.add(hatch);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(.27, .18, .31), glass);
    sight.position.set(.38, 1.15, -.22); turret.add(sight);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(.018, .028, .95, 6), edge);
    antenna.position.set(.57, 1.48, -.42); antenna.rotation.z = -.08; turret.add(antenna);
    const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(.06, 8, 6), lightMat);
    antennaTip.position.set(.53, 1.96, -.42); turret.add(antennaTip);
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(.24, .32, .58), main);
      cheek.position.set(side * .64, .73, .15); cheek.rotation.y = side * -.13; cheek.castShadow = true; turret.add(cheek);
    }
    group.add(turret);
    const badge = this.makeNameSprite(player.name, player.color);
    badge.position.set(0, 2.45, 0); badge.scale.set(4.2, .75, 1); group.add(badge);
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
      spec, body, group: visual.group, mainMaterial: visual.mainMaterial, turret: visual.turret,
      input: { moveX: 0, moveY: 0, aimX: 0, aimY: 0, fire: false }, yaw: Math.random() * Math.PI * 2, aimYaw: 0,
      cooldown: Math.random() * .3, health: spec.armor, maxHealth: spec.armor,
      alive: true, fireWasDown: false, hitFlash: 0
    };
    tank.aimYaw = tank.yaw;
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
    const clampAxis = value => THREE.MathUtils.clamp(Number(value) || 0, -1, 1);
    tank.input = {
      moveX: clampAxis(input?.moveX),
      moveY: clampAxis(input?.moveY),
      aimX: clampAxis(input?.aimX),
      aimY: clampAxis(input?.aimY),
      fire: Boolean(input?.fire)
    };
    if (Math.hypot(tank.input.aimX, tank.input.aimY) > .12) {
      tank.aimYaw = Math.atan2(tank.input.aimX, tank.input.aimY);
    }
    tank.lastInputAt = performance.now();
  }

  fire(tank) {
    const direction = new CANNON.Vec3(Math.sin(tank.aimYaw), 0, Math.cos(tank.aimYaw));
    const scale = tank.spec.scale;
    const start = new CANNON.Vec3(
      tank.body.position.x + direction.x * (2.38 * scale),
      tank.body.position.y + .48,
      tank.body.position.z + direction.z * (2.38 * scale)
    );
    const body = new CANNON.Body({ mass: .45, shape: new CANNON.Sphere(.24), linearDamping: 0, material: new CANNON.Material({ friction: 0, restitution: .2 }) });
    body.position.copy(start);
    body.velocity.set(direction.x * 42 + tank.body.velocity.x, 1.8, direction.z * 42 + tank.body.velocity.z);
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
        tank.input = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, fire: false };
      }
      tank.cooldown -= dt;
      const moveMagnitude = Math.min(1, Math.hypot(tank.input.moveX, tank.input.moveY));
      const moveActive = moveMagnitude > .08;
      if (moveActive) {
        const desiredYaw = Math.atan2(tank.input.moveX, tank.input.moveY);
        let yawDelta = desiredYaw - tank.yaw;
        yawDelta = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
        tank.yaw += yawDelta * (1 - Math.exp(-13 * dt));
      }
      tank.body.quaternion.setFromEuler(0, tank.yaw, 0);
      tank.body.aabbNeedsUpdate = true;
      const targetX = tank.input.moveX * tank.spec.speed;
      const targetZ = tank.input.moveY * tank.spec.speed;
      const response = Math.min(1, (moveActive ? 13.5 : 8.5) * dt);
      tank.body.velocity.x += (targetX - tank.body.velocity.x) * response;
      tank.body.velocity.z += (targetZ - tank.body.velocity.z) * response;
      tank.body.velocity.y = Math.max(-8, tank.body.velocity.y);
      if (tank.input.fire && tank.cooldown <= 0) {
        this.fire(tank);
        tank.cooldown = tank.spec.reload;
      }
      tank.group.rotation.y = tank.yaw;
      tank.turret.rotation.y = tank.aimYaw - tank.yaw;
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
    const desiredHeight = THREE.MathUtils.clamp(Math.max(fitForDepth, fitForWidth, 70) * this.cameraZoom * 1.14, 70, 260);
    const centerX = (minX + maxX) / 2;
    const centerZ = (minZ + maxZ) / 2;
    const smooth = 1 - Math.exp(-Math.max(0.001, delta) * 3.4);

    this.cameraTarget.x = THREE.MathUtils.lerp(this.cameraTarget.x, centerX, smooth);
    this.cameraTarget.z = THREE.MathUtils.lerp(this.cameraTarget.z, centerZ, smooth);
    this.cameraFitHeight = THREE.MathUtils.lerp(this.cameraFitHeight, desiredHeight, smooth);
    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, this.cameraTarget.x, smooth);
    this.camera.position.y = this.cameraFitHeight * .94;
    this.camera.position.z = this.cameraTarget.z + this.cameraFitHeight * .34;
    this.camera.lookAt(this.cameraTarget.x, 0, this.cameraTarget.z);
  }

  start() {
    this.running = true;
    const animate = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(animate);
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

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentNode === this.container) this.container.removeChild(this.renderer.domElement);
  }
}

class SpaceSurvival {
  constructor(container, players, toast, healthUpdate = () => {}, onGameOver = () => {}) {
    this.container = container;
    this.toast = toast;
    this.healthUpdate = healthUpdate;
    this.onGameOver = onGameOver;
    this.ships = new Map();
    this.asteroids = [];
    this.explosions = [];
    this.elapsed = 0;
    this.spawnClock = 0.45;
    this.finished = false;
    this.running = false;
    this.playerCount = 0;
    this.startedPlayers = players.length;
    this.clock = new THREE.Clock();
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#060a16');
    this.scene.fog = new THREE.FogExp2('#080d1b', 0.00125);
    this.camera = new THREE.PerspectiveCamera(57, 1, 0.1, 420);
    this.camera.position.set(0, 13, 31);
    this.camera.lookAt(0, 0, -29);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = false;
    this.container.innerHTML = '';
    this.container.append(this.renderer.domElement);

    this.buildSpaceEnvironment();
    this.buildAsteroidPoolGeometry();
    this.syncPlayers(players);
    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  buildSpaceEnvironment() {
    this.scene.add(new THREE.HemisphereLight('#c4ddff', '#12162b', 1.18));
    this.scene.add(new THREE.AmbientLight('#7185bd', 0.38));

    const key = new THREE.DirectionalLight('#d9e8ff', 1.8);
    key.position.set(-24, 34, 20);
    this.scene.add(key);
    const coolRim = new THREE.DirectionalLight('#5e9bff', 2.15);
    coolRim.position.set(22, 10, -42);
    this.scene.add(coolRim);
    const warmRim = new THREE.DirectionalLight('#ffbd8a', 0.72);
    warmRim.position.set(-30, -12, -60);
    this.scene.add(warmRim);

    // A few soft procedural nebula clouds provide depth without expensive post-processing.
    const nebulaCanvas = document.createElement('canvas');
    nebulaCanvas.width = 512; nebulaCanvas.height = 256;
    const nctx = nebulaCanvas.getContext('2d');
    const nebula = nctx.createLinearGradient(0, 0, 512, 256);
    nebula.addColorStop(0, '#090e25');
    nebula.addColorStop(.52, '#182044');
    nebula.addColorStop(1, '#0b1429');
    nctx.fillStyle = nebula; nctx.fillRect(0, 0, 512, 256);
    [
      [110, 115, 145, 'rgba(73,82,177,.30)'],
      [265, 70, 132, 'rgba(24,137,164,.19)'],
      [420, 170, 155, 'rgba(116,63,144,.20)'],
      [310, 205, 100, 'rgba(37,90,142,.15)']
    ].forEach(([x, y, radius, color]) => {
      const g = nctx.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
      nctx.fillStyle = g; nctx.fillRect(0, 0, 512, 256);
    });
    const nebulaTexture = new THREE.CanvasTexture(nebulaCanvas);
    nebulaTexture.colorSpace = THREE.SRGBColorSpace;
    const nebulaPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 155),
      new THREE.MeshBasicMaterial({ map: nebulaTexture, transparent: true, opacity: .56, depthWrite: false, side: THREE.DoubleSide })
    );
    nebulaPlane.position.set(0, 0, -174);
    this.scene.add(nebulaPlane);

    // One compact points draw call: a restrained starfield, not thousands of meshes.
    const starCount = 260;
    const starPositions = new Float32Array(starCount * 3);
    const starSizes = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      starPositions[i * 3] = (Math.random() - .5) * 250;
      starPositions[i * 3 + 1] = (Math.random() - .5) * 155;
      starPositions[i * 3 + 2] = -215 + Math.random() * 275;
      starSizes[i] = .45 + Math.random() * 1.1;
    }
    this.starGeometry = new THREE.BufferGeometry();
    this.starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starGeometry.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
    const starMaterial = new THREE.PointsMaterial({ color: '#d5e4ff', size: .72, sizeAttenuation: true, transparent: true, opacity: .82, depthWrite: false });
    this.stars = new THREE.Points(this.starGeometry, starMaterial);
    this.scene.add(this.stars);

    this.addDistantPlanet(-52, 24, -150, 13, '#3d4e8d', '#18233f');
    this.addDistantPlanet(61, -7, -192, 8, '#9d6e54', '#3d2635', true);
    this.addSpaceMarkers();

    const horizonRing = new THREE.Mesh(
      new THREE.TorusGeometry(85, .12, 4, 120),
      new THREE.MeshBasicMaterial({ color: '#28456c', transparent: true, opacity: .26 })
    );
    horizonRing.position.set(0, -62, -110);
    this.scene.add(horizonRing);
  }

  addDistantPlanet(x, y, z, radius, topColor, bottomColor, rings = false) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, topColor);
    gradient.addColorStop(.5, bottomColor);
    gradient.addColorStop(1, '#10182c');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 34; i++) {
      const yBand = Math.random() * 256;
      ctx.fillStyle = `rgba(205,220,255,${Math.random() * .08})`;
      ctx.fillRect(0, yBand, 512, 2 + Math.random() * 11);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 32, 22),
      new THREE.MeshStandardMaterial({ map: texture, roughness: .94, metalness: .02 })
    );
    planet.position.set(x, y, z);
    this.scene.add(planet);
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.08, 24, 18),
      new THREE.MeshBasicMaterial({ color: topColor, transparent: true, opacity: .085, side: THREE.BackSide, depthWrite: false })
    );
    atmosphere.position.copy(planet.position);
    this.scene.add(atmosphere);
    if (rings) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(radius * 1.28, radius * 1.82, 64),
        new THREE.MeshBasicMaterial({ color: '#b18a72', transparent: true, opacity: .38, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.position.copy(planet.position);
      ring.rotation.set(.95, .18, -.28);
      this.scene.add(ring);
    }
  }

  addSpaceMarkers() {
    const markerMaterial = new THREE.MeshBasicMaterial({ color: '#45628f', transparent: true, opacity: .24 });
    for (let i = 0; i < 4; i++) {
      const marker = new THREE.Mesh(new THREE.TorusGeometry(28 + i * 7, .045, 4, 120), markerMaterial);
      marker.position.set(0, 0, -88 - i * 20);
      marker.rotation.x = .06 * (i - 1.5);
      this.scene.add(marker);
    }
  }

  buildAsteroidPoolGeometry() {
    this.asteroidGeometries = [];
    for (let variant = 0; variant < 4; variant++) {
      const geometry = new THREE.IcosahedronGeometry(1, variant % 2 === 0 ? 2 : 1);
      const positions = geometry.attributes.position;
      const colors = [];
      const palette = [new THREE.Color('#424957'), new THREE.Color('#59606a'), new THREE.Color('#2d3545')];
      for (let i = 0; i < positions.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(positions, i);
        const noise = .78 + Math.random() * .42;
        v.multiplyScalar(noise);
        positions.setXYZ(i, v.x, v.y, v.z);
        const shade = palette[Math.floor(Math.random() * palette.length)];
        colors.push(shade.r, shade.g, shade.b);
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      this.asteroidGeometries.push(geometry);
    }
    this.asteroidMaterials = [
      new THREE.MeshStandardMaterial({ vertexColors: true, color: '#b6b9c3', roughness: .96, metalness: .08, flatShading: true }),
      new THREE.MeshStandardMaterial({ vertexColors: true, color: '#a9a6a0', roughness: .92, metalness: .12, flatShading: true }),
      new THREE.MeshStandardMaterial({ vertexColors: true, color: '#8993a4', roughness: .9, metalness: .16, flatShading: true })
    ];
    this.asteroidCrystalGeometry = new THREE.ConeGeometry(.19, .72, 5);
    this.asteroidCrystalMaterial = new THREE.MeshStandardMaterial({ color: '#69799f', emissive: '#172a5a', emissiveIntensity: .38, metalness: .34, roughness: .44 });
  }

  makeShip(player) {
    const group = new THREE.Group();
    const mainColor = new THREE.Color(player.color || '#5bd5ff');
    const main = new THREE.MeshStandardMaterial({ color: mainColor, metalness: .62, roughness: .32 });
    const trim = new THREE.MeshStandardMaterial({ color: '#d9e4f3', metalness: .76, roughness: .24 });
    const dark = new THREE.MeshStandardMaterial({ color: '#101927', metalness: .54, roughness: .52, side: THREE.DoubleSide });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#5ed7ef', emissive: '#0c526f', emissiveIntensity: .55, metalness: .38, roughness: .12, clearcoat: .85, transparent: true, opacity: .94 });
    const glow = new THREE.MeshBasicMaterial({ color: mainColor, transparent: true, opacity: .68, side: THREE.DoubleSide, depthWrite: false });
    const engineGlow = new THREE.MeshBasicMaterial({ color: '#7bdfff', transparent: true, opacity: .72, side: THREE.DoubleSide, depthWrite: false });

    // The ship is built in the same XY flight plane as the controller input.
    // Nose points toward -Y, so rotation.z can visibly follow the travel direction.
    const shape = new THREE.Shape();
    shape.moveTo(0, -1.82);
    shape.lineTo(.34, -.46); shape.lineTo(1.82, .77); shape.lineTo(2.12, 1.22);
    shape.lineTo(1.67, 1.54); shape.lineTo(.48, .96); shape.lineTo(.36, 1.58);
    shape.lineTo(-.36, 1.58); shape.lineTo(-.48, .96); shape.lineTo(-1.67, 1.54);
    shape.lineTo(-2.12, 1.22); shape.lineTo(-1.82, .77); shape.lineTo(-.34, -.46);
    shape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: .16, bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: .045, bevelThickness: .04 });
    const wings = new THREE.Mesh(wingGeo, main);
    wings.position.z = -.06; wings.castShadow = false; group.add(wings);

    const innerShape = new THREE.Shape();
    innerShape.moveTo(0, -1.22); innerShape.lineTo(.25, -.35); innerShape.lineTo(1.57, .96);
    innerShape.lineTo(.52, .7); innerShape.lineTo(.28, 1.34); innerShape.lineTo(-.28, 1.34);
    innerShape.lineTo(-.52, .7); innerShape.lineTo(-1.57, .96); innerShape.lineTo(-.25, -.35); innerShape.closePath();
    const panelGeo = new THREE.ShapeGeometry(innerShape, 1);
    const wingPanels = new THREE.Mesh(panelGeo, dark);
    wingPanels.position.z = .105; group.add(wingPanels);

    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(.53, .08, 3.25, 9, 1), main);
    fuselage.position.set(0, .08, .08);
    fuselage.castShadow = false;
    group.add(fuselage);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(.24, .78, 9), trim);
    nose.rotation.z = Math.PI;
    nose.position.set(0, -1.82, .08);
    group.add(nose);

    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(.42, 16, 12), glass);
    cockpit.scale.set(.78, 1.32, .48);
    cockpit.position.set(0, -.48, .38);
    group.add(cockpit);
    const cockpitRim = new THREE.Mesh(new THREE.TorusGeometry(.34, .045, 7, 16), trim);
    cockpitRim.scale.set(.8, 1.18, 1);
    cockpitRim.position.copy(cockpit.position);
    cockpitRim.position.z += .035;
    group.add(cockpitRim);

    for (const side of [-1, 1]) {
      const enginePod = new THREE.Mesh(new THREE.CylinderGeometry(.24, .17, .95, 10), dark);
      enginePod.position.set(side * .92, .72, .035);
      group.add(enginePod);
      const engineRing = new THREE.Mesh(new THREE.TorusGeometry(.19, .045, 7, 14), trim);
      engineRing.rotation.x = Math.PI / 2;
      engineRing.position.set(side * .92, 1.18, .035);
      group.add(engineRing);
      const plume = new THREE.Mesh(new THREE.ConeGeometry(.13, .9, 8), engineGlow);
      plume.position.set(side * .92, 1.56, .035);
      group.add(plume);
      const wingTip = new THREE.Mesh(new THREE.BoxGeometry(.12, .54, .08), trim);
      wingTip.position.set(side * 1.77, .96, .055);
      wingTip.rotation.z = side * -.22;
      group.add(wingTip);
      const wingLight = new THREE.Mesh(new THREE.SphereGeometry(.105, 9, 7), new THREE.MeshBasicMaterial({ color: side < 0 ? '#ff6678' : '#66dbff' }));
      wingLight.position.set(side * 1.84, .7, .12);
      group.add(wingLight);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(.075, 1.12, .055), trim);
      strut.position.set(side * .94, .72, .16);
      strut.rotation.z = side * -.36;
      group.add(strut);
    }

    const centerSpine = new THREE.Mesh(new THREE.BoxGeometry(.11, 1.16, .07), trim);
    centerSpine.position.set(0, .63, .19); group.add(centerSpine);
    const dorsalFin = new THREE.Mesh(new THREE.BoxGeometry(.17, .44, .20), main);
    dorsalFin.position.set(0, .24, .25); dorsalFin.rotation.x = -.16; group.add(dorsalFin);
    const belly = new THREE.Mesh(new THREE.BoxGeometry(.54, 1.25, .13), dark);
    belly.position.set(0, .38, -.29); group.add(belly);

    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.08, .025, 5, 40), glow);
    halo.position.set(0, -.26, -.26);
    group.add(halo);
    const nameTag = this.makePilotSprite(player.name, player.color);
    nameTag.position.set(0, 1.12, .8);
    nameTag.scale.set(4.2, .78, 1);
    group.add(nameTag);
    this.scene.add(group);
    return { group, main, plumeMaterials: [engineGlow], halo };
  }

  makePilotSprite(name, color) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(7,12,25,.78)';
    ctx.beginPath(); ctx.roundRect(8, 9, 496, 78, 12); ctx.fill();
    ctx.fillStyle = color; ctx.fillRect(20, 24, 7, 48);
    ctx.fillStyle = '#eef5ff'; ctx.font = 'bold 35px Arial';
    ctx.fillText(String(name).toUpperCase().slice(0, 16), 43, 61);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    return sprite;
  }

  addPlayer(player) {
    if (this.ships.has(player.id)) return;
    const visual = this.makeShip(player);
    let spawnX = 0;
    let spawnY = 0;
    for (let attempt = 0; attempt < 24; attempt++) {
      spawnX = (Math.random() - .5) * 31;
      spawnY = (Math.random() - .5) * 17;
      const spaced = [...this.ships.values()].every(other => !other.alive || Math.hypot(other.x - spawnX, other.y - spawnY) > 4.8);
      if (spaced) break;
    }
    const ship = {
      id: player.id,
      name: player.name,
      color: player.color,
      group: visual.group,
      mainMaterial: visual.main,
      plumeMaterials: visual.plumeMaterials,
      halo: visual.halo,
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      input: { moveX: 0, moveY: 0, aimX: 0, aimY: 0 },
      alive: true,
      survival: 0,
      boostPulse: 0,
      lastInputAt: performance.now()
    };
    visual.group.position.set(ship.x, ship.y, 0);
    this.ships.set(player.id, ship);
    this.playerCount = [...this.ships.values()].filter(item => item.alive).length;
    this.toast(`${player.name.toUpperCase()} ENTERED THE FLIGHT ZONE`);
  }

  syncPlayers(players) {
    const ids = new Set(players.map(player => player.id));
    [...this.ships.keys()].forEach(id => { if (!ids.has(id)) this.removePlayer(id); });
    players.forEach(player => this.addPlayer(player));
    this.startedPlayers = Math.max(this.startedPlayers, this.ships.size);
  }

  removePlayer(id) {
    const ship = this.ships.get(id);
    if (!ship || !ship.alive) return;
    ship.alive = false;
    ship.group.visible = false;
    this.playerCount = [...this.ships.values()].filter(item => item.alive).length;
    this.healthUpdate(ship.id, 0, false);
    this.checkLastPilot();
  }

  setInput(id, input) {
    const ship = this.ships.get(id);
    if (!ship || !ship.alive || this.finished) return;
    const axis = value => THREE.MathUtils.clamp(Number(value) || 0, -1, 1);
    ship.input = {
      moveX: axis(input?.moveX),
      moveY: axis(input?.moveY),
      aimX: axis(input?.aimX),
      aimY: axis(input?.aimY)
    };
    ship.lastInputAt = performance.now();
  }

  spawnAsteroid() {
    if (this.asteroids.length >= 27) return;
    const variant = Math.floor(Math.random() * this.asteroidGeometries.length);
    const material = this.asteroidMaterials[Math.floor(Math.random() * this.asteroidMaterials.length)];
    const mesh = new THREE.Mesh(this.asteroidGeometries[variant], material);
    const radius = .95 + Math.random() * 1.35;
    mesh.scale.set(radius * (0.78 + Math.random() * .34), radius * (0.72 + Math.random() * .38), radius * (0.8 + Math.random() * .38));
    mesh.position.set((Math.random() - .5) * 55, (Math.random() - .5) * 34, -118 - Math.random() * 25);
    mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    this.scene.add(mesh);

    // Rare mineral seams add readable silhouettes but avoid expensive particle effects.
    if (Math.random() < .28) {
      const crystal = new THREE.Mesh(this.asteroidCrystalGeometry, this.asteroidCrystalMaterial);
      crystal.position.set(.28, radius * .62, -.18);
      crystal.rotation.set(.3, .4, .7);
      mesh.add(crystal);
    }

    this.asteroids.push({
      mesh,
      radius: radius * .95,
      vx: (Math.random() - .5) * 3.4,
      vy: (Math.random() - .5) * 2.3,
      speed: 15.5 + Math.min(11, this.elapsed * .075) + Math.random() * 4.2,
      spinX: (Math.random() - .5) * 1.1,
      spinY: (Math.random() - .5) * 1.2,
      spinZ: (Math.random() - .5) * .8,
      dead: false
    });
  }

  explode(ship) {
    const count = 24;
    const positions = new Float32Array(count * 3);
    const velocities = [];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = ship.x;
      positions[i * 3 + 1] = ship.y;
      positions[i * 3 + 2] = 0;
      const direction = new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize();
      velocities.push(direction.multiplyScalar(5 + Math.random() * 10));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({ color: ship.color, size: .72, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
    const points = new THREE.Points(geometry, material);
    this.scene.add(points);
    this.explosions.push({ points, velocities, age: 0 });
  }

  eliminate(ship, asteroid) {
    if (!ship.alive) return;
    ship.alive = false;
    ship.group.visible = false;
    this.explode(ship);
    this.healthUpdate(ship.id, 0, false);
    this.toast(`${ship.name.toUpperCase()} / HULL BREACH`);
    asteroid.dead = true;
    this.checkLastPilot();
  }

  checkLastPilot() {
    if (this.finished) return;
    const survivors = [...this.ships.values()].filter(ship => ship.alive);
    this.playerCount = survivors.length;
    const countNode = $('#gamePlayerCount');
    if (countNode) countNode.textContent = String(survivors.length).padStart(2, '0');
    if (survivors.length <= 1 && this.startedPlayers > 1) {
      this.finished = true;
      this.onGameOver(survivors[0] ? { id: survivors[0].id, name: survivors[0].name } : null);
    } else if (survivors.length === 0 && this.startedPlayers <= 1) {
      this.finished = true;
      this.onGameOver(null);
    }
  }

  updateShips(dt) {
    const maxX = 23.2;
    const maxY = 13.1;
    for (const ship of this.ships.values()) {
      if (!ship.alive) continue;
      if (performance.now() - ship.lastInputAt > 450) {
        ship.input = { moveX: 0, moveY: 0, aimX: 0, aimY: 0 };
      }
      ship.survival += dt;
      ship.boostPulse = Math.max(0, ship.boostPulse - dt * 2.5);

      const flightX = ship.input.moveX * 11.5;
      const flightY = -ship.input.moveY * 8.5;
      const boostX = ship.input.aimX * 14.5;
      const boostY = -ship.input.aimY * 11.0;
      const targetVX = THREE.MathUtils.clamp(flightX + boostX, -23, 23);
      const targetVY = THREE.MathUtils.clamp(flightY + boostY, -17, 17);
      const response = 1 - Math.exp(-5.9 * dt);
      ship.vx = THREE.MathUtils.lerp(ship.vx, targetVX, response);
      ship.vy = THREE.MathUtils.lerp(ship.vy, targetVY, response);
      ship.x = THREE.MathUtils.clamp(ship.x + ship.vx * dt, -maxX, maxX);
      ship.y = THREE.MathUtils.clamp(ship.y + ship.vy * dt, -maxY, maxY);
      if (Math.abs(ship.x) >= maxX - .1) ship.vx *= -.16;
      if (Math.abs(ship.y) >= maxY - .1) ship.vy *= -.16;
      ship.group.position.set(ship.x, ship.y, 0);
      if (Math.hypot(ship.vx, ship.vy) > .55) {
        const targetHeading = Math.atan2(ship.vx, -ship.vy);
        const angleDelta = Math.atan2(Math.sin(targetHeading - ship.group.rotation.z), Math.cos(targetHeading - ship.group.rotation.z));
        ship.group.rotation.z += angleDelta * (1 - Math.exp(-8 * dt));
      }
      ship.group.rotation.x = THREE.MathUtils.lerp(ship.group.rotation.x, -ship.vy * .009, 1 - Math.exp(-5 * dt));
      ship.group.rotation.y = THREE.MathUtils.lerp(ship.group.rotation.y, ship.vx * .009, 1 - Math.exp(-5 * dt));
      const boostMagnitude = Math.min(1, Math.hypot(ship.input.aimX, ship.input.aimY));
      ship.plumeMaterials[0].opacity = .52 + boostMagnitude * .42;
      ship.group.scale.setScalar(1 + boostMagnitude * .035);
      ship.halo.material.opacity = .24 + boostMagnitude * .5;
    }
  }

  updateAsteroids(dt) {
    if (this.asteroids.length < 27) {
      this.spawnClock -= dt;
      if (this.spawnClock <= 0) {
        this.spawnAsteroid();
        this.spawnClock = Math.max(.43, 1.08 - this.elapsed * .0038) * (.72 + Math.random() * .56);
      }
    }

    for (const asteroid of this.asteroids) {
      if (this.finished) break;
      if (asteroid.dead) continue;
      const mesh = asteroid.mesh;
      mesh.position.x += asteroid.vx * dt;
      mesh.position.y += asteroid.vy * dt;
      mesh.position.z += asteroid.speed * dt;
      mesh.rotation.x += asteroid.spinX * dt;
      mesh.rotation.y += asteroid.spinY * dt;
      mesh.rotation.z += asteroid.spinZ * dt;

      for (const ship of this.ships.values()) {
        if (this.finished) break;
        if (!ship.alive) continue;
        if (mesh.position.z > -6 && mesh.position.z < 6) {
          const dx = mesh.position.x - ship.x;
          const dy = mesh.position.y - ship.y;
          const dz = mesh.position.z;
          if (dx * dx + dy * dy + dz * dz < (asteroid.radius + 1.12) ** 2) {
            this.eliminate(ship, asteroid);
            break;
          }
        }
      }
      if (mesh.position.z > 26 || Math.abs(mesh.position.x) > 65 || Math.abs(mesh.position.y) > 42) asteroid.dead = true;
    }
    const active = [];
    for (const asteroid of this.asteroids) {
      if (asteroid.dead) this.scene.remove(asteroid.mesh);
      else active.push(asteroid);
    }
    this.asteroids = active;
  }

  updateExplosions(dt) {
    const survivors = [];
    for (const effect of this.explosions) {
      effect.age += dt;
      const positions = effect.points.geometry.attributes.position;
      for (let i = 0; i < effect.velocities.length; i++) {
        const velocity = effect.velocities[i];
        positions.array[i * 3] += velocity.x * dt;
        positions.array[i * 3 + 1] += velocity.y * dt;
        positions.array[i * 3 + 2] += velocity.z * dt;
        velocity.multiplyScalar(Math.max(.1, 1 - dt * 1.65));
      }
      positions.needsUpdate = true;
      effect.points.material.opacity = Math.max(0, 1 - effect.age / .85);
      if (effect.age > .85) {
        this.scene.remove(effect.points);
        effect.points.geometry.dispose();
        effect.points.material.dispose();
      } else survivors.push(effect);
    }
    this.explosions = survivors;
  }

  updateCamera(dt) {
    const active = [...this.ships.values()].filter(ship => ship.alive);
    if (!active.length) return;
    const xs = active.map(ship => ship.x);
    const ys = active.map(ship => ship.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) * .5;
    const cy = (Math.min(...ys) + Math.max(...ys)) * .5;
    const spreadX = Math.max(12, Math.max(...xs) - Math.min(...xs));
    const spreadY = Math.max(7, Math.max(...ys) - Math.min(...ys));
    const distance = THREE.MathUtils.clamp(41 + spreadX * .28 + spreadY * .38, 42, 60);
    const targetDepth = -31;
    const smooth = 1 - Math.exp(-2.5 * dt);
    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, cx * .28, smooth);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, 13.5 + cy * .22 + spreadY * .12, smooth);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, targetDepth + distance, smooth);
    this.camera.lookAt(cx * .35, cy * .35, targetDepth);
  }

  update(delta) {
    const dt = Math.min(delta, .045);
    if (!this.finished) {
      this.elapsed += dt;
      this.updateShips(dt);
      this.updateAsteroids(dt);
      this.updateCamera(dt);
    }
    // Move the same small point cloud slowly past the camera for a sense of forward travel.
    const starPositions = this.starGeometry.attributes.position;
    for (let i = 0; i < starPositions.count; i++) {
      let z = starPositions.getZ(i) + dt * (this.finished ? .6 : 2.1);
      if (z > 48) z = -220;
      starPositions.setZ(i, z);
    }
    starPositions.needsUpdate = true;
    this.updateExplosions(dt);
  }

  start() {
    if (this.running) return;
    this.running = true;
    const animate = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(animate);
      this.update(this.clock.getDelta());
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  finish() {
    this.finished = true;
  }

  resize() {
    if (!this.renderer) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    this.scene?.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      const list = Array.isArray(object.material) ? object.material : (object.material ? [object.material] : []);
      list.forEach(material => {
        materials.add(material);
        Object.values(material).forEach(value => { if (value?.isTexture) textures.add(value); });
      });
    });
    geometries.forEach(geometry => geometry.dispose());
    textures.forEach(texture => texture.dispose());
    materials.forEach(material => material.dispose());
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentNode === this.container) this.container.removeChild(this.renderer.domElement);
  }
}

class UFOCowAbduction {
  constructor(container, players, toast, healthUpdate = () => {}, onGameOver = () => {}) {
    this.container = container;
    this.toast = toast;
    this.healthUpdate = healthUpdate;
    this.onGameOver = onGameOver;
    this.players = new Map();
    this.cows = [];
    this.elapsed = 0;
    this.duration = 75;
    this.spawnClock = .55;
    this.finished = false;
    this.running = false;
    this.playerCount = players.length;
    this.maxPlayers = Math.max(1, players.length);
    this.clock = new THREE.Clock();
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#a3b4ad');
    this.scene.fog = new THREE.FogExp2('#9cad9f', .0085);
    this.camera = new THREE.PerspectiveCamera(47, 1, .1, 230);
    this.camera.position.set(0, 36, 39);
    this.camera.lookAt(0, 0, 0);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.55));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = false;
    this.container.innerHTML = '';
    this.container.append(this.renderer.domElement);
    this.lastScoreboardAt = 0;
    this.lastStatusAt = 0;
    this.buildPasture();
    this.buildSharedCowGeometry();
    this.buildSharedUfoGeometry();
    this.syncPlayers(players);
    for (let i = 0; i < Math.min(3, players.length + 1); i++) this.spawnCow();
    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  buildPasture() {
    this.scene.add(new THREE.HemisphereLight('#eef5eb', '#465442', 1.65));
    this.scene.add(new THREE.AmbientLight('#d2dcc8', .42));
    const sun = new THREE.DirectionalLight('#ffe4bd', 2.25);
    sun.position.set(-24, 38, 18);
    this.scene.add(sun);
    const coolFill = new THREE.DirectionalLight('#a5d7e2', .72);
    coolFill.position.set(25, 18, -30);
    this.scene.add(coolFill);

    const grassCanvas = document.createElement('canvas');
    grassCanvas.width = 512; grassCanvas.height = 512;
    const ctx = grassCanvas.getContext('2d');
    const grass = ctx.createLinearGradient(0, 0, 512, 512);
    grass.addColorStop(0, '#536d48'); grass.addColorStop(.5, '#71865a'); grass.addColorStop(1, '#506a49');
    ctx.fillStyle = grass; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4600; i++) {
      const x = Math.random() * 512, y = Math.random() * 512;
      const shade = Math.random() > .5 ? 'rgba(210,218,142,.12)' : 'rgba(23,49,35,.14)';
      ctx.fillStyle = shade; ctx.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 2);
    }
    for (let row = 0; row < 8; row++) {
      ctx.fillStyle = row % 2 ? 'rgba(30,52,35,.035)' : 'rgba(223,220,159,.045)';
      ctx.fillRect(0, row * 64, 512, 32);
    }
    const grassTexture = new THREE.CanvasTexture(grassCanvas);
    grassTexture.colorSpace = THREE.SRGBColorSpace;
    grassTexture.wrapS = grassTexture.wrapT = THREE.RepeatWrapping;
    grassTexture.repeat.set(3, 2);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(76, 52), new THREE.MeshStandardMaterial({ map: grassTexture, color: '#c3d0a9', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -.12;
    this.scene.add(ground);

    const edgeMaterial = new THREE.MeshStandardMaterial({ color: '#354d3d', roughness: .95 });
    const fencePost = new THREE.BoxGeometry(.24, 1.5, .24);
    const addFence = (x, z, horizontal, count) => {
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const post = new THREE.Mesh(fencePost, edgeMaterial);
        post.position.set(horizontal ? x + (t - .5) * 68 : x, .7, horizontal ? z : z + (t - .5) * 42);
        this.scene.add(post);
      }
      for (const y of [.47, 1.02]) {
        const rail = new THREE.Mesh(horizontal ? new THREE.BoxGeometry(68, .16, .16) : new THREE.BoxGeometry(.16, .16, 42), edgeMaterial);
        rail.position.set(x, y, z);
        this.scene.add(rail);
      }
    };
    addFence(0, -21.2, true, 30); addFence(0, 21.2, true, 30);
    addFence(-34.1, 0, false, 18); addFence(34.1, 0, false, 18);

    // Distant rolling hills provide a soft horizon without a heavy environment map.
    const hillMaterial = new THREE.MeshStandardMaterial({ color: '#72866a', roughness: 1, flatShading: true });
    for (let i = 0; i < 9; i++) {
      const hill = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), hillMaterial);
      hill.scale.set(7 + Math.random() * 7, 2.5 + Math.random() * 3, 4 + Math.random() * 3);
      hill.position.set(-43 + i * 11, -1.7, -31 - Math.random() * 3);
      this.scene.add(hill);
    }

    this.buildBarn();
    this.buildTrees();
    this.buildPastureProps();
    const horizon = new THREE.Mesh(new THREE.PlaneGeometry(150, 40), new THREE.MeshBasicMaterial({ color: '#aab9a8', transparent: true, opacity: .24, depthWrite: false }));
    horizon.position.set(0, 7, -35);
    this.scene.add(horizon);
  }

  buildBarn() {
    const barn = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#765448', roughness: .92, flatShading: true });
    const trim = new THREE.MeshStandardMaterial({ color: '#d0b995', roughness: .9 });
    const roof = new THREE.MeshStandardMaterial({ color: '#343c41', roughness: .78, metalness: .08 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(8.2, 5.5, 6.2), wood);
    body.position.y = 2.75; barn.add(body);
    const roofA = new THREE.Mesh(new THREE.BoxGeometry(4.65, .32, 7), roof);
    roofA.position.set(-2.0, 5.75, 0); roofA.rotation.z = -.55; barn.add(roofA);
    const roofB = new THREE.Mesh(new THREE.BoxGeometry(4.65, .32, 7), roof);
    roofB.position.set(2.0, 5.75, 0); roofB.rotation.z = .55; barn.add(roofB);
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.3, 3.5, .12), trim);
    door.position.set(0, 1.75, 3.12); barn.add(door);
    const doorSplit = new THREE.Mesh(new THREE.BoxGeometry(.11, 3.45, .05), wood);
    doorSplit.position.set(0, 1.75, 3.2); barn.add(doorSplit);
    for (const x of [-3.4, 3.4]) {
      const windowMesh = new THREE.Mesh(new THREE.BoxGeometry(.8, .75, .1), trim);
      windowMesh.position.set(x, 3.9, 3.14); barn.add(windowMesh);
    }
    barn.position.set(-27, 0, -13.5);
    this.scene.add(barn);
    const silo = new THREE.Group();
    const siloBody = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.15, 6.8, 16), new THREE.MeshStandardMaterial({ color: '#9ba6a0', metalness: .38, roughness: .58 }));
    siloBody.position.y = 3.4; silo.add(siloBody);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.18, 1.7, 16), new THREE.MeshStandardMaterial({ color: '#6a7673', metalness: .42, roughness: .52 }));
    cap.position.y = 7.6; silo.add(cap);
    silo.position.set(-20.5, 0, -14.3); this.scene.add(silo);
  }

  buildTrees() {
    const trunkGeo = new THREE.CylinderGeometry(.22, .34, 2.8, 7);
    const leafGeo = new THREE.IcosahedronGeometry(1, 1);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#584d3b', roughness: 1 });
    const leaves = [
      new THREE.MeshStandardMaterial({ color: '#3c5a46', roughness: 1, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: '#55734d', roughness: 1, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: '#6b8055', roughness: 1, flatShading: true })
    ];
    for (let i = 0; i < 13; i++) {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat); trunk.position.y = 1.4; tree.add(trunk);
      for (let j = 0; j < 3; j++) {
        const crown = new THREE.Mesh(leafGeo, leaves[(i + j) % leaves.length]);
        crown.scale.set(1.45 - j * .12, 1.45, 1.35 - j * .08);
        crown.position.set((j - 1) * .35, 2.8 + j * .85, (j % 2) * .26);
        tree.add(crown);
      }
      tree.position.set(-34 + Math.random() * 68, 0, -19 + Math.random() * 38);
      if (Math.abs(tree.position.x) < 23 && Math.abs(tree.position.z) < 13) tree.position.z = tree.position.z < 0 ? -18.6 : 18.6;
      tree.scale.setScalar(.8 + Math.random() * .6);
      this.scene.add(tree);
    }
  }

  buildPastureProps() {
    const hayMat = new THREE.MeshStandardMaterial({ color: '#c7a35d', roughness: 1, flatShading: true });
    const hayGeo = new THREE.CylinderGeometry(.72, .72, 1.5, 10);
    for (let i = 0; i < 7; i++) {
      const bale = new THREE.Mesh(hayGeo, hayMat);
      bale.rotation.z = Math.PI / 2;
      bale.position.set(-17 + Math.random() * 34, .72, -14 + Math.random() * 28);
      this.scene.add(bale);
    }
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#7b8876', roughness: 1, flatShading: true });
    for (let i = 0; i < 16; i++) {
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(.28 + Math.random() * .45, 0), stoneMat);
      stone.position.set(-31 + Math.random() * 62, .16, -18 + Math.random() * 36);
      stone.rotation.set(Math.random(), Math.random(), Math.random());
      this.scene.add(stone);
    }
  }

  buildSharedCowGeometry() {
    this.cowGeo = {
      body: new THREE.SphereGeometry(1, 14, 10),
      head: new THREE.SphereGeometry(.52, 12, 9),
      spot: new THREE.SphereGeometry(1, 10, 8),
      leg: new THREE.CylinderGeometry(.105, .14, .76, 7),
      horn: new THREE.ConeGeometry(.09, .33, 6),
      ear: new THREE.SphereGeometry(.24, 8, 6),
      muzzle: new THREE.SphereGeometry(.28, 9, 7),
      tail: new THREE.CylinderGeometry(.035, .06, .8, 5),
      eye: new THREE.SphereGeometry(.055, 7, 6),
      hoof: new THREE.BoxGeometry(.22, .15, .22)
    };
    this.cowMat = {
      white: new THREE.MeshStandardMaterial({ color: '#eee9d8', roughness: .9, flatShading: true }),
      black: new THREE.MeshStandardMaterial({ color: '#252b2b', roughness: .94, flatShading: true }),
      pink: new THREE.MeshStandardMaterial({ color: '#ba7770', roughness: .9 }),
      hoof: new THREE.MeshStandardMaterial({ color: '#343a37', roughness: .92 }),
      horn: new THREE.MeshStandardMaterial({ color: '#d4c8a7', roughness: .88 }),
      eye: new THREE.MeshBasicMaterial({ color: '#151b19' })
    };
  }

  buildSharedUfoGeometry() {
    this.ufoGeo = {
      disc: new THREE.CylinderGeometry(1.18, 1.52, .38, 28),
      dome: new THREE.SphereGeometry(1, 20, 14),
      ring: new THREE.TorusGeometry(1.36, .085, 7, 48),
      window: new THREE.SphereGeometry(.105, 8, 6),
      emitter: new THREE.SphereGeometry(.28, 12, 8),
      beam: new THREE.CylinderGeometry(.18, 2.9, 8.55, 24, 1, true),
      groundRing: new THREE.TorusGeometry(1, .06, 5, 48)
    };
    this.ufoMetal = new THREE.MeshStandardMaterial({ color: '#c4d0d1', metalness: .78, roughness: .27 });
    this.ufoDark = new THREE.MeshStandardMaterial({ color: '#35444a', metalness: .62, roughness: .38 });
  }

  makeCow(id, size = .88 + Math.random() * .24) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.cowGeo.body, this.cowMat.white);
    body.scale.set(1.12, .72, .62); body.position.set(0, 1.02, 0); group.add(body);
    const spots = [
      [-.38, 1.48, .46, .32, .105], [.34, 1.42, .49, .25, .11], [.42, .88, -.48, .27, .28]
    ];
    spots.forEach(([x, y, z, sx, sz]) => {
      const spot = new THREE.Mesh(this.cowGeo.spot, this.cowMat.black);
      spot.position.set(x, y, z); spot.scale.set(sx, .27, sz); group.add(spot);
    });
    const head = new THREE.Mesh(this.cowGeo.head, this.cowMat.white);
    head.position.set(.92, 1.28, 0); head.scale.set(1, 1, .9); group.add(head);
    const muzzle = new THREE.Mesh(this.cowGeo.muzzle, this.cowMat.pink);
    muzzle.position.set(1.32, 1.12, 0); muzzle.scale.set(1, .65, 1.08); group.add(muzzle);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(this.cowGeo.ear, this.cowMat.black);
      ear.scale.set(1.15, .42, .65); ear.position.set(.87, 1.58, side * .39); ear.rotation.x = side * .16; group.add(ear);
      const horn = new THREE.Mesh(this.cowGeo.horn, this.cowMat.horn);
      horn.position.set(.7, 1.77, side * .21); horn.rotation.z = -.28; horn.rotation.x = side * -.28; group.add(horn);
      const eye = new THREE.Mesh(this.cowGeo.eye, this.cowMat.eye);
      eye.position.set(1.12, 1.42, side * .36); group.add(eye);
    }
    const legs = [];
    for (const x of [-.68, .62]) {
      for (const z of [-.36, .36]) {
        const pivot = new THREE.Group();
        pivot.position.set(x, .67, z);
        const leg = new THREE.Mesh(this.cowGeo.leg, this.cowMat.white);
        leg.position.y = -.3; pivot.add(leg);
        const hoof = new THREE.Mesh(this.cowGeo.hoof, this.cowMat.hoof);
        hoof.position.set(.015, -.65, 0); pivot.add(hoof);
        group.add(pivot); legs.push(pivot);
      }
    }
    const tailPivot = new THREE.Group(); tailPivot.position.set(-1.05, 1.26, 0);
    const tail = new THREE.Mesh(this.cowGeo.tail, this.cowMat.white); tail.position.set(-.22, -.34, 0); tail.rotation.z = -.55; tailPivot.add(tail);
    const tuft = new THREE.Mesh(this.cowGeo.spot, this.cowMat.black); tuft.scale.set(.1, .2, .1); tuft.position.set(-.48, -.7, 0); tailPivot.add(tuft); group.add(tailPivot);
    group.scale.setScalar(size);
    this.scene.add(group);
    return { id, group, legs, tailPivot, size, lift: 0, vx: 0, vz: 0, lastPullerId: null, gait: Math.random() * 8, captured: false };
  }

  makeUfo(player) {
    const group = new THREE.Group();
    const color = new THREE.Color(player.color);
    const accent = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .32, metalness: .62, roughness: .28 });
    const glow = new THREE.MeshBasicMaterial({ color });
    const domeMat = new THREE.MeshPhysicalMaterial({ color: '#99bec5', metalness: .2, roughness: .13, transmission: .16, transparent: true, opacity: .9 });
    const disc = new THREE.Mesh(this.ufoGeo.disc, this.ufoMetal); disc.position.y = 0; group.add(disc);
    const dome = new THREE.Mesh(this.ufoGeo.dome, domeMat); dome.scale.set(.82, .48, .82); dome.position.y = .29; group.add(dome);
    const rim = new THREE.Mesh(this.ufoGeo.ring, accent); rim.rotation.x = Math.PI / 2; rim.position.y = -.06; group.add(rim);
    const emitter = new THREE.Mesh(this.ufoGeo.emitter, glow); emitter.position.set(0, -.28, 0); emitter.scale.set(1, .48, 1); group.add(emitter);
    const windows = [];
    for (let i = 0; i < 8; i++) {
      const angle = i / 8 * Math.PI * 2;
      const win = new THREE.Mesh(this.ufoGeo.window, glow);
      win.position.set(Math.cos(angle) * 1.26, -.06, Math.sin(angle) * 1.26);
      windows.push(win); group.add(win);
    }
    const beamMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .13, side: THREE.DoubleSide, depthWrite: false });
    const beam = new THREE.Mesh(this.ufoGeo.beam, beamMaterial);
    beam.scale.set(3.0, 1, 3.0); beam.position.y = -4.36; beam.visible = false; group.add(beam);
    const groundRing = new THREE.Mesh(this.ufoGeo.groundRing, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .45, depthWrite: false }));
    groundRing.rotation.x = Math.PI / 2; groundRing.position.y = -8.72; groundRing.visible = false; group.add(groundRing);
    const nameTag = this.makeCowPilotLabel(player.name, player.color);
    nameTag.position.set(0, 1.45, .1); nameTag.scale.set(3.8, .66, 1); group.add(nameTag);
    this.scene.add(group);
    return { group, beam, beamMaterial, groundRing, windows, accent, color: player.color };
  }

  makeCowPilotLabel(name, color) {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 90;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(14,22,20,.78)'; ctx.beginPath(); ctx.roundRect(5, 6, 502, 78, 12); ctx.fill();
    ctx.fillStyle = color; ctx.fillRect(18, 20, 8, 50);
    ctx.fillStyle = '#f2f1e7'; ctx.font = 'bold 34px Arial';
    ctx.fillText(String(name).toUpperCase().slice(0, 16), 43, 58);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  }

  spawnCow() {
    if (this.cows.length >= 13) return;
    const direction = Math.random() < .5 ? 1 : -1;
    const size = .78 + Math.random() * .34;
    const cow = this.makeCow(`cow-${Math.random().toString(36).slice(2, 9)}`, size);
    cow.x = direction > 0 ? -39 : 39;
    cow.z = -15 + Math.random() * 30;
    cow.direction = direction;
    cow.vx = direction * (4.0 + Math.random() * 3.2);
    cow.vz = (Math.random() - .5) * .38;
    cow.group.position.set(cow.x, 0, cow.z);
    cow.group.rotation.y = direction > 0 ? 0 : Math.PI;
    this.cows.push(cow);
  }

  addPlayer(player) {
    if (this.players.has(player.id)) return;
    const visual = this.makeUfo(player);
    const index = this.players.size;
    const angle = index / Math.max(1, this.maxPlayers) * Math.PI * 2;
    const x = Math.cos(angle) * (9 + (index % 2) * 2.8);
    const z = Math.sin(angle) * (7 + (index % 2) * 2.3);
    const pilot = {
      id: player.id, name: player.name, color: player.color,
      group: visual.group, beam: visual.beam, beamMaterial: visual.beamMaterial,
      groundRing: visual.groundRing, windows: visual.windows,
      x, z, battery: 100, charge: 0, score: 0, cows: 0,
      input: { moveX: 0, moveY: 0, fire: false },
      lastInputAt: performance.now(), statusClock: 0, active: true, beamLocked: false
    };
    visual.group.position.set(x, 8.8, z);
    this.players.set(player.id, pilot);
    this.playerCount = this.players.size;
    this.healthUpdate(pilot.id, pilot.battery, true, 0, 0);
  }

  syncPlayers(players) {
    const ids = new Set(players.map(player => player.id));
    [...this.players.keys()].forEach(id => { if (!ids.has(id)) this.removePlayer(id); });
    this.maxPlayers = Math.max(this.maxPlayers, players.length);
    players.forEach(player => this.addPlayer(player));
    this.playerCount = [...this.players.values()].filter(player => player.active).length;
  }

  removePlayer(id) {
    const player = this.players.get(id);
    if (!player || !player.active) return;
    player.active = false;
    player.input.fire = false;
    this.scene.remove(player.group);
    this.players.delete(id);
    this.playerCount = this.players.size;
  }

  setInput(id, input) {
    const player = this.players.get(id);
    if (!player || !player.active || this.finished) return;
    const axis = value => THREE.MathUtils.clamp(Number(value) || 0, -1, 1);
    const wasHolding = player.input.fire;
    const requestedFire = Boolean(input?.fire);
    if (player.beamLocked && !requestedFire) player.beamLocked = false;
    const fire = !player.beamLocked && requestedFire && player.battery > 0;
    player.input = { moveX: axis(input?.moveX), moveY: axis(input?.moveY), fire };
    player.lastInputAt = performance.now();
    if (wasHolding && !fire) this.releaseBeam(player);
  }

  beamRadius(player) { return 1.65 + player.charge * 2.28; }

  releaseBeam(player) {
    const charge = player.charge;
    const validTiming = charge >= .55 && charge <= 1.92;
    let candidate = null;
    let bestDistance = Infinity;
    const radius = this.beamRadius(player) + 1.2;
    for (const cow of this.cows) {
      if (cow.captured || cow.lastPullerId !== player.id || cow.lift < .82) continue;
      const distance = Math.hypot(cow.x - player.x, cow.z - player.z);
      if (distance <= radius && distance < bestDistance) { candidate = cow; bestDistance = distance; }
    }
    if (candidate && validTiming) {
      const perfect = charge >= .92 && charge <= 1.48;
      const points = 100 + (perfect ? 50 : 0) + Math.round(candidate.size * 15);
      player.score += points;
      player.cows += 1;
      candidate.captured = true;
      this.scene.remove(candidate.group);
      this.toast(`${player.name.toUpperCase()} / ${perfect ? 'PERFECT' : 'CLEAN'} ABDUCTION +${points}`);
      player.battery = Math.max(0, player.battery - (perfect ? 2 : 4));
      this.healthUpdate(player.id, player.battery, true, player.score, player.cows);
    } else if (candidate && charge > 1.92) {
      candidate.lift = Math.max(0, candidate.lift - .8);
      this.toast(`${player.name.toUpperCase()} / BEAM OVERCHARGED`);
    } else if (charge < .55) {
      this.toast('BEAM RELEASED TOO EARLY / CHARGE LONGER');
    } else {
      this.toast('NO COW IN THE BEAM / REPOSITION');
    }
    player.charge = 0;
  }

  updatePlayers(dt) {
    for (const player of this.players.values()) {
      if (!player.active) continue;
      if (performance.now() - player.lastInputAt > 500) {
        if (player.input.fire) this.releaseBeam(player);
        player.input = { moveX: 0, moveY: 0, fire: false };
      }
      const targetX = THREE.MathUtils.clamp(player.x + player.input.moveX * 10.8 * dt, -29, 29);
      const targetZ = THREE.MathUtils.clamp(player.z + player.input.moveY * 8.5 * dt, -16.2, 16.2);
      player.x = THREE.MathUtils.lerp(player.x, targetX, 1 - Math.exp(-8 * dt));
      player.z = THREE.MathUtils.lerp(player.z, targetZ, 1 - Math.exp(-8 * dt));
      if (player.input.fire && player.battery > 0) {
        player.charge = Math.min(2.35, player.charge + dt);
        player.battery = Math.max(0, player.battery - (10.5 + player.charge * 4.2) * dt);
        if (player.battery <= 0) {
          player.input.fire = false;
          player.beamLocked = true;
          this.releaseBeam(player);
        }
      } else {
        player.charge = Math.max(0, player.charge - dt * 2.1);
        player.battery = Math.min(100, player.battery + dt * 7.4);
      }
      const time = this.elapsed * 2.2 + [...this.players.keys()].indexOf(player.id);
      player.group.position.set(player.x, 8.8 + Math.sin(time) * .22, player.z);
      player.group.rotation.z = THREE.MathUtils.lerp(player.group.rotation.z, -player.input.moveX * .19, 1 - Math.exp(-5 * dt));
      player.group.rotation.x = THREE.MathUtils.lerp(player.group.rotation.x, player.input.moveY * .12, 1 - Math.exp(-5 * dt));
      player.group.rotation.y += dt * .2;
      const radius = this.beamRadius(player);
      player.beam.visible = player.input.fire && player.battery > 0;
      player.beam.scale.set(radius / 2.9, 1, radius / 2.9);
      player.beamMaterial.opacity = .10 + Math.min(1, player.charge / 2.2) * .15;
      player.groundRing.visible = player.beam.visible;
      player.groundRing.scale.setScalar(radius * .42);
      player.groundRing.material.opacity = .26 + Math.min(1, player.charge / 2) * .3;
      player.windows.forEach((windowMesh, index) => {
        windowMesh.scale.setScalar(player.input.fire && index % 2 === 0 ? 1.28 : 1);
      });
      player.statusClock += dt;
      if (player.statusClock > .22) {
        player.statusClock = 0;
        this.healthUpdate(player.id, player.battery, true, player.score, player.cows);
      }
    }
  }

  updateCows(dt) {
    this.spawnClock -= dt;
    if (this.spawnClock <= 0) {
      this.spawnCow();
      this.spawnClock = 1.9 + Math.random() * 1.15;
    }
    for (const cow of this.cows) {
      if (cow.captured) continue;
      let strongest = null;
      let strongestPull = 0;
      for (const player of this.players.values()) {
        if (!player.active || !player.input.fire || player.battery <= 0) continue;
        const dx = player.x - cow.x;
        const dz = player.z - cow.z;
        const distance = Math.hypot(dx, dz);
        const radius = this.beamRadius(player);
        if (distance >= radius) continue;
        const pull = (1.0 + player.charge * 1.15) * (1 - distance / radius);
        if (pull > strongestPull) { strongestPull = pull; strongest = player; }
      }
      if (strongest) {
        cow.lastPullerId = strongest.id;
        const response = 1 - Math.exp(-(1.4 + strongest.charge * 1.25) * dt);
        cow.vx = THREE.MathUtils.lerp(cow.vx, (strongest.x - cow.x) * 1.65, response);
        cow.vz = THREE.MathUtils.lerp(cow.vz, (strongest.z - cow.z) * 1.65, response);
        cow.lift = Math.min(4.8, cow.lift + dt * (.75 + strongest.charge * 1.05));
      } else {
        cow.lastPullerId = null;
        cow.lift = Math.max(0, cow.lift - dt * 2.45);
        cow.vx = THREE.MathUtils.lerp(cow.vx, cow.direction * (4.1 + cow.size * 1.4), 1 - Math.exp(-.7 * dt));
        cow.vz = THREE.MathUtils.lerp(cow.vz, 0, 1 - Math.exp(-.35 * dt));
      }
      cow.x += cow.vx * dt;
      cow.z = THREE.MathUtils.clamp(cow.z + cow.vz * dt, -17.5, 17.5);
      cow.group.position.set(cow.x, cow.lift, cow.z);
      cow.gait += dt * (4.8 + Math.abs(cow.vx) * .35);
      cow.legs.forEach((leg, index) => {
        leg.rotation.z = Math.sin(cow.gait + (index % 2) * Math.PI) * (cow.lift > .15 ? .08 : .3);
      });
      cow.tailPivot.rotation.z = Math.sin(cow.gait * .68) * .22;
      cow.group.rotation.z = cow.lift > .5 ? Math.sin(cow.gait) * .07 : 0;
    }
    const active = [];
    for (const cow of this.cows) {
      if (cow.captured || Math.abs(cow.x) > 43) this.scene.remove(cow.group);
      else active.push(cow);
    }
    this.cows = active;
  }

  updateCamera(dt) {
    const active = [...this.players.values()].filter(player => player.active);
    if (!active.length) return;
    const cx = active.reduce((sum, player) => sum + player.x, 0) / active.length;
    const cz = active.reduce((sum, player) => sum + player.z, 0) / active.length;
    const smoothing = 1 - Math.exp(-1.8 * dt);
    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, cx * .16, smoothing);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, 36, smoothing);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, 38 + cz * .13, smoothing);
    this.camera.lookAt(cx * .18, 0, cz * .12);
  }

  updateScoreboard() {
    const node = $('#cowScoreboard');
    if (!node) return;
    const rows = [...this.players.values()].filter(player => player.active).sort((a, b) => b.score - a.score || b.cows - a.cows).slice(0, 6);
    node.innerHTML = `<div class="cow-scoreboard-title">PASTURE LEADERS</div>${rows.map((player, index) => `<div class="cow-score-row"><span class="cow-score-rank">${String(index + 1).padStart(2, '0')}</span><i style="--pilot-color:${escapeHtml(player.color)}"></i><strong>${escapeHtml(player.name)}</strong><b>${player.score}</b></div>`).join('')}`;
  }

  finishRound() {
    if (this.finished) return;
    this.finished = true;
    const scores = [...this.players.values()].filter(player => player.active).map(player => ({ id: player.id, name: player.name, score: player.score, cows: player.cows }));
    scores.sort((a, b) => b.score - a.score || b.cows - a.cows || a.name.localeCompare(b.name));
    this.onGameOver({ winner: scores[0]?.score > 0 ? scores[0] : null, scores });
  }

  update(dt) {
    const step = Math.min(dt, .045);
    if (!this.finished) {
      this.elapsed += step;
      this.updatePlayers(step);
      this.updateCows(step);
      this.updateCamera(step);
      const remaining = Math.max(0, Math.ceil(this.duration - this.elapsed));
      if (Math.floor(this.elapsed * 4) !== Math.floor((this.elapsed - step) * 4)) this.updateScoreboard();
      if (Math.floor(this.elapsed) !== Math.floor(this.elapsed - step)) {
        $('#gameHudTitle').textContent = `UFO COW ABDUCTION / ${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
      }
      if (this.elapsed >= this.duration) this.finishRound();
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.updateScoreboard();
    const animate = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(animate);
      this.update(this.clock.getDelta());
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  finish() { this.finished = true; }

  resize() {
    if (!this.renderer) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    this.scene?.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      const list = Array.isArray(object.material) ? object.material : (object.material ? [object.material] : []);
      list.forEach(material => {
        materials.add(material);
        Object.values(material).forEach(value => { if (value?.isTexture) textures.add(value); });
      });
    });
    Object.values(this.cowGeo || {}).forEach(geometry => geometries.add(geometry));
    Object.values(this.ufoGeo || {}).forEach(geometry => geometries.add(geometry));
    Object.values(this.cowMat || {}).forEach(material => materials.add(material));
    [this.ufoMetal, this.ufoDark].filter(Boolean).forEach(material => materials.add(material));
    geometries.forEach(geometry => geometry.dispose());
    textures.forEach(texture => texture.dispose());
    materials.forEach(material => material.dispose());
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentNode === this.container) this.container.removeChild(this.renderer.domElement);
  }
}
