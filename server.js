const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, methods: ["GET", "POST"] },
  pingInterval: 25000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e5
});

const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS = 8;
const rooms = new Map();

app.use(express.static(path.join(__dirname, "public"), {
  maxAge: process.env.NODE_ENV === "production" ? "1h" : 0
}));
app.get("/health", (_req, res) => {
  res.json({ ok: true, game: "Open World Online", rooms: rooms.size, maxPlayers: MAX_PLAYERS });
});

function cleanText(value, fallback, max) {
  return String(value ?? fallback).replace(/[<>]/g, "").trim().slice(0, max) || fallback;
}
function validNumber(value, min = -100000, max = 100000) {
  return Number.isFinite(value) && value >= min && value <= max;
}
function roomPlayers(room) {
  return [...room.values()].map(({ id, name, state }) => ({ id, name, ...state }));
}
function safeState(input, previous = {}) {
  const out = { ...previous };
  for (const key of ["x", "y", "z", "yaw", "pitch", "speed"]) {
    if (validNumber(input?.[key], -100000, 100000)) out[key] = input[key];
  }
  if (["car", "jet", "foot"].includes(input?.vehicle)) out.vehicle = input.vehicle;
  if (["vehicle", "foot"].includes(input?.mode)) out.mode = input.mode;
  if (typeof input?.color === "string" && /^#[0-9a-f]{6}$/i.test(input.color)) out.color = input.color;
  return out;
}

io.on("connection", (socket) => {
  socket.on("join", (payload = {}) => {
    const requested = cleanText(payload.roomId, "public", 28).replace(/[^a-zA-Z0-9_-]/g, "");
    const visibility = payload.visibility === "public" ? "public" : "private";
    const roomId = visibility === "public" ? "public" : (requested || Math.random().toString(36).slice(2, 9).toUpperCase());
    const name = cleanText(payload.name, "Player", 18);
    const oldRoomId = socket.data.roomId;

    if (oldRoomId && rooms.has(oldRoomId)) {
      const oldRoom = rooms.get(oldRoomId);
      oldRoom.delete(socket.id);
      socket.leave(oldRoomId);
      io.to(oldRoomId).emit("players", roomPlayers(oldRoom));
      if (!oldRoom.size) rooms.delete(oldRoomId);
    }

    let room = rooms.get(roomId);
    if (!room) {
      room = new Map();
      rooms.set(roomId, room);
    }
    if (room.size >= MAX_PLAYERS) {
      socket.emit("joinError", "این اتاق پر است (حداکثر ۸ بازیکن).");
      if (!room.size) rooms.delete(roomId);
      return;
    }

    const player = {
      id: socket.id,
      name,
      state: {
        x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0,
        vehicle: "car", mode: "vehicle", color: "#d62839"
      },
      lastUpdate: 0
    };
    room.set(socket.id, player);
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.playerId = socket.id;

    socket.emit("joined", {
      id: socket.id,
      roomId,
      visibility,
      players: roomPlayers(room),
      maxPlayers: MAX_PLAYERS
    });
    io.to(roomId).emit("players", roomPlayers(room));
  });

  socket.on("state", (payload = {}) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    const player = room?.get(socket.id);
    if (!player) return;

    const now = Date.now();
    if (now - player.lastUpdate < 45) return;
    player.lastUpdate = now;
    player.state = safeState(payload, player.state);
    socket.to(roomId).emit("playerMoved", {
      id: socket.id,
      name: player.name,
      ...player.state
    });
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    room.delete(socket.id);
    io.to(roomId).emit("players", roomPlayers(room));
    if (!room.size) rooms.delete(roomId);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Open World Online listening on port ${PORT}`);
});