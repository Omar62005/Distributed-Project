import React, { useEffect, useState, useMemo, useRef } from "react";
import { io } from "socket.io-client";
import { encryptPayload, decryptPayload } from "./crypto";

// Connect to the chat server on the same host that served this page (works for localhost and LAN)
const socket = io(`http://${window.location.hostname}:4000`);

function tryDecrypt(ciphertext, password) {
  const payload = decryptPayload(ciphertext, password);
  return payload;
}

export default function App() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isJoined, setIsJoined] = useState(false);

  const [messages, setMessages] = useState([]); 
  const [input, setInput] = useState("");

  const [selectedChat, setSelectedChat] = useState("all");
  const [toUser, setToUser] = useState("all");

  const [dmPasswords, setDmPasswords] = useState({}); 

  const [pendingRequests, setPendingRequests] = useState([]); 
  const [notifications, setNotifications] = useState({});
  const [onlineUsers, setOnlineUsers] = useState([]); 
  const [typingStatus, setTypingStatus] = useState({}); 
  const typingTimeoutRef = useRef(null);

  const audioRef = useRef(null);

  // ================== Socket listeners ==================
  useEffect(() => {
    if (!isJoined) return;

    const handleHistory = (history) => {
      setMessages(history);
    };

    const handleChatMessage = (msg) => {
      setMessages((prev) => [...prev, msg]);

      if (msg.sender !== username) {
        const to = msg.to || "all";
        let chatId = "all";

        if (to === "all") {
          chatId = "all";
        } else if (to === username) {
          chatId = msg.sender; 
        } else if (msg.sender === username) {
          chatId = to;
        }

        if (chatId !== selectedChat) {
          setNotifications((prev) => ({
            ...prev,
            [chatId]: (prev[chatId] || 0) + 1,
          }));
        }

        if (audioRef.current) {
          audioRef.current.currentTime = 0;
          audioRef.current.play().catch(() => {});
        }
      }
    };

    const handleUsersOnline = (list) => {
      setOnlineUsers(list || []);
    };

    const handleTyping = ({ from, to, isTyping }) => {
      if (!from || !to) return;

      let chatKey = "all";
      if (to === "all") {
        chatKey = "all";
      } else if (to === username) {
        chatKey = from;
      } else {
        return;
      }

      setTypingStatus((prev) => ({
        ...prev,
        [chatKey]: isTyping,
      }));
    };

    socket.on("history", handleHistory);
    socket.on("chatMessage", handleChatMessage);
    socket.on("usersOnline", handleUsersOnline);
    socket.on("typing", handleTyping);

    return () => {
      socket.off("history", handleHistory);
      socket.off("chatMessage", handleChatMessage);
      socket.off("usersOnline", handleUsersOnline);
      socket.off("typing", handleTyping);
    };
  }, [isJoined, selectedChat, username]);

  // ================== Pending Requests detection ==================
  useEffect(() => {
    if (!isJoined) {
      setPendingRequests([]);
      return;
    }

    const pendingSet = new Set();

    messages.forEach((m) => {
      const to = m.to || "all";

      if (to === "all") return;
      if (to !== username) return;

      const peer = m.sender;
      if (!peer || peer === username) return;

      const chatPassword = dmPasswords[peer] || password;

      try {
        tryDecrypt(m.ciphertext, chatPassword);
      } catch (err) {
        pendingSet.add(peer);
      }
    });

    setPendingRequests(Array.from(pendingSet));
  }, [messages, password, dmPasswords, username, isJoined]);

  // ================== Join / Logout ==================
  const handleJoin = (e) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) return;

    socket.emit("join", { username });
    setIsJoined(true);
    setSelectedChat("all");
    setToUser("all");
  };

  function handleLogout() {
    setIsJoined(false);
    setMessages([]);
    setInput("");
    setToUser("all");
    setSelectedChat("all");
    setDmPasswords({});
    setPendingRequests([]);
    setNotifications({});
    setOnlineUsers([]);
    setTypingStatus({});
  }

  // ================== Send message ==================
  const handleSend = (e) => {
    e.preventDefault();
    if (!input.trim()) return;

    const timestamp = new Date().toISOString();
    const target = selectedChat || "all";
    const to = target === "all" ? "all" : target;

    if (to !== "all" && pendingRequests.includes(to) && !dmPasswords[to]) {
      alert(
        `You must accept ${to}'s request and set a shared password before chatting.`
      );
      return;
    }

    let chatPassword = password;
    if (to !== "all") {
      const peer = to;
      chatPassword = dmPasswords[peer] || password;
    }

    const payload = {
      sender: username,
      to,
      text: input,
      timestamp,
    };

    const ciphertext = encryptPayload(payload, chatPassword);

    const msgToServer = {
      sender: username,
      to,
      ciphertext,
      timestamp,
    };

    socket.emit("chatMessage", msgToServer);
    setInput("");

    socket.emit("typing", { from: username, to, isTyping: false });
  };

  // ================== Typing emit ==================
  const handleInputChange = (e) => {
    const value = e.target.value;
    setInput(value);

    if (!isJoined) return;

    const target = selectedChat || "all";
    const to = target === "all" ? "all" : target;

    socket.emit("typing", { from: username, to, isTyping: true });

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    typingTimeoutRef.current = setTimeout(() => {
      socket.emit("typing", { from: username, to, isTyping: false });
    }, 1500);
  };

  // ================== Helper: decrypt for display ==================
  function getMessageTextForDisplay(m) {
    const to = m.to || "all";

    let chatPassword = password;

    if (to !== "all") {
      const peer = m.sender === username ? to : m.sender;
      chatPassword = dmPasswords[peer] || password;
    }

    try {
      const payload = tryDecrypt(m.ciphertext, chatPassword);
      return payload.text;
    } catch (err) {
      if (to !== "all" && to === username && !dmPasswords[m.sender]) {
        return "[Encrypted request - pending approval]";
      }
      return "[Cannot decrypt message]";
    }
  }

  // ================== Chat list ==================
  const chatList = useMemo(() => {
    const partners = new Set();
    partners.add("all");

    // من الرسائل
    messages.forEach((m) => {
      const to = m.to || "all";
      if (to === "all") return;

      if (m.sender === username && to !== username) {
        partners.add(to);
      } else if (to === username && m.sender !== username) {
        partners.add(m.sender);
      }
    });

    onlineUsers.forEach((u) => {
      if (u !== username) partners.add(u);
    });

    return Array.from(partners);
  }, [messages, onlineUsers, username]);

  // ================== Visible messages ==================
  const visibleMessages = useMemo(() => {
    if (selectedChat === "all") {
      return messages.filter((m) => (m.to || "all") === "all");
    }

    return messages.filter((m) => {
      const to = m.to || "all";
      return (
        (m.sender === username && to === selectedChat) ||
        (m.sender === selectedChat && to === username)
      );
    });
  }, [messages, selectedChat, username]);

  const handleSelectChat = (chatId) => {
    setSelectedChat(chatId);
    setToUser(chatId);

    setNotifications((prev) => ({
      ...prev,
      [chatId]: 0,
    }));
  };

  // ================== Accept / Reject DM ==================
  const handleAccept = (peer) => {
    const newPw = window.prompt(
      `ادخل الباسورد المشترك (اللى صاحبك بيستخدمه حاليًا) مع ${peer}:`
    );
    if (!newPw) return;

    setDmPasswords((prev) => ({
      ...prev,
      [peer]: newPw,
    }));
  };

  const handleReject = (peer) => {
    setPendingRequests((prev) => prev.filter((p) => p !== peer));
  };

  // ================== UI Login ==================
  if (!isJoined) {
    return (
      <div style={styles.container}>
        <div style={styles.card}>
          <h2 style={{ marginBottom: "16px" }}>SecureChat Login</h2>
          <form onSubmit={handleJoin} style={styles.form}>
            <label style={styles.label}>Username</label>
            <input
              style={styles.input}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your name"
            />

            <label style={styles.label}>Chat Password (shared)</label>
            <input
              type="password"
              style={styles.input}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter shared secret"
            />

            <button type="submit" style={styles.button}>
              Join Chat
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ================== UI Chat ==================
  return (
    <div style={styles.container}>
      {/* 🔊 Audio element */}
      <audio ref={audioRef} src="/notify.mp3" />

      <div style={styles.chatWrapper}>
        {/* Sidebar */}
        <div style={styles.sidebar}>
          <div style={styles.sidebarHeader}>
            <div style={{ fontWeight: "bold", fontSize: "1.1rem" }}>
              Chats
            </div>
            <div style={{ fontSize: "0.8rem", color: "#eee" }}>
              {username}
            </div>
            <div style={{ fontSize: "0.7rem", color: "#aaa" }}>
              Online:{" "}
              {onlineUsers.length > 0
                ? onlineUsers.join(", ")
                : "no one online"}
            </div>
          </div>

          {/* Pending Requests */}
          {pendingRequests.length > 0 && (
            <div style={styles.pendingBox}>
              <div style={styles.pendingTitle}>Pending Requests</div>
              {pendingRequests.map((peer) => (
                <div key={peer} style={styles.pendingItem}>
                  <span>{peer}</span>
                  <div style={{ display: "flex", gap: "4px" }}>
                    <button
                      onClick={() => handleAccept(peer)}
                      style={styles.pendingAccept}
                    >
                      Accept
                    </button>
                    <button
                      onClick={() => handleReject(peer)}
                      style={styles.pendingReject}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Chat list */}
          <div style={styles.chatList}>
            {chatList.map((chatId) => {
              const isOnline =
                chatId !== "all" && onlineUsers.includes(chatId);
              const unread = notifications[chatId] || 0;
              const isTyping = typingStatus[chatId];
              const isPending = pendingRequests.includes(chatId);

              return (
                <div
                  key={chatId}
                  style={{
                    ...styles.chatListItem,
                    backgroundColor:
                      selectedChat === chatId ? "#3B3B98" : "transparent",
                  }}
                  onClick={() => handleSelectChat(chatId)}
                >
                  <div style={styles.chatAvatar}>
                    {chatId === "all"
                      ? "G"
                      : chatId.charAt(0).toUpperCase()}
                  </div>

                  <div style={{ flex: 1, position: "relative" }}>
                    <div style={{ fontWeight: "bold", fontSize: "0.95rem" }}>
                      {chatId === "all" ? "Group Chat" : chatId}
                    </div>
                    <div style={{ fontSize: "0.75rem", opacity: 0.8 }}>
                      {chatId === "all"
                        ? "Everyone in the room"
                        : isPending
                        ? "Request pending"
                        : isTyping
                        ? "Typing..."
                        : "Private chat"}
                    </div>

                    {unread > 0 && (
                      <div
                        style={{
                          position: "absolute",
                          top: "0px",
                          right: "0px",
                          backgroundColor: "#ff4757",
                          color: "#fff",
                          borderRadius: "12px",
                          padding: "2px 6px",
                          fontSize: "0.75rem",
                          fontWeight: "bold",
                        }}
                      >
                        {unread}
                      </div>
                    )}
                  </div>

                  {chatId !== "all" && (
                    <div
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        backgroundColor: isOnline ? "#22c55e" : "#555",
                        marginLeft: 6,
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Chat area */}
        <div style={styles.chatCard}>
          <div style={styles.chatHeader}>
            <div>
              <h2 style={{ margin: 0 }}>
                {selectedChat === "all"
                  ? "Group Chat"
                  : `Chat with ${selectedChat}`}
              </h2>
              <p style={{ margin: 0, fontSize: "0.9rem" }}>
                Logged in as <strong>{username}</strong>
              </p>
              {typingStatus[selectedChat] && (
                <p
                  style={{ margin: 0, fontSize: "0.8rem", color: "#888" }}
                >
                  {selectedChat === "all"
                    ? "Someone is typing..."
                    : `${selectedChat} is typing...`}
                </p>
              )}
            </div>

            <button onClick={handleLogout} style={styles.logoutButton}>
              Logout
            </button>
          </div>

          <div style={styles.messages}>
            {visibleMessages.map((m, idx) => (
              <div
                key={idx}
                style={{
                  ...styles.messageRow,
                  justifyContent:
                    m.sender === username ? "flex-end" : "flex-start",
                }}
              >
                <div
                  style={{
                    ...styles.messageBubble,
                    backgroundColor:
                      m.sender === username ? "#DCF8C6" : "#FFFFFF",
                  }}
                >
                  <div style={styles.messageSender}>
                    {m.sender}
                    {m.to && m.to !== "all" ? ` → ${m.to}` : ""}
                  </div>
                  <div>{getMessageTextForDisplay(m)}</div>
                  <div style={styles.messageTime}>
                    {new Date(m.timestamp).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleSend} style={styles.inputRow}>
            <input
              style={styles.chatInput}
              placeholder={
                selectedChat === "all"
                  ? "Type a message to everyone..."
                  : `Message ${selectedChat}...`
              }
              value={input}
              onChange={handleInputChange}
            />
            <button type="submit" style={styles.sendButton}>
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

// ================== Styles ==================
const styles = {
  container: {
    height: "100vh",
    width: "100vw",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "linear-gradient(135deg, #7F7FD5, #86A8E7, #91EAE4)",
  },
  card: {
    backgroundColor: "#ffffff",
    color: "#1f2937",
    padding: "24px 32px",
    borderRadius: "16px",
    boxShadow: "0 8px 20px rgba(0,0,0,0.15)",
    minWidth: "320px",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  label: {
    fontSize: "0.9rem",
    fontWeight: "bold",
    color: "#374151",
  },
  input: {
    padding: "8px 10px",
    borderRadius: "8px",
    border: "1px solid #ccc",
    backgroundColor: "#ffffff",
    color: "#1f2937",
    outline: "none",
  },
  button: {
    marginTop: "12px",
    padding: "10px 12px",
    borderRadius: "10px",
    border: "none",
    backgroundColor: "#7F7FD5",
    color: "#fff",
    fontWeight: "bold",
    cursor: "pointer",
  },
  chatWrapper: {
    backgroundColor: "#ffffff",
    width: "900px",
    height: "80vh",
    borderRadius: "16px",
    boxShadow: "0 8px 20px rgba(0,0,0,0.15)",
    display: "flex",
    overflow: "hidden",
  },
  sidebar: {
    width: "280px",
    backgroundColor: "#2C2C54",
    color: "#fff",
    display: "flex",
    flexDirection: "column",
  },
  sidebarHeader: {
    padding: "16px",
    borderBottom: "1px solid rgba(255,255,255,0.1)",
  },
  pendingBox: {
    padding: "10px 12px",
    borderBottom: "1px solid rgba(255,255,255,0.15)",
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  pendingTitle: {
    fontSize: "0.75rem",
    textTransform: "uppercase",
    letterSpacing: "0.08em",
    opacity: 0.9,
    marginBottom: "6px",
  },
  pendingItem: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: "0.8rem",
    marginBottom: "4px",
  },
  pendingAccept: {
    padding: "3px 6px",
    borderRadius: "8px",
    border: "none",
    backgroundColor: "#22C55E",
    color: "#fff",
    fontSize: "0.7rem",
    cursor: "pointer",
  },
  pendingReject: {
    padding: "3px 6px",
    borderRadius: "8px",
    border: "none",
    backgroundColor: "#EF4444",
    color: "#fff",
    fontSize: "0.7rem",
    cursor: "pointer",
  },
  chatList: {
    flex: 1,
    overflowY: "auto",
  },
  chatListItem: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "10px 14px",
    cursor: "pointer",
  },
  chatAvatar: {
    width: "32px",
    height: "32px",
    borderRadius: "50%",
    backgroundColor: "#706FD3",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: "bold",
  },
  chatCard: {
    flex: 1,
    backgroundColor: "#ffffff",
    color: "#1f2937",
    display: "flex",
    flexDirection: "column",
  },
  chatHeader: {
    padding: "16px 20px",
    borderBottom: "1px solid #eee",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  messages: {
    flex: 1,
    padding: "16px",
    overflowY: "auto",
    backgroundColor: "#f5f5f5",
  },
  messageRow: {
    display: "flex",
    marginBottom: "8px",
  },
  messageBubble: {
    maxWidth: "70%",
    padding: "8px 12px",
    borderRadius: "12px",
    boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
    fontSize: "0.9rem",
    color: "#1f2937",
  },
  messageSender: {
    fontWeight: "bold",
    fontSize: "0.8rem",
    marginBottom: "2px",
    color: "#555",
  },
  messageTime: {
    fontSize: "0.7rem",
    color: "#888",
    marginTop: "4px",
    textAlign: "right",
  },
  inputRow: {
    padding: "10px 12px",
    borderTop: "1px solid #eee",
    display: "flex",
    gap: "8px",
  },
  chatInput: {
    flex: 1,
    padding: "8px 10px",
    borderRadius: "20px",
    border: "1px solid #ccc",
    backgroundColor: "#ffffff",
    color: "#1f2937",
    outline: "none",
  },
  sendButton: {
    padding: "8px 16px",
    borderRadius: "20px",
    border: "none",
    backgroundColor: "#7F7FD5",
    color: "#fff",
    fontWeight: "bold",
    cursor: "pointer",
  },
  logoutButton: {
    padding: "8px 14px",
    borderRadius: "12px",
    border: "none",
    backgroundColor: "#FF4B5C",
    color: "#fff",
    fontWeight: "bold",
    cursor: "pointer",
  },
};
