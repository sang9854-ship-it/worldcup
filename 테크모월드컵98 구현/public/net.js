/* ============================================================
   NET - WebSocket 클라이언트 (방 만들기 / 코드 입장 / 릴레이)
   ============================================================ */
'use strict';

const Net = (() => {
  let ws = null;
  let handlers = {};
  let connected = false;

  function url() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}`;
  }

  function connect() {
    return new Promise((resolve, reject) => {
      if (connected && ws && ws.readyState === 1) { resolve(); return; }
      try { ws = new WebSocket(url()); } catch (e) { reject(e); return; }
      ws.onopen = () => { connected = true; resolve(); };
      ws.onerror = (e) => { if (!connected) reject(e); };
      ws.onclose = () => {
        connected = false;
        emit('_close', {});
      };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        emit(msg.t, msg);
      };
    });
  }

  function emit(type, msg) {
    if (handlers[type]) handlers[type].forEach(fn => fn(msg));
  }

  function on(type, fn) {
    (handlers[type] = handlers[type] || []).push(fn);
  }

  function off(type) { delete handlers[type]; }

  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  function createRoom() { send({ t: 'create' }); }
  function joinRoom(code) { send({ t: 'join', code }); }
  function leaveRoom() { send({ t: 'leave' }); }
  function isConnected() { return connected; }

  return { connect, on, off, send, createRoom, joinRoom, leaveRoom, isConnected };
})();
