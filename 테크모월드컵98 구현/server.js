/* ============================================================
   토마토월드컵26 (TOMATO WORLD CUP '26) - 1:1 Online Relay Server
   - 정적 파일 서빙 (public/)
   - WebSocket 방 만들기 / 코드 입력 1:1 매칭 + 메시지 릴레이
   배포: npm install && npm start  (PORT 환경변수 지원)
   ============================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav'
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

/* ---------------- Room management ---------------- */
const rooms = new Map(); // code -> { host, guest, createdAt }

function genCode() {
  // 숫자 4자리 (중복 회피)
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.roomCode = null;
  ws.role = null; // 'host' | 'guest'

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    switch (msg.t) {
      case 'create': {
        leaveRoom(ws);
        const code = genCode();
        rooms.set(code, { host: ws, guest: null, createdAt: Date.now() });
        ws.roomCode = code; ws.role = 'host';
        send(ws, { t: 'created', code });
        break;
      }
      case 'join': {
        leaveRoom(ws);
        const code = String(msg.code || '').trim();
        const room = rooms.get(code);
        if (!room) { send(ws, { t: 'join_fail', reason: 'no_room' }); return; }
        if (room.guest) { send(ws, { t: 'join_fail', reason: 'full' }); return; }
        room.guest = ws;
        ws.roomCode = code; ws.role = 'guest';
        send(ws, { t: 'joined', code });
        send(room.host, { t: 'peer_joined' });
        break;
      }
      case 'leave': {
        leaveRoom(ws);
        break;
      }
      default: {
        // 게임 데이터 릴레이 (input / state / event / chat ...)
        const room = rooms.get(ws.roomCode);
        if (!room) return;
        const peer = ws.role === 'host' ? room.guest : room.host;
        send(peer, msg);
      }
    }
  });

  ws.on('close', () => leaveRoom(ws));
  ws.on('error', () => {});
});

function leaveRoom(ws) {
  const code = ws.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  ws.roomCode = null;
  const role = ws.role;
  ws.role = null;
  if (!room) return;
  const peer = role === 'host' ? room.guest : room.host;
  send(peer, { t: 'peer_left' });
  if (role === 'host') {
    // 호스트가 나가면 방 제거
    if (room.guest) { room.guest.roomCode = null; room.guest.role = null; }
    rooms.delete(code);
  } else {
    room.guest = null;
  }
}

/* heartbeat + 오래된 빈 방 정리 */
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) { leaveRoom(ws); ws.terminate(); return; }
    ws.isAlive = false;
    ws.ping();
  });
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.guest && now - room.createdAt > 30 * 60 * 1000) {
      send(room.host, { t: 'room_expired' });
      rooms.delete(code);
    }
  }
}, 30000);

server.listen(PORT, () => {
  console.log(`토마토월드컵26 server running on port ${PORT}`);
});
