/* ============================================================
   토마토월드컵26 (TOMATO WORLD CUP '26) - 3D Arcade Soccer
   Three.js + WebSocket 1:1 / 바나나킥 / 필살슛 / VS CPU
   ============================================================ */
'use strict';

/* ================= 상수 ================= */
const FIELD_L = 100;            // x 방향 (골대-골대)
const FIELD_W = 64;             // z 방향
const HALF_L = FIELD_L / 2;
const HALF_W = FIELD_W / 2;
const GOAL_W = 10;              // 골대 폭 (아케이드 스타일로 넓게)
const GOAL_H = 3.4;
const PLAYERS_PER_TEAM = 7;     // GK 포함
const GRAVITY = -22;
const HALF_SECONDS = 90;        // 한 하프 실제 90초 (표시는 45분)
const PLAYER_SPEED = 11.5;
const DASH_MULT = 1.42;
const BALL_R = 0.55;

const K = { UP:1, DOWN:2, LEFT:4, RIGHT:8, PASS:16, SHOOT:32, DASH:64 };

const TEAMS = [
  { id:'KOR', name:'대한민국', shirt:0xc8102e, shorts:0x002868, skin:0xf0c8a0, flag:['#c8102e','#ffffff','#002868'] },
  { id:'JPN', name:'일본',     shirt:0x2a52be, shorts:0xffffff, skin:0xf0c8a0, flag:['#ffffff','#bc002d','#ffffff'] },
  { id:'BRA', name:'브라질',   shirt:0xffdf00, shorts:0x009c3b, skin:0xc68642, flag:['#009c3b','#ffdf00','#002776'] },
  { id:'ARG', name:'아르헨티나', shirt:0x75aadb, shorts:0x000000, skin:0xe8b890, flag:['#75aadb','#ffffff','#75aadb'] },
  { id:'FRA', name:'프랑스',   shirt:0x0055a4, shorts:0xffffff, skin:0xe0a878, flag:['#0055a4','#ffffff','#ef4135'] },
  { id:'GER', name:'독일',     shirt:0xffffff, shorts:0x000000, skin:0xf0c8a0, flag:['#000000','#dd0000','#ffce00'] },
  { id:'ITA', name:'이탈리아', shirt:0x0066b2, shorts:0xffffff, skin:0xe8b890, flag:['#009246','#ffffff','#ce2b37'] },
  { id:'ENG', name:'잉글랜드', shirt:0xffffff, shorts:0x10247a, skin:0xf0c8a0, flag:['#ffffff','#ce1124','#ffffff'] },
];

// 포메이션 (x: -1(자기골)~1(상대골) 비율, z: -1~1)
const FORMATION = [
  [-0.92,  0.0 ],   // GK
  [-0.55, -0.55],   // DF
  [-0.55,  0.55],
  [-0.25,  0.0 ],   // MF
  [-0.15, -0.65],
  [-0.15,  0.65],
  [ 0.15,  0.0 ],   // FW
];

/* ================= 입력 (e.code 기반 - 한/영 무관) ================= */
const Input = (() => {
  let mask = 0;
  const MAP = {
    ArrowUp:K.UP, KeyW:K.UP,
    ArrowDown:K.DOWN, KeyS:K.DOWN,
    ArrowLeft:K.LEFT, KeyA:K.LEFT,
    ArrowRight:K.RIGHT, KeyD:K.RIGHT,
    KeyZ:K.PASS,
    KeyX:K.SHOOT, Space:K.SHOOT,
    ShiftLeft:K.DASH, ShiftRight:K.DASH, KeyC:K.DASH,
  };
  function active() { return Game.inMatch(); }
  window.addEventListener('keydown', (e) => {
    const bit = MAP[e.code];
    if (bit !== undefined && active()) {
      e.preventDefault();
      mask |= bit;
    }
  }, { capture:true });
  window.addEventListener('keyup', (e) => {
    const bit = MAP[e.code];
    if (bit !== undefined) {
      e.preventDefault();
      mask &= ~bit;
    }
  }, { capture:true });
  window.addEventListener('blur', () => { mask = 0; });
  return { get: () => mask, reset: () => { mask = 0; } };
})();

/* ================= 사운드 (WebAudio 프로시저럴) ================= */
const Sfx = (() => {
  let ctx = null, crowdGain = null, started = false;
  function init() {
    if (started) return;
    started = true;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    // 관중 소음 (필터 노이즈 루프)
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass'; filt.frequency.value = 500;
    crowdGain = ctx.createGain(); crowdGain.gain.value = 0.0;
    src.connect(filt).connect(crowdGain).connect(ctx.destination);
    src.start();
  }
  function crowd(level) { if (crowdGain) crowdGain.gain.linearRampToValueAtTime(level, ctx.currentTime + 0.5); }
  function env(node, t0, a, peak, dec) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec);
    node.connect(g).connect(ctx.destination);
    return g;
  }
  function kick(power = 1) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.12);
    env(o, t, 0.005, 0.5 * power, 0.15);
    o.start(t); o.stop(t + 0.2);
  }
  function bounce() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine'; o.frequency.setValueAtTime(90, t);
    env(o, t, 0.004, 0.18, 0.08);
    o.start(t); o.stop(t + 0.1);
  }
  function whistle(long = false) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const dur = long ? 0.9 : 0.35;
    const o = ctx.createOscillator();
    o.type = 'square'; o.frequency.value = 2350;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 30;
    const lg = ctx.createGain(); lg.gain.value = 250;
    lfo.connect(lg).connect(o.frequency);
    env(o, t, 0.01, 0.12, dur);
    o.start(t); o.stop(t + dur + 0.1);
    lfo.start(t); lfo.stop(t + dur + 0.1);
  }
  function goal() {
    if (!ctx) return;
    crowd(0.25);
    setTimeout(() => crowd(0.06), 3500);
    const t = ctx.currentTime;
    [523, 659, 784, 1046].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'square'; o.frequency.value = f;
      env(o, t + i * 0.12, 0.01, 0.12, 0.3);
      o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.35);
    });
  }
  function superShot() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(1800, t + 0.4);
    env(o, t, 0.01, 0.25, 0.45);
    o.start(t); o.stop(t + 0.5);
  }
  function chargeTick(level) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square'; o.frequency.value = 300 + level * 700;
    env(o, t, 0.005, 0.05, 0.04);
    o.start(t); o.stop(t + 0.06);
  }
  function catchBall() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle'; o.frequency.value = 220;
    env(o, t, 0.005, 0.2, 0.1);
    o.start(t); o.stop(t + 0.12);
  }
  return { init, crowd, kick, bounce, whistle, goal, superShot, chargeTick, catchBall };
})();

/* ================= 3D 월드 ================= */
const World = (() => {
  let scene, camera, renderer;
  let playerMeshes = [], ballMesh, ballShadow, ringMesh, trailGroup;
  let trailPool = [], trailIdx = 0;

  function makeFieldTexture() {
    const c = document.createElement('canvas');
    c.width = 1120; c.height = 800;       // 140 x 100 유닛, 8px/유닛
    const g = c.getContext('2d');
    const PX = 8, OX = c.width / 2, OY = c.height / 2;
    // 잔디 줄무늬
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 2 ? '#2e8b32' : '#37a33c';
      g.fillRect(i * 80, 0, 80, c.height);
    }
    g.strokeStyle = '#ffffff'; g.lineWidth = 4;
    const X = (x) => OX + x * PX, Y = (z) => OY + z * PX;
    // 외곽선
    g.strokeRect(X(-HALF_L), Y(-HALF_W), FIELD_L * PX, FIELD_W * PX);
    // 센터
    g.beginPath(); g.moveTo(X(0), Y(-HALF_W)); g.lineTo(X(0), Y(HALF_W)); g.stroke();
    g.beginPath(); g.arc(X(0), Y(0), 9.15 * PX, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(X(0), Y(0), 5, 0, Math.PI * 2); g.fill();
    // 페널티 박스 / 골 에어리어
    [[-1, 1], [1, -1]].forEach(([s]) => {
      const gx = s * HALF_L;
      g.strokeRect(Math.min(X(gx), X(gx - s * 16)), Y(-20), 16 * PX, 40 * PX);
      g.strokeRect(Math.min(X(gx), X(gx - s * 5.5)), Y(-9), 5.5 * PX, 18 * PX);
      g.beginPath(); g.arc(X(gx - s * 11), Y(0), 5, 0, Math.PI * 2); g.fill();
      g.beginPath();
      g.arc(X(gx - s * 11), Y(0), 9.15 * PX, s > 0 ? Math.PI * 0.65 : -Math.PI * 0.35, s > 0 ? Math.PI * 1.35 : Math.PI * 0.35);
      g.stroke();
    });
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  function makeCrowdTexture() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#1a2238'; g.fillRect(0, 0, 512, 128);
    const cols = ['#e74c3c','#f1c40f','#3498db','#ecf0f1','#9b59b6','#2ecc71','#e67e22','#f0c8a0'];
    for (let y = 6; y < 128; y += 9) {
      for (let x = 3; x < 512; x += 7) {
        g.fillStyle = cols[(Math.random() * cols.length) | 0];
        g.fillRect(x, y, 4, 5);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping; tex.repeat.x = 6;
    return tex;
  }

  function makeBallTexture() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#111111';
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const ox = (y % 2) * 16;
        g.beginPath();
        g.arc(16 + x * 32 + ox, 16 + y * 32, 9, 0, Math.PI * 2);
        g.fill();
      }
    return new THREE.CanvasTexture(c);
  }

  function makeNetTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1.5;
    for (let i = 0; i <= 64; i += 8) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function buildGoal(sign) {
    const grp = new THREE.Group();
    const postMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const r = 0.13;
    const post = new THREE.CylinderGeometry(r, r, GOAL_H, 8);
    [-GOAL_W / 2, GOAL_W / 2].forEach(z => {
      const m = new THREE.Mesh(post, postMat);
      m.position.set(0, GOAL_H / 2, z);
      grp.add(m);
    });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL_W + r * 2, 8), postMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(0, GOAL_H, 0);
    grp.add(bar);
    // 그물
    const netTex = makeNetTexture();
    const netMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const depth = 2.2;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_W, GOAL_H), netMat);
    back.rotation.y = Math.PI / 2;
    back.position.set(sign * depth, GOAL_H / 2, 0);
    grp.add(back);
    [-GOAL_W / 2, GOAL_W / 2].forEach(z => {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(depth, GOAL_H), netMat);
      side.position.set(sign * depth / 2, GOAL_H / 2, z);
      grp.add(side);
    });
    const top = new THREE.Mesh(new THREE.PlaneGeometry(depth, GOAL_W), netMat);
    top.rotation.z = Math.PI / 2; top.rotation.y = Math.PI / 2;
    top.position.set(sign * depth / 2, GOAL_H, 0);
    grp.add(top);
    grp.position.x = sign * HALF_L;
    return grp;
  }

  function buildPlayerMesh(team, isGK) {
    const grp = new THREE.Group();
    const shirt = isGK ? 0x222222 + ((team.shirt & 0xfefefe) >> 1) : team.shirt;
    const shirtC = isGK ? 0x00a86b : team.shirt;
    const shirtMat = new THREE.MeshLambertMaterial({ color: shirtC });
    const shortsMat = new THREE.MeshLambertMaterial({ color: isGK ? 0x111111 : team.shorts });
    const skinMat = new THREE.MeshLambertMaterial({ color: team.skin });
    // 몸통
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 0.6), shirtMat);
    body.position.y = 1.45; grp.add(body);
    // 머리
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), skinMat);
    head.position.y = 2.3; grp.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshLambertMaterial({ color: 0x2a1a0a }));
    hair.position.y = 2.34; grp.add(hair);
    // 팔
    const armGeo = new THREE.BoxGeometry(0.22, 0.85, 0.22);
    const armL = new THREE.Mesh(armGeo, shirtMat); armL.position.set(0, 1.4, -0.62); grp.add(armL);
    const armR = new THREE.Mesh(armGeo, shirtMat); armR.position.set(0, 1.4, 0.62); grp.add(armR);
    // 반바지
    const hip = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.35, 0.62), shortsMat);
    hip.position.y = 0.82; grp.add(hip);
    // 다리 (피벗 그룹으로 스윙 애니메이션)
    const legGeo = new THREE.BoxGeometry(0.26, 0.7, 0.26);
    const mkLeg = (z) => {
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.7, z);
      const leg = new THREE.Mesh(legGeo, skinMat);
      leg.position.y = -0.35;
      pivot.add(leg);
      grp.add(pivot);
      return pivot;
    };
    const legL = mkLeg(-0.22), legR = mkLeg(0.22);
    grp.userData = { legL, legR, body, animT: Math.random() * 10 };
    grp.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return grp;
  }

  function init(canvas) {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a1430);
    scene.fog = new THREE.Fog(0x0a1430, 120, 260);

    camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.5, 400);
    camera.position.set(0, 42, 52);
    camera.lookAt(0, 0, 0);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setSize(innerWidth, innerHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    // 조명
    scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x2e5c30, 0.85));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(-40, 70, 40);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -80; sun.shadow.camera.right = 80;
    sun.shadow.camera.top = 80; sun.shadow.camera.bottom = -80;
    scene.add(sun);

    // 필드
    const field = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 100),
      new THREE.MeshLambertMaterial({ map: makeFieldTexture() })
    );
    field.rotation.x = -Math.PI / 2;
    field.receiveShadow = true;
    scene.add(field);

    // 관중석
    const crowdTex = makeCrowdTexture();
    const standMat = new THREE.MeshLambertMaterial({ map: crowdTex });
    const mkStand = (w, rotY, x, z) => {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(w, 14), standMat);
      s.position.set(x, 7.5, z);
      s.rotation.y = rotY;
      s.rotation.x = rotY === 0 || Math.abs(rotY) === Math.PI ? -0.25 * Math.sign(z) : 0;
      scene.add(s);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(rotY === 0 || Math.abs(rotY) === Math.PI ? w : 1.2, 1.4, rotY === 0 || Math.abs(rotY) === Math.PI ? 1.2 : w),
        new THREE.MeshLambertMaterial({ color: 0x3a4a6a }));
      wall.position.set(x * 0.93, 0.7, z * 0.93);
      scene.add(wall);
    };
    mkStand(150, 0, 0, -54);
    mkStand(150, Math.PI, 0, 54);
    mkStand(106, Math.PI / 2, -74, 0);
    mkStand(106, -Math.PI / 2, 74, 0);

    // 골대
    scene.add(buildGoal(-1));
    scene.add(buildGoal(1));

    // 공
    ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R, 14, 12),
      new THREE.MeshLambertMaterial({ map: makeBallTexture() })
    );
    ballMesh.castShadow = true;
    scene.add(ballMesh);
    ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_R, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 })
    );
    ballShadow.rotation.x = -Math.PI / 2;
    scene.add(ballShadow);

    // 조작중인 선수 표시 링
    ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.25, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.05;
    scene.add(ringMesh);

    // 필살슛 트레일 파티클
    trailGroup = new THREE.Group();
    scene.add(trailGroup);
    for (let i = 0; i < 40; i++) {
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 6, 5),
        new THREE.MeshBasicMaterial({ color: 0xffa500, transparent: true, opacity: 0 })
      );
      trailGroup.add(p);
      trailPool.push(p);
    }

    window.addEventListener('resize', () => {
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(innerWidth, innerHeight);
    });
  }

  function createPlayers(homeTeam, awayTeam) {
    playerMeshes.forEach(m => scene.remove(m));
    playerMeshes = [];
    for (let i = 0; i < PLAYERS_PER_TEAM * 2; i++) {
      const team = i < PLAYERS_PER_TEAM ? homeTeam : awayTeam;
      const isGK = i % PLAYERS_PER_TEAM === 0;
      const mesh = buildPlayerMesh(team, isGK);
      scene.add(mesh);
      playerMeshes.push(mesh);
    }
  }

  function spawnTrail(pos, superShot) {
    const p = trailPool[trailIdx++ % trailPool.length];
    p.position.copy(pos);
    p.material.color.setHex(superShot ? (Math.random() > 0.5 ? 0xff4500 : 0xffd700) : 0xffffff);
    p.material.opacity = superShot ? 0.9 : 0.4;
    p.scale.setScalar(superShot ? 1 + Math.random() * 0.5 : 0.5);
    p.userData.life = 1;
  }

  function updateTrails(dt) {
    trailPool.forEach(p => {
      if (p.userData.life > 0) {
        p.userData.life -= dt * 2.2;
        p.material.opacity = Math.max(0, p.userData.life * 0.9);
        p.scale.multiplyScalar(0.95);
      }
    });
  }

  let shakeT = 0;
  function shake(amount) { shakeT = amount; }

  function updateCamera(ballPos, dt) {
    const tx = Math.max(-28, Math.min(28, ballPos.x * 0.78));
    const tz = 46 + Math.max(-6, Math.min(6, ballPos.z * 0.12));
    camera.position.x += (tx - camera.position.x) * Math.min(1, dt * 3.2);
    camera.position.z += (tz - camera.position.z) * Math.min(1, dt * 3);
    camera.position.y = 38;
    let lx = camera.position.x * 0.55 + ballPos.x * 0.3;
    let lz = ballPos.z * 0.25;
    if (shakeT > 0) {
      shakeT -= dt;
      lx += (Math.random() - 0.5) * shakeT * 6;
      lz += (Math.random() - 0.5) * shakeT * 6;
    }
    camera.lookAt(lx, 0, lz);
  }

  function render() { renderer.render(scene, camera); }

  return {
    init, createPlayers, render, updateCamera, spawnTrail, updateTrails, shake,
    get playerMeshes() { return playerMeshes; },
    get ballMesh() { return ballMesh; },
    get ballShadow() { return ballShadow; },
    get ringMesh() { return ringMesh; },
  };
})();

/* ================= 게임 시뮬레이션 ================= */
const Game = (() => {
  // 상태
  let mode = 'menu';          // menu | local | host | guest
  let state = 'idle';         // idle | kickoff | play | goal | restart | halftime | fulltime
  let stateT = 0;
  let half = 1;               // 1 | 2 | 3(골든골)
  let matchT = 0;             // 하프 내 경과(초)
  let score = [0, 0];
  let homeTeam = TEAMS[0], awayTeam = TEAMS[2];
  let events = [];            // 호스트 -> 게스트 전달용 이벤트 큐

  // 선수: { x, z, vx, vz, face, team(0/1), gk, slideT, kickCd, anim }
  let players = [];
  // 공
  let ball = { x:0, y:BALL_R, z:0, vx:0, vy:0, vz:0, spin:0, owner:-1, superShot:false, shotBy:-1, lastTouchTeam:0 };
  let ctrl = [3, 10];         // 각 팀의 조작(또는 AI 주요) 선수 인덱스
  let prevMask = [0, 0];
  let charge = [0, 0];        // 슛 차지 (팀별)
  let chargeTickT = [0, 0];
  let gkHold = -1, gkHoldT = 0;
  let suddenDeath = false;

  // 게스트 보간용
  let snapA = null, snapB = null, snapT = 0;

  /* ---------- 유틸 ---------- */
  const dist2 = (a, b) => { const dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; };
  function attackSign(team) { return team === 0 ? 1 : -1; } // home은 +x 골 공격

  function formationPos(i) {
    const team = i < PLAYERS_PER_TEAM ? 0 : 1;
    const fi = i % PLAYERS_PER_TEAM;
    const s = attackSign(team);
    // FORMATION x: -1(자기골)~1(상대골) -> 자기 골은 -s * HALF_L 방향
    return { x: FORMATION[fi][0] * HALF_L * s, z: FORMATION[fi][1] * HALF_W * 0.9 };
  }

  function resetPositions(kickoffTeam) {
    players = [];
    for (let i = 0; i < PLAYERS_PER_TEAM * 2; i++) {
      const team = i < PLAYERS_PER_TEAM ? 0 : 1;
      const fp = formationPos(i);
      let x = fp.x, z = fp.z;
      // 킥오프 팀 FW는 센터로
      if (team === kickoffTeam && i % PLAYERS_PER_TEAM === 6) { x = attackSign(team) * -1.5; z = 0; }
      else if (team !== kickoffTeam) x = Math.abs(x) < 8 ? x + attackSign(team) * -10 : x; // 센터서클 밖
      players.push({ x, z, vx:0, vz:0, face: attackSign(team) > 0 ? 0 : Math.PI, team, gk: i % PLAYERS_PER_TEAM === 0, slideT:0, kickCd:0, anim:0 });
    }
    ball = { x: attackSign(kickoffTeam) * -0.01, y:BALL_R, z:0, vx:0, vy:0, vz:0, spin:0, owner: kickoffTeam * PLAYERS_PER_TEAM + 6, superShot:false, shotBy:-1, lastTouchTeam:kickoffTeam };
    ctrl = [nearestToBall(0), nearestToBall(1)];
    charge = [0, 0];
    gkHold = -1;
  }

  function nearestToBall(team, excludeGK = false) {
    let best = -1, bd = 1e9;
    const s = team * PLAYERS_PER_TEAM;
    for (let i = s + (excludeGK ? 1 : 0); i < s + PLAYERS_PER_TEAM; i++) {
      const d = dist2(players[i], ball);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /* ---------- 경기 흐름 ---------- */
  function startMatch(m, home, away) {
    mode = m;
    homeTeam = home; awayTeam = away;
    World.createPlayers(home, away);
    score = [0, 0]; half = 1; matchT = 0; suddenDeath = false;
    UI.setTeams(home, away);
    UI.showHUD(true);
    Sfx.init(); Sfx.crowd(0.06);
    beginKickoff(0);
  }

  function beginKickoff(team) {
    resetPositions(team);
    state = 'kickoff'; stateT = 1.6;
    UI.announce(half === 1 ? '전반전' : half === 2 ? '후반전' : '연장 골든골', 1400);
    pushEv('whistle');
    Sfx.whistle();
  }

  function onGoal(scoringTeam) {
    score[scoringTeam]++;
    state = 'goal'; stateT = 3.2;
    UI.announce('GOAL!!', 2800);
    UI.setScore(score);
    World.shake(0.6);
    pushEv('goal');
    Sfx.goal();
    if (suddenDeath) { endMatch(); return; }
  }

  function endHalf() {
    if (half === 1) {
      half = 2; matchT = 0;
      state = 'halftime'; stateT = 2.5;
      UI.announce('하프타임', 2200);
      pushEv('whistle_long');
      Sfx.whistle(true);
    } else if (half === 2) {
      if (score[0] !== score[1]) { endMatch(); return; }
      {
        half = 3; matchT = 0; suddenDeath = true;
        state = 'halftime'; stateT = 2.2;
        UI.announce('연장 골든골!', 2000);
        Sfx.whistle(true);
      }
    } else {
      endMatch(); // 골든골에도 무승부 -> 종료
    }
  }

  function endMatch() {
    state = 'fulltime'; stateT = 2.0;
    UI.announce('경기 종료', 1800);
    pushEv('whistle_long');
    Sfx.whistle(true);
  }

  function pushEv(e) { if (mode === 'host') events.push(e); }

  /* ---------- 입력 처리 ---------- */
  function handleTeamInput(team, mask, dt) {
    const edge = mask & ~prevMask[team];
    const ci = ctrl[team];
    const p = players[ci];
    if (!p) return;

    // 이동
    let mx = 0, mz = 0;
    if (mask & K.LEFT) mx -= 1;
    if (mask & K.RIGHT) mx += 1;
    if (mask & K.UP) mz -= 1;
    if (mask & K.DOWN) mz += 1;
    const moving = mx || mz;
    if (moving && p.slideT <= 0) {
      const len = Math.hypot(mx, mz);
      const spd = PLAYER_SPEED * ((mask & K.DASH) ? DASH_MULT : 1) * (ball.owner === ci ? 0.88 : 1);
      p.vx = (mx / len) * spd;
      p.vz = (mz / len) * spd;
      p.face = Math.atan2(-(mz / len), mx / len);
    } else if (p.slideT <= 0) {
      p.vx *= 0.8; p.vz *= 0.8;
    }

    const hasBall = ball.owner === ci;

    // 슛 차지
    if (hasBall && (mask & K.SHOOT)) {
      charge[team] = Math.min(1, charge[team] + dt * 1.4);
      chargeTickT[team] -= dt;
      if (chargeTickT[team] <= 0) { chargeTickT[team] = 0.09; if (team === myTeam() || mode === 'local') Sfx.chargeTick(charge[team]); }
    }
    // 슛 발사 (release)
    if (hasBall && (prevMask[team] & K.SHOOT) && !(mask & K.SHOOT)) {
      doShoot(ci, charge[team], mask);
      charge[team] = 0;
    }
    if (!hasBall) charge[team] = 0;

    // 공중볼 발리/헤딩
    if ((edge & K.SHOOT) && !hasBall && ball.owner === -1 && ball.y > 1.0) {
      const d = dist2(p, ball);
      if (d < 3.5 * 3.5) doVolley(ci);
    }

    // 패스 / 태클
    if (edge & K.PASS) {
      if (hasBall) doPass(ci, mx, mz);
      else if (p.slideT <= 0 && p.kickCd <= 0) {
        // 슬라이딩 태클
        p.slideT = 0.42;
        p.kickCd = 0.75;
        const len = moving ? Math.hypot(mx, mz) : 1;
        const dx = moving ? mx / len : Math.cos(p.face);
        const dz = moving ? mz / len : -Math.sin(p.face);
        p.vx = dx * PLAYER_SPEED * 1.9;
        p.vz = dz * PLAYER_SPEED * 1.9;
      }
    }

    // 비행중인 공 커브 조작 (바나나킥) - 슛 찬 사람 팀만
    if (ball.owner === -1 && ball.shotBy >= 0 && Math.floor(ball.shotBy / PLAYERS_PER_TEAM) === team) {
      let curve = 0;
      // 진행방향 기준 좌/우가 아니라 화면 기준 위/아래(z) + 좌/우 모두 허용: 속도에 수직인 성분으로 적용
      if (mask & K.LEFT) curve -= 1;
      if (mask & K.RIGHT) curve += 1;
      if (mask & K.UP) curve -= 0.7;
      if (mask & K.DOWN) curve += 0.7;
      ball.spin += curve * dt * (ball.superShot ? 4.2 : 3.0);
      ball.spin = Math.max(-3.5, Math.min(3.5, ball.spin));
    }

    prevMask[team] = mask;
  }

  function doShoot(pi, power, mask) {
    const p = players[pi];
    const team = p.team;
    const s = attackSign(team);
    const isSuper = power >= 0.95;
    const goalX = s * HALF_L;
    // 조준: 상하 입력으로 골 좌우 조절
    let aimZ = 0;
    if (mask & K.UP) aimZ = -GOAL_W * 0.42;
    if (mask & K.DOWN) aimZ = GOAL_W * 0.42;
    const dx = goalX - ball.x, dz = aimZ - ball.z;
    const d = Math.hypot(dx, dz) || 1;
    const spd = 26 + power * (isSuper ? 30 : 22);
    ball.owner = -1;
    ball.vx = (dx / d) * spd;
    ball.vz = (dz / d) * spd;
    ball.vy = isSuper ? 4.5 : 6.5 + power * 5.5;
    ball.spin = 0;
    ball.superShot = isSuper;
    ball.shotBy = pi;
    ball.lastTouchTeam = team;
    p.kickCd = 0.3;
    pushEv(isSuper ? 'super' : 'kick');
    if (isSuper) { Sfx.superShot(); World.shake(0.25); } else Sfx.kick(1);
  }

  function doVolley(pi) {
    const p = players[pi];
    const s = attackSign(p.team);
    const goalX = s * HALF_L;
    const dx = goalX - ball.x, dz = 0 - ball.z;
    const d = Math.hypot(dx, dz) || 1;
    const spd = 30;
    ball.vx = (dx / d) * spd;
    ball.vz = (dz / d) * spd;
    ball.vy = 3.5;
    ball.spin = 0;
    ball.superShot = false;
    ball.shotBy = pi;
    ball.lastTouchTeam = p.team;
    p.kickCd = 0.4;
    pushEv('kick');
    Sfx.kick(1);
  }

  function doPass(pi, mx, mz) {
    const p = players[pi];
    const team = p.team;
    const s = attackSign(team);
    // 방향 입력이 있으면 그 방향 우선, 없으면 전방 가장 좋은 동료
    let dirX = mx, dirZ = mz;
    if (!mx && !mz) { dirX = s; dirZ = 0; }
    const dl = Math.hypot(dirX, dirZ);
    dirX /= dl; dirZ /= dl;
    let best = -1, bestScore = -1e9;
    const st = team * PLAYERS_PER_TEAM;
    for (let i = st; i < st + PLAYERS_PER_TEAM; i++) {
      if (i === pi) continue;
      const q = players[i];
      const dx = q.x - p.x, dz = q.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 2 || d > 45) continue;
      const dot = (dx / d) * dirX + (dz / d) * dirZ;
      if (dot < 0.25) continue;
      const sc = dot * 30 - d * 0.4 + (q.gk ? -50 : 0);
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    ball.owner = -1;
    ball.shotBy = -1;
    ball.superShot = false;
    ball.lastTouchTeam = team;
    if (best >= 0) {
      const q = players[best];
      // 리드 패스
      const tx = q.x + q.vx * 0.25, tz = q.z + q.vz * 0.25;
      const dx = tx - ball.x, dz = tz - ball.z;
      const d = Math.hypot(dx, dz) || 1;
      const spd = Math.min(34, 16 + d * 0.65);
      ball.vx = (dx / d) * spd; ball.vz = (dz / d) * spd;
      ball.vy = d > 22 ? 5 : 1.5;
      ctrl[team] = best;
    } else {
      ball.vx = dirX * 20; ball.vz = dirZ * 20; ball.vy = 1.5;
    }
    ball.spin = 0;
    p.kickCd = 0.25;
    pushEv('kick');
    Sfx.kick(0.7);
  }

  /* ---------- AI ---------- */
  function aiTeam(team, dt) {
    const st = team * PLAYERS_PER_TEAM;
    const s = attackSign(team);
    const chaser = nearestToBall(team, true);
    for (let i = st; i < st + PLAYERS_PER_TEAM; i++) {
      const p = players[i];
      const isCtrl = (mode !== 'guest') && isHumanTeam(team) && i === ctrl[team];
      if (isCtrl) continue;          // 사람이 조작
      if (p.slideT > 0) continue;
      if (p.gk) { aiGK(i, dt); continue; }

      let tx, tz, spd = PLAYER_SPEED * 0.92;
      if (ball.owner === i) {
        // 드리블 -> 골 방향, 슛/패스 판단
        tx = s * HALF_L; tz = ball.z * 0.5;
        spd = PLAYER_SPEED * 0.86;
        const goalDist = Math.abs(s * HALF_L - p.x);
        // 근처 적 압박?
        let pressed = false;
        const ot = (1 - team) * PLAYERS_PER_TEAM;
        for (let j = ot; j < ot + PLAYERS_PER_TEAM; j++) {
          if (dist2(players[j], p) < 16) { pressed = true; break; }
        }
        if (goalDist < 26 && Math.abs(p.z) < 24 && p.kickCd <= 0) {
          aiShoot(i, goalDist < 16 ? 0.7 : 1.0);
        } else if (pressed && p.kickCd <= 0 && Math.random() < 0.04) {
          doPass(i, s, 0);
        }
      } else if (i === chaser && (ball.owner === -1 || Math.floor(ball.owner / PLAYERS_PER_TEAM) !== team)) {
        // 볼 추격
        tx = ball.x + ball.vx * 0.18; tz = ball.z + ball.vz * 0.18;
        spd = PLAYER_SPEED * (Math.floor(ball.owner / PLAYERS_PER_TEAM) === 1 - team ? 1.02 : 0.98);
        // 상대 보유자 근처에서 태클
        if (ball.owner >= 0 && dist2(p, players[ball.owner]) < 3.2 && p.kickCd <= 0 && Math.random() < 0.06) {
          p.slideT = 0.42; p.kickCd = 0.9;
          const q = players[ball.owner];
          const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz) || 1;
          p.vx = (dx / d) * PLAYER_SPEED * 1.9;
          p.vz = (dz / d) * PLAYER_SPEED * 1.9;
          continue;
        }
      } else {
        // 포메이션 유지 + 볼 따라 이동
        const fp = formationPos(i);
        tx = fp.x + ball.x * 0.35;
        tz = fp.z + ball.z * 0.3;
        tx = Math.max(-HALF_L + 2, Math.min(HALF_L - 2, tx));
        spd = PLAYER_SPEED * 0.8;
      }
      moveToward(p, tx, tz, spd, dt);
    }
  }

  function aiShoot(pi, power) {
    const p = players[pi];
    // AI도 가끔 필살슛
    const pw = Math.random() < 0.18 ? 1.0 : power * (0.7 + Math.random() * 0.3);
    const mask = Math.random() < 0.5 ? K.UP : (Math.random() < 0.5 ? K.DOWN : 0);
    doShoot(pi, pw, mask);
    // AI 바나나킥: 살짝 스핀
    if (Math.random() < 0.5) ball.spin = (Math.random() - 0.5) * 3;
  }

  function aiGK(i, dt) {
    const p = players[i];
    const team = p.team;
    const s = attackSign(team);
    const gx = -s * (HALF_L - 1.5);
    let tz = Math.max(-GOAL_W * 0.55, Math.min(GOAL_W * 0.55, ball.z * 0.65));
    let tx = gx;
    let spd = PLAYER_SPEED * 0.85;
    // 볼이 우리 진영 깊숙히 + 가까우면 적극 수비
    const ballComing = Math.sign(ball.vx) === -s && Math.abs(ball.x - gx) < 30;
    if (ballComing && ball.owner === -1) {
      // 다이빙 - 예측 z
      const t = Math.abs((gx - ball.x) / (ball.vx || 1));
      const predZ = ball.z + ball.vz * t + ball.spin * t * t * 2;
      tz = Math.max(-GOAL_W * 0.7, Math.min(GOAL_W * 0.7, predZ));
      spd = PLAYER_SPEED * 1.35;
    }
    if (ball.owner === -1 && Math.abs(ball.x - gx) < 8 && Math.abs(ball.z) < GOAL_W && ball.y < 2) {
      tx = ball.x; tz = ball.z; spd = PLAYER_SPEED * 1.3;
    }
    moveToward(p, tx, tz, spd, dt);
    // 캐칭
    if (ball.owner === -1 && gkHold < 0) {
      const dx = ball.x - p.x, dz = ball.z - p.z;
      const reach = ball.superShot ? 1.15 : 2.1;
      if (dx * dx + dz * dz < reach * reach && ball.y < 2.7) {
        if (ball.superShot && Math.random() < 0.45) {
          // 필살슛 펀칭(쳐내기)
          ball.vx = s * 18 + (Math.random() - 0.5) * 10;
          ball.vz = (Math.random() - 0.5) * 16;
          ball.vy = 7;
          ball.superShot = false; ball.shotBy = -1; ball.spin = 0;
          pushEv('catch'); Sfx.catchBall();
        } else {
          ball.owner = i; ball.superShot = false; ball.shotBy = -1; ball.spin = 0;
          gkHold = i; gkHoldT = 1.3;
          ball.lastTouchTeam = team;
          pushEv('catch'); Sfx.catchBall();
        }
      }
    }
  }

  function moveToward(p, tx, tz, spd, dt) {
    const dx = tx - p.x, dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.6) {
      p.vx = (dx / d) * spd;
      p.vz = (dz / d) * spd;
      p.face = Math.atan2(-(dz / d), dx / d);
    } else { p.vx *= 0.7; p.vz *= 0.7; }
  }

  function isHumanTeam(team) {
    if (mode === 'local') return team === 0;
    if (mode === 'host') return true;   // 0=호스트(사람), 1=게스트(사람, 원격입력)
    return false;
  }

  function myTeam() { return mode === 'guest' ? 1 : 0; }

  /* ---------- 물리/판정 ---------- */
  function simPlayers(dt) {
    players.forEach((p, i) => {
      if (p.slideT > 0) p.slideT -= dt;
      if (p.kickCd > 0) p.kickCd -= dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      if (p.slideT > 0) { p.vx *= 0.93; p.vz *= 0.93; }
      p.x = Math.max(-HALF_L - 4, Math.min(HALF_L + 4, p.x));
      p.z = Math.max(-HALF_W - 3, Math.min(HALF_W + 3, p.z));
      p.anim += Math.hypot(p.vx, p.vz) * dt;
    });
  }

  function simBall(dt) {
    if (ball.owner >= 0) {
      // 드리블: 보유자 앞에 위치
      const p = players[ball.owner];
      const ahead = gkHold === ball.owner ? 0 : 1.15;
      ball.x = p.x + Math.cos(p.face) * ahead;
      ball.z = p.z - Math.sin(p.face) * ahead;
      ball.y = BALL_R;
      ball.vx = p.vx; ball.vz = p.vz; ball.vy = 0;
      return;
    }
    // 마그누스(바나나) 커브: 속도에 수직 방향 가속
    const sp = Math.hypot(ball.vx, ball.vz);
    if (sp > 1 && ball.spin !== 0) {
      const nx = -ball.vz / sp, nz = ball.vx / sp;
      ball.vx += nx * ball.spin * dt * 10;
      ball.vz += nz * ball.spin * dt * 10;
    }
    ball.vy += GRAVITY * dt * (ball.superShot ? 0.45 : 1);
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.z += ball.vz * dt;
    // 지면 바운드
    if (ball.y < BALL_R) {
      ball.y = BALL_R;
      if (Math.abs(ball.vy) > 2) { ball.vy = -ball.vy * 0.55; pushEv('bounce'); Sfx.bounce(); }
      else ball.vy = 0;
      ball.vx *= 0.985; ball.vz *= 0.985;
    }
    // 지면 마찰
    if (ball.y <= BALL_R + 0.01) {
      ball.vx *= (1 - dt * 1.1);
      ball.vz *= (1 - dt * 1.1);
      ball.spin *= (1 - dt * 2);
    }
    // 크로스바/포스트 간단 처리: 골 범위 밖에서 골라인 넘으면 아웃처리에서 걸러짐

    // 볼 획득
    if (state === 'play') {
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.kickCd > 0) continue;
        if (ball.shotBy === i && Math.hypot(ball.vx, ball.vz) > 8) continue;
        const dx = ball.x - p.x, dz = ball.z - p.z;
        const r = p.slideT > 0 ? 1.6 : 1.1;
        if (dx * dx + dz * dz < r * r && ball.y < 1.6) {
          const speed = Math.hypot(ball.vx, ball.vz);
          // 빠른 공은 트래핑 확률
          if (speed > 30 && Math.random() < 0.4) {
            ball.vx *= 0.3; ball.vz *= 0.3; ball.vy = 3;
            continue;
          }
          ball.owner = i;
          ball.superShot = false; ball.shotBy = -1; ball.spin = 0;
          ball.lastTouchTeam = p.team;
          if (isHumanTeam(p.team) || mode === 'guest') ctrl[p.team] = i;
          if (p.slideT > 0) { p.slideT = 0; }
          break;
        }
      }
    }
    // 태클로 보유자 뺏기
    if (ball.owner >= 0 && gkHold !== ball.owner) {
      const holder = players[ball.owner];
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.team === holder.team || p.slideT <= 0) continue;
        if (dist2(p, holder) < 2.1) {
          // 스틸! 공 튕겨나감
          ball.owner = -1;
          ball.vx = p.vx * 0.6 + (Math.random() - 0.5) * 6;
          ball.vz = p.vz * 0.6 + (Math.random() - 0.5) * 6;
          ball.vy = 2.5;
          ball.lastTouchTeam = p.team;
          p.slideT = 0; p.kickCd = 0.35;
          pushEv('kick'); Sfx.kick(0.5);
          break;
        }
      }
    }
  }

  function checkGoalAndOut() {
    if (state !== 'play') return;
    // 골 판정
    if (Math.abs(ball.x) > HALF_L && Math.abs(ball.z) < GOAL_W / 2 && ball.y < GOAL_H) {
      const scoringTeam = ball.x > 0 ? 0 : 1;  // +x 골대 = home의 공격 골대
      onGoal(scoringTeam);
      return;
    }
    // 아웃 오브 바운드
    if (Math.abs(ball.x) > HALF_L + 2.5 || Math.abs(ball.z) > HALF_W + 1) {
      const sideOut = Math.abs(ball.z) > HALF_W + 1;
      const toTeam = 1 - ball.lastTouchTeam;
      state = 'restart'; stateT = 1.0;
      pushEv('whistle'); Sfx.whistle();
      let bx, bz;
      if (sideOut) {
        bx = Math.max(-HALF_L + 4, Math.min(HALF_L - 4, ball.x));
        bz = Math.sign(ball.z) * (HALF_W - 1);
        UI.announce('스로인', 800);
      } else {
        const defTeam = ball.x > 0 ? 0 : 1; // +x쪽은 home이 공격하는 골 -> 수비팀은 away(1)...
        // +x 골라인: away(1)의 진영. away가 마지막터치 -> 코너(home), home이 마지막터치 -> 골킥(away)
        const goalSideTeam = ball.x > 0 ? 1 : 0;
        if (ball.lastTouchTeam === goalSideTeam) {
          // 코너킥
          bx = Math.sign(ball.x) * (HALF_L - 2);
          bz = Math.sign(ball.z || 1) * (HALF_W - 2);
          UI.announce('코너킥', 800);
        } else {
          // 골킥
          bx = Math.sign(ball.x) * (HALF_L - 8);
          bz = 0;
          UI.announce('골킥', 800);
        }
      }
      ball.x = bx; ball.z = bz; ball.y = BALL_R;
      ball.vx = ball.vy = ball.vz = 0; ball.spin = 0;
      ball.superShot = false; ball.shotBy = -1;
      // 가까운 toTeam 선수에게 소유권
      const ni = nearestToBall(toTeam, true);
      const np = players[ni];
      np.x = ball.x - attackSign(toTeam) * 1.2; np.z = ball.z;
      ball.owner = ni;
      ball.lastTouchTeam = toTeam;
      ctrl[toTeam] = ni;
    }
  }

  /* ---------- 메인 시뮬 스텝 (host/local) ---------- */
  function simStep(dt, maskHome, maskAway) {
    stateT -= dt;
    switch (state) {
      case 'kickoff':
        if (stateT <= 0) { state = 'play'; pushEv('whistle'); Sfx.whistle(); }
        break;
      case 'goal':
        if (stateT <= 0) beginKickoff(ball.x > 0 ? 1 : 0);
        break;
      case 'halftime':
        if (stateT <= 0) beginKickoff(half === 2 ? 1 : 0);
        break;
      case 'restart':
        if (stateT <= 0) state = 'play';
        break;
      case 'fulltime':
        if (stateT <= 0) { UI.showResult(score, homeTeam, awayTeam, mode); state = 'idle'; }
        return;
    }

    if (state === 'play') {
      matchT += dt;
      const limit = half === 3 ? 60 : HALF_SECONDS;
      if (matchT >= limit) { endHalf(); }
    }

    if (state === 'play' || state === 'kickoff' || state === 'restart') {
      // 입력
      if (mode === 'local') {
        handleTeamInput(0, maskHome, dt);
        aiTeam(1, dt);
        aiAssistHuman(0, dt);
      } else if (mode === 'host') {
        handleTeamInput(0, maskHome, dt);
        handleTeamInput(1, maskAway, dt);
        aiAssistHuman(0, dt);
        aiAssistHuman(1, dt);
      }
      // GK 홀드 -> 펀트
      if (gkHold >= 0) {
        gkHoldT -= dt;
        if (gkHoldT <= 0) {
          const p = players[gkHold];
          const s = attackSign(p.team);
          ball.owner = -1;
          ball.vx = s * 30; ball.vz = (Math.random() - 0.5) * 14; ball.vy = 11;
          ball.shotBy = -1; ball.lastTouchTeam = p.team;
          p.kickCd = 0.5;
          gkHold = -1;
          pushEv('kick'); Sfx.kick(1);
        }
      }
      simPlayers(dt);
      simBall(dt);
      checkGoalAndOut();
      // 조작 선수 자동 전환 (볼 없을때 가장 가까운 선수)
      [0, 1].forEach(team => {
        if (!isHumanTeam(team)) return;
        if (ball.owner >= 0 && Math.floor(ball.owner / PLAYERS_PER_TEAM) === team) {
          if (!players[ball.owner].gk || gkHold < 0) ctrl[team] = ball.owner;
        } else if (ball.owner < 0 || Math.floor(ball.owner / PLAYERS_PER_TEAM) !== team) {
          const cur = players[ctrl[team]];
          const near = nearestToBall(team, true);
          if (near !== ctrl[team] && dist2(players[near], ball) < dist2(cur, ball) * 0.55) ctrl[team] = near;
        }
      });
    }
  }

  // 사람팀의 비조작 선수 AI
  function aiAssistHuman(team, dt) {
    const st = team * PLAYERS_PER_TEAM;
    const chaser = nearestToBall(team, true);
    for (let i = st; i < st + PLAYERS_PER_TEAM; i++) {
      if (i === ctrl[team]) continue;
      const p = players[i];
      if (p.slideT > 0) continue;
      if (p.gk) { aiGK(i, dt); continue; }
      const fp = formationPos(i);
      let tx = fp.x + ball.x * 0.35;
      let tz = fp.z + ball.z * 0.3;
      let spd = PLAYER_SPEED * 0.8;
      // 상대가 볼 보유시 추격자 한 명
      const oppHas = ball.owner >= 0 && Math.floor(ball.owner / PLAYERS_PER_TEAM) !== team;
      if (oppHas && i === chaser && i !== ctrl[team]) {
        tx = ball.x; tz = ball.z; spd = PLAYER_SPEED * 0.95;
      }
      tx = Math.max(-HALF_L + 2, Math.min(HALF_L - 2, tx));
      moveToward(p, tx, tz, spd, dt);
    }
  }

  /* ---------- 네트워크 ---------- */
  let netAccum = 0;
  function buildSnapshot() {
    const r2 = v => Math.round(v * 50) / 50;
    const snap = {
      t: 's',
      p: players.map(p => [r2(p.x), r2(p.z), Math.round(p.face * 100) / 100, p.slideT > 0 ? 1 : 0, r2(p.anim % 6.28)]),
      b: [r2(ball.x), r2(ball.y), r2(ball.z), ball.owner, ball.superShot ? 1 : 0],
      sc: score, mt: Math.round(matchT * 10) / 10, h: half, st: state,
      c: ctrl, pw: [Math.round(charge[0] * 100), Math.round(charge[1] * 100)],
      ev: events,
    };
    events = [];
    return snap;
  }

  function applySnapshot(snap) {
    snapA = snapB;
    snapB = snap;
    snapT = 0;
    score = snap.sc; matchT = snap.mt; half = snap.h; state = snap.st;
    ctrl = snap.c;
    charge = [snap.pw[0] / 100, snap.pw[1] / 100];
    ball.owner = snap.b[3];
    ball.superShot = !!snap.b[4];
    UI.setScore(score);
    // 이벤트 사운드/연출
    (snap.ev || []).forEach(e => {
      switch (e) {
        case 'kick': Sfx.kick(0.8); break;
        case 'super': Sfx.superShot(); World.shake(0.25); break;
        case 'goal': Sfx.goal(); UI.announce('GOAL!!', 2800); World.shake(0.6); break;
        case 'whistle': Sfx.whistle(); break;
        case 'whistle_long': Sfx.whistle(true); break;
        case 'bounce': Sfx.bounce(); break;
        case 'catch': Sfx.catchBall(); break;
      }
    });
    if (state === 'idle') UI.showResult(score, homeTeam, awayTeam, mode);
  }

  function guestInterpolate(dt) {
    if (!snapB) return;
    snapT += dt;
    const SNAP_DT = 1 / 15;
    const t = snapA ? Math.min(1.2, snapT / SNAP_DT) : 1;
    const A = snapA || snapB, B = snapB;
    if (!players.length) {
      // 초기화
      for (let i = 0; i < PLAYERS_PER_TEAM * 2; i++)
        players.push({ x:0, z:0, vx:0, vz:0, face:0, team: i < PLAYERS_PER_TEAM ? 0 : 1, gk: i % PLAYERS_PER_TEAM === 0, slideT:0, kickCd:0, anim:0 });
    }
    for (let i = 0; i < players.length; i++) {
      const a = A.p[i], b = B.p[i];
      players[i].x = a[0] + (b[0] - a[0]) * t;
      players[i].z = a[1] + (b[1] - a[1]) * t;
      players[i].face = b[2];
      players[i].slideT = b[3] ? 0.2 : 0;
      players[i].anim = b[4] + (snapT * 8);
    }
    ball.x = A.b[0] + (B.b[0] - A.b[0]) * t;
    ball.y = A.b[1] + (B.b[1] - A.b[1]) * t;
    ball.z = A.b[2] + (B.b[2] - A.b[2]) * t;
  }

  /* ---------- 매 프레임 업데이트 ---------- */
  function update(dt) {
    if (mode === 'menu') return;

    if (mode === 'local') {
      simStep(dt, Input.get(), 0);
    } else if (mode === 'host') {
      simStep(dt, Input.get(), remoteMask);
      netAccum += dt;
      if (netAccum >= 1 / 15) {
        netAccum = 0;
        Net.send(buildSnapshot());
      }
    } else if (mode === 'guest') {
      guestInterpolate(dt);
      netAccum += dt;
      if (netAccum >= 1 / 30) {
        netAccum = 0;
        const m = Input.get();
        if (m !== lastSentMask || true) { Net.send({ t: 'i', k: m }); lastSentMask = m; }
      }
      matchT += 0; // 표시용은 스냅샷 기준
    }

    // ---- 렌더 동기화 ----
    syncMeshes(dt);
    UI.setClock(matchT, half);
    UI.setPower(mode === 'guest' ? charge[1] : charge[0]);
  }

  let remoteMask = 0, lastSentMask = -1;
  function setRemoteMask(m) { remoteMask = m; }

  function syncMeshes(dt) {
    const meshes = World.playerMeshes;
    for (let i = 0; i < players.length && i < meshes.length; i++) {
      const p = players[i], m = meshes[i];
      m.position.set(p.x, 0, p.z);
      m.rotation.y = p.face;
      // 슬라이딩 자세
      m.rotation.x = p.slideT > 0 ? -1.2 : 0;
      m.position.y = p.slideT > 0 ? -0.45 : 0;
      // 달리기 다리 스윙
      const ud = m.userData;
      const speed = Math.hypot(p.vx, p.vz);
      const swing = Math.sin(p.anim * 2.4) * Math.min(0.85, speed * 0.09 + (mode === 'guest' ? 0.45 : 0));
      ud.legL.rotation.z = swing;
      ud.legR.rotation.z = -swing;
    }
    // 공
    World.ballMesh.position.set(ball.x, ball.y, ball.z);
    World.ballMesh.rotation.x += (Math.hypot(ball.vx, ball.vz) + 2) * dt * 1.5;
    World.ballMesh.rotation.z += ball.spin * dt * 2;
    World.ballShadow.position.set(ball.x, 0.02, ball.z);
    const sc = Math.max(0.4, 1 - ball.y * 0.06);
    World.ballShadow.scale.setScalar(sc);
    // 필살슛/슛 트레일
    if (ball.owner === -1 && (ball.superShot || Math.hypot(ball.vx, ball.vz) > 34)) {
      World.spawnTrail(World.ballMesh.position, ball.superShot);
    }
    World.updateTrails(dt);
    // 조작중 선수 링
    const ci = ctrl[mode === 'guest' ? 1 : 0];
    if (players[ci]) {
      World.ringMesh.visible = mode !== 'menu';
      World.ringMesh.position.set(players[ci].x, 0.06, players[ci].z);
      World.ringMesh.rotation.z += dt * 2;
    }
    World.updateCamera(World.ballMesh.position, dt);
  }

  function inMatch() { return mode !== 'menu' && state !== 'idle'; }
  function getMode() { return mode; }
  function toMenu() { mode = 'menu'; state = 'idle'; UI.showHUD(false); Sfx.crowd(0); }
  function setGuestTeams(home, away) {
    homeTeam = home; awayTeam = away;
    World.createPlayers(home, away);
    score = [0, 0];
    UI.setTeams(home, away);
    UI.showHUD(true);
    Sfx.init(); Sfx.crowd(0.06);
    mode = 'guest';
    state = 'kickoff';
    players = [];
    snapA = snapB = null;
  }

  return { update, startMatch, setRemoteMask, inMatch, getMode, toMenu, setGuestTeams, applySnapshot,
    get score() { return score; } };
})();

/* ================= UI / 메뉴 흐름 ================= */
const UI = (() => {
  const $ = id => document.getElementById(id);
  const screens = ['menu-main', 'menu-team', 'menu-host', 'menu-join', 'result-panel'];
  let announceTimer = null;

  function show(id) {
    screens.forEach(s => $(s).classList.add('hidden'));
    if (id) $(id).classList.remove('hidden');
  }

  function showHUD(v) { $('hud').style.display = v ? 'block' : 'none'; }

  function setTeams(home, away) {
    $('sb-home').textContent = home.id;
    $('sb-away').textContent = away.id;
    $('sb-home').style.background = '#' + home.shirt.toString(16).padStart(6, '0');
    $('sb-away').style.background = '#' + away.shirt.toString(16).padStart(6, '0');
    $('sb-home').style.color = home.shirt === 0xffffff || home.shirt === 0xffdf00 ? '#000' : '#fff';
    $('sb-away').style.color = away.shirt === 0xffffff || away.shirt === 0xffdf00 ? '#000' : '#fff';
    setScore([0, 0]);
  }

  function setScore(score) {
    $('sb-score-home').textContent = score[0];
    $('sb-score-away').textContent = score[1];
  }

  function setClock(matchT, half) {
    // 90초 = 45분 환산
    const limit = half === 3 ? 60 : HALF_SECONDS;
    const mins = Math.min(45, Math.floor((matchT / HALF_SECONDS) * 45)) + (half === 2 ? 45 : 0);
    const secs = Math.floor(((matchT / HALF_SECONDS) * 45 * 60) % 60);
    $('sb-time').textContent = half === 3
      ? `연장 ${Math.max(0, Math.ceil(60 - matchT))}s`
      : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    $('half-label').textContent = half === 1 ? '전반전' : half === 2 ? '후반전' : '골든골';
  }

  function setPower(v) {
    const wrap = $('power-wrap');
    if (v > 0.01) {
      wrap.style.display = 'block';
      $('power-bar').style.width = (v * 100) + '%';
      $('power-bar').style.boxShadow = v >= 0.95 ? '0 0 18px #ff4500' : 'none';
    } else wrap.style.display = 'none';
  }

  function announce(text, ms) {
    const el = $('announce');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  function netStatus(t) { $('net-status').textContent = t; }

  function showResult(score, home, away, mode) {
    showHUD(false);
    show('result-panel');
    const win = score[0] > score[1] ? home : score[1] > score[0] ? away : null;
    const my = mode === 'guest' ? 1 : 0;
    let title;
    if (!win) title = '무승부';
    else if (mode === 'local') title = score[0] > score[1] ? 'YOU WIN!' : 'YOU LOSE...';
    else title = (score[my] > score[1 - my]) ? 'YOU WIN!' : 'YOU LOSE...';
    $('result-title').textContent = title;
    $('result-score').textContent = `${home.id} ${score[0]} - ${score[1]} ${away.id}`;
  }

  /* ---------- 팀 선택 ---------- */
  let teamCallback = null, selectedTeam = null;
  function buildTeamGrid() {
    const grid = $('team-grid');
    grid.innerHTML = '';
    TEAMS.forEach((t, idx) => {
      const card = document.createElement('div');
      card.className = 'team-card';
      const flag = document.createElement('div');
      flag.className = 'team-flag';
      flag.style.background = `linear-gradient(180deg, ${t.flag[0]} 33%, ${t.flag[1]} 33% 66%, ${t.flag[2]} 66%)`;
      card.appendChild(flag);
      const name = document.createElement('div');
      name.textContent = t.name;
      card.appendChild(name);
      card.onclick = () => {
        grid.querySelectorAll('.team-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        selectedTeam = idx;
        const ok = $('btn-team-ok');
        ok.disabled = false; ok.style.opacity = '1';
      };
      grid.appendChild(card);
    });
  }

  function pickTeam(title, cb) {
    $('team-title').textContent = title;
    selectedTeam = null;
    $('btn-team-ok').disabled = true;
    $('btn-team-ok').style.opacity = '.5';
    buildTeamGrid();
    teamCallback = cb;
    show('menu-team');
  }

  /* ---------- 메뉴 와이어링 ---------- */
  let flow = { type: null, myTeamIdx: null, peerTeamIdx: null, roomCode: null, peerReady: false, myReady: false };

  function wire() {
    $('btn-single').onclick = () => {
      Sfx.init();
      flow = { type: 'single' };
      pickTeam('당신의 팀을 선택하세요', (idx) => {
        // CPU 팀: 다른 팀 중 랜덤
        let cpu;
        do { cpu = (Math.random() * TEAMS.length) | 0; } while (cpu === idx);
        flow.myTeamIdx = idx; flow.cpuIdx = cpu;
        show(null);
        Game.startMatch('local', TEAMS[idx], TEAMS[cpu]);
      });
    };

    $('btn-create').onclick = async () => {
      Sfx.init();
      flow = { type: 'host' };
      try {
        await Net.connect();
      } catch { alert('서버에 연결할 수 없습니다.'); return; }
      Net.createRoom();
      show('menu-host');
    };

    $('btn-join').onclick = () => {
      Sfx.init();
      flow = { type: 'guest' };
      $('join-err').textContent = '';
      $('join-code').value = '';
      show('menu-join');
      setTimeout(() => $('join-code').focus(), 50);
    };

    $('btn-join-go').onclick = async () => {
      const code = $('join-code').value.trim();
      if (!code) return;
      try { await Net.connect(); } catch { $('join-err').textContent = '서버 연결 실패'; return; }
      Net.joinRoom(code);
    };
    $('join-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-join-go').onclick(); });

    $('team-back').onclick = () => { show('menu-main'); };
    $('host-back').onclick = () => { Net.leaveRoom(); show('menu-main'); };
    $('join-back').onclick = () => { show('menu-main'); };

    $('btn-team-ok').onclick = () => {
      if (selectedTeam === null) return;
      const cb = teamCallback;
      teamCallback = null;
      cb && cb(selectedTeam);
    };

    $('btn-to-menu').onclick = () => {
      if (Game.getMode() !== 'local') Net.leaveRoom();
      Game.toMenu();
      show('menu-main');
    };

    $('btn-rematch').onclick = () => {
      const m = Game.getMode();
      if (m === 'local') {
        show(null);
        Game.startMatch('local', TEAMS[flow.myTeamIdx ?? 0] || TEAMS[0], TEAMS[flow.cpuIdx ?? 2] || TEAMS[2]);
      } else {
        Net.send({ t: 'rematch' });
        flow.myReady = true;
        $('btn-rematch').textContent = '상대 대기 중...';
        if (flow.peerReady) startOnlineRematch();
      }
    };

    /* ----- 네트워크 이벤트 ----- */
    Net.on('created', (msg) => {
      flow.roomCode = msg.code;
      $('room-code').textContent = msg.code;
    });

    Net.on('peer_joined', () => {
      // 호스트: 팀 선택으로
      pickTeam('당신의 팀을 선택하세요 (호스트)', (idx) => {
        flow.myTeamIdx = idx;
        Net.send({ t: 'team', idx });
        tryStartHost();
        show(null);
        UI.announce('상대 선택 대기...', 1500);
      });
    });

    Net.on('joined', () => {
      // 게스트: 팀 선택으로
      pickTeam('당신의 팀을 선택하세요 (게스트)', (idx) => {
        flow.myTeamIdx = idx;
        Net.send({ t: 'team', idx });
        show(null);
        UI.announce('상대 선택 대기...', 1500);
      });
    });

    Net.on('join_fail', (msg) => {
      $('join-err').textContent = msg.reason === 'no_room' ? '방을 찾을 수 없습니다' : '방이 가득 찼습니다';
    });

    Net.on('team', (msg) => {
      flow.peerTeamIdx = msg.idx;
      if (flow.type === 'host') tryStartHost();
    });

    Net.on('start', (msg) => {
      // 게스트가 받음: home=호스트팀, away=게스트팀
      flow.myReady = flow.peerReady = false;
      $('btn-rematch').textContent = '다시 하기';
      Game.setGuestTeams(TEAMS[msg.home], TEAMS[msg.away]);
      show(null);
      netStatus('온라인 - 게스트 (AWAY)');
    });

    Net.on('i', (msg) => { Game.setRemoteMask(msg.k); });
    Net.on('s', (msg) => { if (Game.getMode() === 'guest') GameApplySnap(msg); });

    Net.on('rematch', () => {
      flow.peerReady = true;
      if (flow.myReady && flow.type === 'host') startOnlineRematch();
      if (flow.type === 'guest' && flow.myReady) { /* 호스트가 start 재전송 */ }
    });

    Net.on('peer_left', () => {
      if (Game.inMatch() || !$('result-panel').classList.contains('hidden')) {
        Game.toMenu();
        show('menu-main');
        alert('상대가 나갔습니다.');
      }
    });
    Net.on('_close', () => {
      if (Game.getMode() === 'host' || Game.getMode() === 'guest') {
        Game.toMenu();
        show('menu-main');
        alert('서버 연결이 끊어졌습니다.');
      }
    });
  }

  function tryStartHost() {
    if (flow.type !== 'host') return;
    if (flow.myTeamIdx == null || flow.peerTeamIdx == null) return;
    Net.send({ t: 'start', home: flow.myTeamIdx, away: flow.peerTeamIdx });
    Game.startMatch('host', TEAMS[flow.myTeamIdx], TEAMS[flow.peerTeamIdx]);
    netStatus('온라인 - 호스트 (HOME)');
    flow.myReady = flow.peerReady = false;
  }

  function startOnlineRematch() {
    flow.myReady = flow.peerReady = false;
    $('btn-rematch').textContent = '다시 하기';
    if (flow.type === 'host') {
      show(null);
      Net.send({ t: 'start', home: flow.myTeamIdx, away: flow.peerTeamIdx });
      Game.startMatch('host', TEAMS[flow.myTeamIdx], TEAMS[flow.peerTeamIdx]);
    }
  }

  // 게스트 스냅샷 적용 (Game 내부 접근용 브릿지)
  let GameApplySnap = null;
  function bindSnap(fn) { GameApplySnap = fn; }

  return { show, showHUD, setTeams, setScore, setClock, setPower, announce, netStatus, showResult, pickTeam, wire, bindSnap,
    get _applySnap() { return GameApplySnap; } };
})();

/* ================= 부트스트랩 ================= */
(() => {
  const canvas = document.getElementById('game-canvas');
  World.init(canvas);
  World.createPlayers(TEAMS[0], TEAMS[2]); // 메뉴 배경용

  // Game 모듈의 applySnapshot을 UI에 연결
  UI.bindSnap((snap) => { Game.applySnapshot(snap); });
  UI.wire();

  // 캔버스 클릭시 포커스 (키 입력 보장)
  canvas.addEventListener('click', () => canvas.focus());
  document.addEventListener('click', () => { Sfx.init(); }, { once: true });

  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    let dt = (now - last) / 1000;
    last = now;
    dt = Math.min(dt, 1 / 20);
    Game.update(dt);
    World.render();
  }
  requestAnimationFrame(loop);
})();
