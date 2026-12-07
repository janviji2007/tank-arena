import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import { Server } from 'socket.io';
import QRCode from 'qrcode';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 1e6 });
const rooms = new Map();
const socketRoom = new Map();
const DATA_DIR = path.join(__dirname, 'data');
const LEADERBOARD_FILE = process.env.LEADERBOARD_FILE ? path.resolve(process.env.LEADERBOARD_FILE) : path.join(DATA_DIR, 'leaderboard.json');
fs.mkdirSync(path.dirname(LEADERBOARD_FILE), { recursive: true });
let leaderboard = {};
try {
  leaderboard = JSON.parse(fs.readFileSync(LEADERBOARD_FILE, 'utf8')) || {};
} catch {
  leaderboard = {};
}

function leaderboardRows(limit = 10) {
  return Object.values(leaderboard)
    .sort((a, b) => (b.wins - a.wins) || (a.name || '').localeCompare(b.name || ''))
    .slice(0, limit)
    .map((entry, index) => ({ rank: index + 1, name: entry.name, wins: entry.wins }));
}

function playerKey(name) {
  return String(name || 'Player').normalize('NFKC').trim().toLocaleLowerCase();
}

function saveLeaderboard() {
  const tempFile = `${LEADERBOARD_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(leaderboard, null, 2));
  fs.renameSync(tempFile, LEADERBOARD_FILE);
}

const COLORS = [
  '#ff5c68', '#34c8ff', '#ffd34e', '#9b79ff', '#53df9b',
  '#ff9b42', '#f06bd5', '#b8e35a', '#f3f4f6', '#24c6b8',
  '#ed7b32', '#8cb5ff'
];

app.use(express.static(path.join(__dirname, 'public')));
app.use('/node_modules', express.static(path.join(__dirname, 'node_modules')));

function getLanIp() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const entries of Object.values(interfaces)) {
    for (const item of entries || []) {
      if (item.family === 'IPv4' && !item.internal) candidates.push(item.address);
    }
  }
  return candidates.find(ip => ip.startsWith('192.168.'))
    || candidates.find(ip => ip.startsWith('10.'))
    || candidates.find(ip => ip.startsWith('172.'))
    || candidates[0]
    || '127.0.0.1';
}

// Use the public HTTPS hostname when deployed behind a hosting proxy.
// For a local session started from http://localhost, keep QR joins working
// by pointing phones to the laptop's private Wi-Fi address instead.
function getJoinBaseUrl(socket) {
  const headers = socket.handshake.headers || {};
  const firstHeaderValue = value => String(value || '').split(',')[0].trim();
  const forwardedHost = firstHeaderValue(headers['x-forwarded-host']);
  const requestHost = forwardedHost || firstHeaderValue(headers.host);
  const isLoopback = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(requestHost);

  if (requestHost && !isLoopback) {
    const forwardedProto = firstHeaderValue(headers['x-forwarded-proto']);
    const protocol = forwardedProto || (socket.handshake.secure ? 'https' : 'http');
    return `${protocol.replace(/:$/, '')}://${requestHost}`;
  }

  return `http://${getLanIp()}:${PORT}`;
}

function cleanName(value) {
  return String(value || 'Tank').replace(/[<>]/g, '').trim().slice(0, 16) || 'Tank';
}

function publicPlayers(room) {
  return Object.values(room.players).map(({ id, name, tankType, color, connected, wins }) => ({
    id, name, tankType, color, connected, wins: Number(wins || 0)
  }));
}

function sendLobby(room) {
  io.to(room.hostSocketId).emit('lobby-update', {
    roomCode: room.code,
    status: room.status,
    players: publicPlayers(room),
    game: room.game,
    leaderboard: leaderboardRows(5)
  });
}

function allocateColor(room) {
  const used = new Set(Object.values(room.players).map(player => player.color));
  const open = COLORS.find(color => !used.has(color));
  if (open) return open;
  const hue = (Object.keys(room.players).length * 43 + 18) % 360;
  return `hsl(${hue} 86% 62%)`;
}

function getSocketRoom(socket) {
  const code = socketRoom.get(socket.id);
  return code ? rooms.get(code) : null;
}

io.on('connection', socket => {
  socket.on('create-room', (_payload, callback) => {
    let code;
    do { code = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, 'X'); } while (rooms.has(code));
    const room = {
      code,
      hostSocketId: socket.id,
      status: 'lobby',
      game: 'tank-arena',
      gameOverReported: false,
      roundNumber: 0,
      players: {},
      createdAt: Date.now()
    };
    rooms.set(code, room);
    socket.join(code);
    socketRoom.set(socket.id, code);
    const joinUrl = `${getJoinBaseUrl(socket)}/controller?room=${code}`;
    callback?.({ ok: true, roomCode: code, joinUrl, qrUrl: `/qr.png?text=${encodeURIComponent(joinUrl)}` });
  });

  socket.on('join-room', (payload, callback) => {
    const code = String(payload?.roomCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return callback?.({ ok: false, error: 'Room not found. Check the code and try again.' });
    const playerLimit = room.game === 'ufo-cow-abduction' ? 8 : 12;
    if (Object.keys(room.players).length >= playerLimit) return callback?.({ ok: false, error: `This room is full (${playerLimit} players maximum for the selected game).` });

    const id = randomUUID();
    const player = {
      id,
      socketId: socket.id,
      name: cleanName(payload?.name),
      tankType: ['scout', 'assault', 'heavy', 'artillery'].includes(payload?.tankType) ? payload.tankType : 'assault',
      color: allocateColor(room),
      connected: true,
      wins: leaderboard[playerKey(cleanName(payload?.name))]?.wins || 0
    };
    room.players[id] = player;
    socketRoom.set(socket.id, code);
    socket.join(code);
    callback?.({
      ok: true,
      player: { id, name: player.name, tankType: player.tankType, color: player.color, wins: player.wins },
      status: room.status,
      game: room.game,
      leaderboard: leaderboardRows(10)
    });
    sendLobby(room);
    if (room.status === 'playing') socket.emit('game-start', { roomCode: code });
  });

  socket.on('select-game', (payload, callback) => {
    const code = String(payload?.roomCode || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return callback?.({ ok: false, error: 'Only the host can select a game.' });
    if (room.status !== 'lobby') return callback?.({ ok: false, error: 'Return to the lobby before changing games.' });
    const game = ['tank-arena', 'asteroid-dodge', 'ufo-cow-abduction'].includes(payload?.game) ? payload.game : 'tank-arena';
    if (game === 'ufo-cow-abduction' && Object.keys(room.players).length > 8) {
      return callback?.({ ok: false, error: 'UFO Cow Abduction supports up to 8 players. Remove extra players or choose another game.' });
    }
    room.game = game;
    io.to(code).emit('game-selected', { roomCode: code, game });
    sendLobby(room);
    callback?.({ ok: true, game });
  });

  socket.on('start-game', (payload, callback) => {
    const code = String(payload?.roomCode || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return callback?.({ ok: false, error: 'Only the host can start the game.' });
    if (room.game === 'ufo-cow-abduction' && Object.keys(room.players).length < 2) {
      return callback?.({ ok: false, error: 'UFO Cow Abduction needs at least 2 players (maximum 8).' });
    }
    room.status = 'playing';
    room.gameOverReported = false;
    room.roundNumber += 1;
    const players = publicPlayers(room);
    io.to(code).emit('game-start', { roomCode: code, game: room.game, roundNumber: room.roundNumber });
    callback?.({ ok: true, players, game: room.game, roundNumber: room.roundNumber });
    sendLobby(room);
  });

  socket.on('restart-game', (payload, callback) => {
    const code = String(payload?.roomCode || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return callback?.({ ok: false, error: 'Only the host can restart the game.' });
    if (room.status !== 'finished') return callback?.({ ok: false, error: 'The round has not finished yet.' });
    room.status = 'playing';
    room.gameOverReported = false;
    room.roundNumber += 1;
    const players = publicPlayers(room);
    io.to(code).emit('game-start', { roomCode: code, game: room.game, roundNumber: room.roundNumber, restarted: true });
    callback?.({ ok: true, players, game: room.game, roundNumber: room.roundNumber });
    sendLobby(room);
  });

  socket.on('return-to-lobby', (payload, callback) => {
    const code = String(payload?.roomCode || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id) return callback?.({ ok: false, error: 'Only the host can return to the lobby.' });
    if (!['playing', 'finished'].includes(room.status)) return callback?.({ ok: false, error: 'The room is already in the lobby.' });
    room.status = 'lobby';
    room.gameOverReported = false;
    io.to(code).emit('return-to-lobby', { roomCode: code, game: room.game });
    sendLobby(room);
    callback?.({ ok: true });
  });

  socket.on('space-game-over', payload => {
    const code = String(payload?.roomCode || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id || room.game !== 'asteroid-dodge' || room.status !== 'playing' || room.gameOverReported) return;
    room.gameOverReported = true;
    room.status = 'finished';
    const winner = room.players[String(payload?.winnerId || '')];
    let winnerResult = null;
    if (winner) {
      const key = playerKey(winner.name);
      const existing = leaderboard[key] || { name: winner.name, wins: 0 };
      existing.name = winner.name;
      existing.wins = Number(existing.wins || 0) + 1;
      existing.lastWinAt = new Date().toISOString();
      leaderboard[key] = existing;
      winner.wins = existing.wins;
      saveLeaderboard();
      winnerResult = { id: winner.id, name: winner.name, wins: existing.wins };
    }
    io.to(code).emit('space-game-over', {
      winner: winnerResult,
      leaderboard: leaderboardRows(10),
      roundNumber: room.roundNumber
    });
    sendLobby(room);
  });

  socket.on('cow-game-over', payload => {
    const code = String(payload?.roomCode || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id || room.game !== 'ufo-cow-abduction' || room.status !== 'playing' || room.gameOverReported) return;
    room.gameOverReported = true;
    room.status = 'finished';

    const scores = Array.isArray(payload?.scores) ? payload.scores
      .filter(row => row && room.players[String(row.id)])
      .map(row => ({
        id: String(row.id),
        name: room.players[String(row.id)].name,
        score: Math.max(0, Math.min(1000000, Math.floor(Number(row.score) || 0))),
        cows: Math.max(0, Math.min(10000, Math.floor(Number(row.cows) || 0)))
      })) : [];
    scores.sort((a, b) => b.score - a.score || b.cows - a.cows || a.name.localeCompare(b.name));

    const winnerId = String((scores[0]?.score > 0 ? scores[0].id : '') || payload?.winnerId || '');
    const winner = room.players[winnerId];
    let winnerResult = null;
    if (winner) {
      const key = playerKey(winner.name);
      const existing = leaderboard[key] || { name: winner.name, wins: 0 };
      existing.name = winner.name;
      existing.wins = Number(existing.wins || 0) + 1;
      existing.lastWinAt = new Date().toISOString();
      leaderboard[key] = existing;
      winner.wins = existing.wins;
      saveLeaderboard();
      const roundRow = scores.find(row => row.id === winner.id) || { score: 0, cows: 0 };
      winnerResult = { id: winner.id, name: winner.name, wins: existing.wins, score: roundRow.score, cows: roundRow.cows };
    }

    io.to(code).emit('cow-game-over', {
      winner: winnerResult,
      scores,
      leaderboard: leaderboardRows(10),
      roundNumber: room.roundNumber
    });
    sendLobby(room);
  });

  socket.on('player-input', payload => {
    const room = getSocketRoom(socket);
    if (!room || room.status !== 'playing') return;
    // Only the player socket that owns the tank can drive it. The ID is also
    // checked against the socket mapping to avoid stale controller packets.
    const player = Object.values(room.players).find(item => item.socketId === socket.id);
    if (!player || (payload?.playerId && payload.playerId !== player.id)) return;
    const input = payload?.input || {};
    const axis = value => Math.max(-1, Math.min(1, Number(value) || 0));
    io.to(room.hostSocketId).emit('player-input', {
      playerId: player.id,
      input: {
        moveX: axis(input.moveX),
        moveY: axis(input.moveY),
        aimX: axis(input.aimX),
        aimY: axis(input.aimY),
        fire: Boolean(input.fire)
      }
    });
  });

  socket.on('tank-health', payload => {
    const code = String(payload?.roomCode || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || room.hostSocketId !== socket.id || room.status !== 'playing') return;
    const player = room.players[String(payload?.playerId || '')];
    if (!player) return;
    io.to(player.socketId).emit('controller-status', {
      health: Math.max(0, Math.min(100, Number(payload?.health) || 0)),
      alive: payload?.alive !== false,
      wins: Number(player.wins || 0),
      ...(Number.isFinite(Number(payload?.score)) ? { score: Math.max(0, Math.floor(Number(payload.score))) } : {}),
      ...(Number.isFinite(Number(payload?.cows)) ? { cows: Math.max(0, Math.floor(Number(payload.cows))) } : {})
    });
  });

  socket.on('disconnect', () => {
    const code = socketRoom.get(socket.id);
    socketRoom.delete(socket.id);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    if (room.hostSocketId === socket.id) {
      io.to(code).emit('host-disconnected');
      rooms.delete(code);
      return;
    }
    const player = Object.values(room.players).find(item => item.socketId === socket.id);
    if (player) {
      delete room.players[player.id];
      io.to(room.hostSocketId).emit('player-left', { playerId: player.id });
      sendLobby(room);
    }
  });
});

app.get('/qr.png', async (req, res) => {
  const text = String(req.query.text || '');
  if (!text || text.length > 500) return res.status(400).send('Missing or invalid QR text');
  try {
    const png = await QRCode.toBuffer(text, { type: 'png', width: 280, margin: 1, color: { dark: '#10151f', light: '#ffffff' } });
    res.type('png').send(png);
  } catch {
    res.status(500).send('Could not create QR code');
  }
});

app.get('/api/info', (_req, res) => res.json({ port: PORT, lanIp: getLanIp() }));
app.get('/api/leaderboard', (_req, res) => res.json({ leaderboard: leaderboardRows(25) }));
app.get('/controller', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n╭──────────────────────────────────────────────╮');
  console.log('│  ARENA ECOSYSTEM is running                  │');
  console.log(`│  Laptop:  http://localhost:${PORT}             │`);
  console.log(`│  Phones:  http://${getLanIp()}:${PORT}/controller`.padEnd(47) + '│');
  console.log('╰──────────────────────────────────────────────╯\n');
  console.log('Keep this terminal open while the game is running.');
});
