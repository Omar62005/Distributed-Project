const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

const HISTORY_FILE = path.join(__dirname, "chatHistory.json");

let messages = []; 
let users = {};    

function loadHistory() {
  try {
    if (!fs.existsSync(HISTORY_FILE)) {
      console.log("[SERVER] No history file, starting empty.");
      messages = [];
      return;
    }
    const raw = fs.readFileSync(HISTORY_FILE, "utf8").trim();
    if (!raw) {
      console.log("[SERVER] Empty history file, starting empty.");
      messages = [];
      return;
    }
    const data = JSON.parse(raw);
    messages = Array.isArray(data.messages) ? data.messages : [];
    console.log(`[SERVER] Loaded ${messages.length} messages from history.`);
  } catch (err) {
    console.log("[SERVER] Error reading history, starting empty:", err.message);
    messages = [];
  }
}

function saveHistory() {
  const data = { messages };
  fs.writeFile(HISTORY_FILE, JSON.stringify(data, null, 2), (err) => {
    if (err) {
      console.error("[SERVER] Error saving history:", err);
    }
  });
}

function broadcastUsersOnline() {
  const online = Object.keys(users);
  io.emit("usersOnline", online);
}

loadHistory();

io.on("connection", (socket) => {
  console.log("[SERVER] New client connected:", socket.id);

  socket.on("join", ({ username }) => {
    console.log(`[SERVER] User joined: ${username} (${socket.id})`);
    socket.username = username;
    users[username] = socket.id;

    const userMessages = messages.filter((m) => {
      const to = m.to || "all";
      return (
        to === "all" ||
        m.sender === username ||
        to === username
      );
    });

    socket.emit("history", userMessages);

    broadcastUsersOnline();
  });

  socket.on("chatMessage", (msg) => {
    if (!msg || !msg.ciphertext) return;

    const to = msg.to || "all";
    messages.push(msg);

    if (messages.length > 500) {
      messages = messages.slice(-500);
    }

    saveHistory();

    if (to === "all") {
      io.emit("chatMessage", msg);
    } else {
      socket.emit("chatMessage", msg);

      const targetSocketId = users[to];
      if (targetSocketId && targetSocketId !== socket.id) {
        io.to(targetSocketId).emit("chatMessage", msg);
      }
    }
  });

  socket.on("typing", ({ from, to, isTyping }) => {
    if (!from || !to) return;

    if (to === "all") {
      socket.broadcast.emit("typing", { from, to, isTyping });
    } else {
      const targetSocketId = users[to];
      if (targetSocketId) {
        io.to(targetSocketId).emit("typing", { from, to, isTyping });
      }
    }
  });

  socket.on("clearHistory", () => {
    console.log("[SERVER] History cleared by client:", socket.id);
    messages = [];
    saveHistory();
    io.emit("history", []);
  });

  socket.on("disconnect", () => {
    if (socket.username) {
      console.log("[SERVER] Client disconnected:", socket.id, "user:", socket.username);
      delete users[socket.username];
      broadcastUsersOnline();
    } else {
      console.log("[SERVER] Client disconnected:", socket.id);
    }
  });
});

const PORT = 4000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`[SERVER] Listening on http://0.0.0.0:${PORT}`);
});
