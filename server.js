const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;
const rooms = new Map();
const MAX_PLAYERS = 8;

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_, res) => res.json({ ok: true, game: "Open World Online" }));

function roomState(roomId) {
  if (!rooms.has(roomId)) rooms.set(roomId, new Map());
  return rooms.get(roomId);
}
function publicPlayers(room) {
  return [...room.values()].map(p => ({
    id: p.id, name: p.name, vehicle: p.vehicle,
    x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch
  }));
}

io.on("connection", socket => {
  socket.on("join", ({ roomId, name, visibility }) => {
    roomId = String(roomId || "public").trim().slice(0, 24) || "public";
    name = String(name || "Player").trim().slice(0, 16) || "Player";
    const room = roomState(roomId);
    if (room.size >= MAX_PLAYERS) {
      socket.emit("joinError", "این اتاق پر است (حداکثر ۸ بازیکن).");
      return;
    }
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.playerId = socket.id;
    const spawn = (room.size % 4) * 7;
    room.set(socket.id, {
      id: socket.id, name, vehicle: "car",
      x: spawn, y: 0, z: 0, yaw: 0, pitch: 0,
      lastUpdate: Date.now()
    });
    socket.emit("joined", {
      id: socket.id, roomId, visibility: visibility || "private",
      players: publicPlayers(room), maxPlayers: MAX_PLAYERS
    });
    io.to(roomId).emit("players", publicPlayers(room));
  });

  socket.on("state", state => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    const p = room && room.get(socket.id);
    if (!p || !state) return;
    for (const k of ["x","y","z","yaw","pitch"]) {
      if (Number.isFinite(state[k])) p[k] = Math.max(-100000, Math.min(100000, state[k]));
    }
    if (state.vehicle === "car" || state.vehicle === "jet") p.vehicle = state.vehicle;
    if (Date.now() - p.lastUpdate > 30) {
      p.lastUpdate = Date.now();
      socket.to(roomId).emit("playerMoved", {
        id: socket.id, x: p.x, y: p.y, z: p.z,
        yaw: p.yaw, pitch: p.pitch, vehicle: p.vehicle
      });
    }
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    if (!roomId || !rooms.has(roomId)) return;
    const room = rooms.get(roomId);
    room.delete(socket.id);
    io.to(roomId).emit("players", publicPlayers(room));
    if (room.size === 0) rooms.delete(roomId);
  });
});

server.listen(PORT, () => console.log(`Open World Online running on http://localhost:${PORT}`));
