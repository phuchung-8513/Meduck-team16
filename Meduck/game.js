import { initAI, startWebcam, stopWebcam, processCameraFrame } from "./camera_ai.js";

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

// Các phần tử giao diện
const startOverlay = document.getElementById("startOverlay");
const gameOverOverlay = document.getElementById("gameOverOverlay");
const gameOverTitle = document.getElementById("gameOverTitle");
const loseReasonText = document.getElementById("loseReasonText");
const playerNameInput = document.getElementById("playerNameInput");

const bestCameraText = document.getElementById("bestCameraText");
const bestTouchText = document.getElementById("bestTouchText");
const camLeaderboardList = document.getElementById("camLeaderboardList");
const touchLeaderboardList = document.getElementById("touchLeaderboardList");

const endNameText = document.getElementById("endNameText");
const endScoreText = document.getElementById("endScoreText");
const endModeBestText = document.getElementById("endModeBestText");
const endBoardTitle = document.getElementById("endBoardTitle");
const endLeaderboardList = document.getElementById("endLeaderboardList");

const controlHint = document.getElementById("controlHint");
const btnStartCamera = document.getElementById("btnStartCamera");
const btnStartTouch = document.getElementById("btnStartTouch");
const btnReplay = document.getElementById("btnReplay");
const btnBackMenu = document.getElementById("btnBackMenu");

// =========================================================================
// 1. TÀI NGUYÊN ẢNH & ÂM THANH (ÂM THANH MỚI NGẮT ÂM THANH CŨ)
// =========================================================================
const IMG_PATHS = {
  bg: "assets/bg.png",
  duck1: "assets/duck1.png",
  duck1_down: "assets/duck1_down.png",
  duck2: "assets/dat09.png",
  duck2_down: "assets/dat09_down.png",
  duck3: "assets/ronaldo.png",
  duck3_down: "assets/ronaldo_down.png",
  faker1: "assets/faker1.png",
  faker1_down: "assets/faker1_down.png",
  faker2: "assets/faker2.png",
  faker2_down: "assets/faker2_down.png",
  trap: "assets/trap.png",
  fallNormal: "assets/duck1_fall.png",
  fallDat09: "assets/dat09_fall.png",
  fallRonaldo: "assets/ronaldo_fall.png",
  fallFaker: "assets/faker_fall.png",

  // 5 ảnh vật phẩm buff có sẵn (riêng buff Vô hạn đạn tự vẽ icon bằng Canvas)
  buffBomb: "assets/buff_bomb.png",
  buffShotgun: "assets/buff_shotgun.png",
  buffFreeze: "assets/buff_freeze.png",
  buffLightning: "assets/buff_lightning.png",
  buffTriple: "assets/buff_triple.png"
};

const SFX_PATHS = {
  shoot: "assets/shoot.mp3",
  duck1_hit: "assets/hit.mp3",
  dat09_spawn: "assets/Dat091.mp3",
  dat09_hit: "assets/Dat092.mp3",
  ronaldo_hit: "assets/ronaldo2.mp3",
  faker_hit: "assets/faker.mp3",
  wave_clear: "assets/wave_clear.mp3",
  explosion: "assets/explosion.mp3",
  buff_shotgun: "assets/shotgun.mp3",
  buff_freeze: "assets/freeze.mp3",
  buff_lightning: "assets/lightning.mp3"
};

const IMGS = Object.fromEntries(
  Object.entries(IMG_PATHS).map(([k, src]) => {
    const img = new Image();
    img.src = src;
    return [k, img];
  })
);

const SFXS = Object.fromEntries(
  Object.entries(SFX_PATHS).map(([k, src]) => [k, new Audio(src)])
);

let currentPlayingAudio = null;

function playSfx(key, customVolume = 0.18) {
  const nextAudio = SFXS[key];
  if (!nextAudio) return;

  if (currentPlayingAudio && !currentPlayingAudio.paused) {
    currentPlayingAudio.pause();
    currentPlayingAudio.currentTime = 0;
  }

  nextAudio.volume = customVolume;
  nextAudio.currentTime = 0;
  currentPlayingAudio = nextAudio;
  nextAudio.play().catch(() => {});
}

// =========================================================================
// 2. BẢNG XẾP HẠNG & KỶ LỤC TÁCH RIÊNG 2 CHẾ ĐỘ
// =========================================================================
const STORAGE_KEYS = {
  CAMERA: { best: "meduck_best_camera", board: "meduck_board_camera" },
  TOUCH_KEY: { best: "meduck_best_touch", board: "meduck_board_touch" }
};

function getModeStats(mode) {
  const keys = STORAGE_KEYS[mode];
  return {
    best: Number(localStorage.getItem(keys.best)) || 0,
    board: JSON.parse(localStorage.getItem(keys.board)) || []
  };
}

function saveModeScore(mode, name, finalScore) {
  const keys = STORAGE_KEYS[mode];
  const stats = getModeStats(mode);
  const newBest = Math.max(stats.best, finalScore);

  stats.board.push({ name, score: finalScore });
  stats.board.sort((a, b) => b.score - a.score);
  const top5 = stats.board.slice(0, 5);

  localStorage.setItem(keys.best, newBest);
  localStorage.setItem(keys.board, JSON.stringify(top5));
  return { best: newBest, board: top5 };
}

function renderBoardList(ulElement, list) {
  if (!list.length) {
    ulElement.innerHTML = "<li>Chưa có dữ liệu</li>";
    return;
  }
  ulElement.innerHTML = list
    .map((entry) => `<li><b>${entry.name}</b> — <b>${entry.score}</b> điểm</li>`)
    .join("");
}

function refreshStartLeaderboards() {
  const cam = getModeStats("CAMERA");
  const touch = getModeStats("TOUCH_KEY");
  bestCameraText.innerText = cam.best;
  bestTouchText.innerText = touch.best;
  renderBoardList(camLeaderboardList, cam.board);
  renderBoardList(touchLeaderboardList, touch.board);
}

refreshStartLeaderboards();

// =========================================================================
// 3. CẤU HÌNH SINH TỒN, NẠP ĐẠN 2S, FAKER 5 MÁU, BUFF 5S & TỶ LỆ RỚT BUFF
// =========================================================================
let gameState = "START"; // START | PLAYING | GAMEOVER
let controlMode = "CAMERA"; // CAMERA | TOUCH_KEY
let playerName = "Xạ thủ";

const SHOOT_DELAY = 420;
let lastShootAt = 0;
let shotFxList = [];
let lightningBolts = [];
let lightningRings = [];
let lightningSparks = [];
let lightningFlashAt = -9999;
let debugText = "";

let aimX = canvas.width / 2;
let aimY = canvas.height / 2;
let isShooting = false;
let score = 0;
const keysPressed = {};

// Tự động nạp đạn 2.0 giây khi hết 6 viên
const MAX_AMMO = 6;
const AUTO_RELOAD_DURATION = 2000;
let currentAmmo = MAX_AMMO;
let isReloading = false;
let reloadStartAt = 0;

// Đồng hồ sinh tồn cộng dồn: khởi điểm 7.0s, giảm trần 1.0s mỗi 5 wave, tối thiểu 3.0s
const INITIAL_SURVIVAL_TIME = 7.0;
let survivalTimeLeft = INITIAL_SURVIVAL_TIME;
let floatingPopups = [];

// Kiểm tra mỗi 1.0s, khởi đầu 0% ở Wave 1, tăng +5% mỗi wave, tối đa 75%
const BUFF_CHECK_INTERVAL = 1000;
const BASE_BUFF_CHANCE = 0.0;
const BUFF_GROWTH_PER_WAVE = 0.05;
const MAX_BUFF_CHANCE = 0.75;
const MAX_ITEMS_ON_SCREEN = 1;
const BUFF_DURATION = 5.0;
let nextBuffCheckAt = 0;

// Wave & Vịt (Wave 1 bắt đầu 7 con, Faker 5 máu)
const BASE_DUCKS_PER_WAVE = 7;
const FAKER_HP = 5;
let wave = 1;
let ducks = [];
let fallingDucks = [];
let items = [];
let spawnedInWave = 0;
let killedInWave = 0;
let nextSpawnAt = 0;
let nextWaveAt = 0;

let activeBuffs = {
  shotgunTimer: 0,
  freezeTimer: 0,
  lightningTimer: 0,
  tripleTimer: 0,
  unlimitedTimer: 0
};

let explosionFx = {
  flashTimer: 0,
  flashDuration: 1.1,
  shakeTimer: 0,
  text: ""
};

let lastFrameTime = 0;

function getMaxSurvivalTime(currentWave) {
  const reduction = Math.floor((currentWave - 1) / 5) * 1.0;
  return Math.max(3.0, Number((7.0 - reduction).toFixed(1)));
}

function getHitTimeBonus(currentWave) {
  return Math.max(0.8, Number((3.0 - (currentWave - 1) * 0.2).toFixed(1)));
}

function addFloatingText(x, y, text, color = "#22c55e") {
  floatingPopups.push({ x, y, text, color, life: 0.9 });
}

function getWaveQuota() {
  return BASE_DUCKS_PER_WAVE + Math.floor((wave - 1) / 2);
}

function pickDuckType() {
  const r = Math.random();
  if (wave >= 2 && r < 0.15) return "trap";
  if (r < 0.72) return "normal";
  if (r < 0.82) return "dat09";
  if (r < 0.91) return "ronaldo";
  return "faker";
}

function spawnDuck() {
  const type = pickDuckType();
  const dir = Math.random() < 0.5 ? 1 : -1;
  const w = 90;

  const speedXMag =
    controlMode === "CAMERA"
      ? 1.6 + Math.random() * 0.9 + (wave - 1) * 0.12
      : 2.8 + Math.random() * 1.5 + (wave - 1) * 0.45;

  const speedYMag =
    controlMode === "CAMERA"
      ? 0.5 + Math.random() * 0.8 + (wave - 1) * 0.05
      : 1.1 + Math.random() * 1.3 + (wave - 1) * 0.15;

  ducks.push({
    type,
    dir,
    x: dir === 1 ? -w : canvas.width,
    y: 70 + Math.random() * (canvas.height - 240),
    w,
    h: 90,
    speedX: speedXMag * dir,
    speedY: (Math.random() < 0.5 ? 1 : -1) * speedYMag,
    hp: type === "faker" ? FAKER_HP : 1,
    transformed: false,
    animOffset: Math.random() * 500
  });

  if (type === "dat09") playSfx("dat09_spawn", 0.18);
  return type;
}

function spawnItem() {
  const pool = [
    { type: "TIME_BOMB", imgKey: "buffBomb", label: "💥 BOM", color: "#ff4757" },
    { type: "SHOTGUN", imgKey: "buffShotgun", label: "🔥 ĐẠN CHÙM", color: "#ff7043" },
    { type: "FREEZE", imgKey: "buffFreeze", label: "❄️ ĐÓNG BĂNG", color: "#29b6f6" },
    { type: "LIGHTNING", imgKey: "buffLightning", label: "⚡ SẤM SÉT", color: "#facc15" },
    { type: "TRIPLE", imgKey: "buffTriple", label: "🔱 x3 NÒNG", color: "#a855f7" },
    { type: "UNLIMITED", imgKey: null, label: "∞ VÔ HẠN", color: "#10b981" }
  ];
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  items.push({
    x: 80 + Math.random() * (canvas.width - 160),
    y: -35,
    vy: 1.9,
    r: 36,
    ...chosen
  });
}

function getDuckImage(d, now) {
  if (d.type === "trap") return IMGS.trap;

  const isWingDown = Math.floor((now + (d.animOffset || 0)) / 160) % 2 === 1;
  let imgUp, imgDown;

  if (d.type === "dat09") {
    imgUp = IMGS.duck2;
    imgDown = IMGS.duck2_down;
  } else if (d.type === "ronaldo") {
    imgUp = IMGS.duck3;
    imgDown = IMGS.duck3_down;
  } else if (d.type === "faker") {
    imgUp = d.transformed ? IMGS.faker2 : IMGS.faker1;
    imgDown = d.transformed ? IMGS.faker2_down : IMGS.faker1_down;
  } else {
    imgUp = IMGS.duck1;
    imgDown = IMGS.duck1_down;
  }

  if (isWingDown && imgDown && imgDown.complete && imgDown.naturalWidth > 0) {
    return imgDown;
  }
  return imgUp;
}

function getFallImage(type) {
  if (type === "normal") return IMGS.fallNormal;
  if (type === "dat09") return IMGS.fallDat09;
  if (type === "ronaldo") return IMGS.fallRonaldo;
  if (type === "faker") return IMGS.fallFaker;
  return null;
}

// =========================================================================
// 4. KHỞI ĐỘNG CHẾ ĐỘ & THUA CUỘC
// =========================================================================
async function startGame(selectedMode) {
  controlMode = selectedMode;
  playerName = playerNameInput.value.trim() || "Xạ thủ ẩn danh";

  if (controlMode === "CAMERA") {
    btnStartCamera.disabled = true;
    btnStartTouch.disabled = true;
    btnStartCamera.querySelector(".mode-title").innerText = "Đang tải AI...";

    try {
      await initAI();
      await startWebcam();
    } catch (error) {
      console.error(error);
      btnStartCamera.disabled = false;
      btnStartTouch.disabled = false;
      btnStartCamera.querySelector(".mode-title").innerText = "📷 CHẾ ĐỘ CAMERA AI";
      alert("Không thể khởi động game: " + (error.message || "Kiểm tra webcam và kết nối mạng."));
      return;
    }

    btnStartCamera.disabled = false;
    btnStartTouch.disabled = false;
    btnStartCamera.querySelector(".mode-title").innerText = "📷 CHẾ ĐỘ CAMERA AI";
    controlHint.innerHTML = "Chĩa <b>ngón trỏ</b> để ngắm, nhấp nhẹ <b>ngón cái</b> để bắn • Tự động nạp đạn 2s!";
  } else {
    stopWebcam();
    controlHint.innerHTML = "<b>Chạm màn hình / Click / Space</b> để bắn • Tự động nạp đạn 2s • Tránh chim bẫy!";
  }

  startOverlay.classList.add("hidden");
  gameOverOverlay.classList.add("hidden");
  resetGameVariables();
  gameState = "PLAYING";
}

function resetGameVariables() {
  const now = performance.now();
  score = 0;
  wave = 1;
  ducks = [];
  fallingDucks = [];
  items = [];
  floatingPopups = [];
  shotFxList = [];
  lightningBolts = [];
  lightningRings = [];
  lightningSparks = [];
  lightningFlashAt = -9999;
  spawnedInWave = 0;
  killedInWave = 0;
  nextSpawnAt = now;
  nextWaveAt = 0;
  nextBuffCheckAt = now + BUFF_CHECK_INTERVAL;

  survivalTimeLeft = INITIAL_SURVIVAL_TIME;
  currentAmmo = MAX_AMMO;
  isReloading = false;
  activeBuffs = {
    shotgunTimer: 0,
    freezeTimer: 0,
    lightningTimer: 0,
    tripleTimer: 0,
    unlimitedTimer: 0
  };
  explosionFx = { flashTimer: 0, flashDuration: 1.1, shakeTimer: 0, text: "" };
  lastFrameTime = now;
}

function triggerGameOver(reason) {
  gameState = "GAMEOVER";

  const updated = saveModeScore(controlMode, playerName, score);
  refreshStartLeaderboards();

  gameOverTitle.innerText = reason.includes("CẤM BẮN") ? "BẮN NHẦM BẪY!" : "HẾT GIỜ!";
  loseReasonText.innerText = reason;
  endNameText.innerText = playerName;
  endScoreText.innerText = score;
  endModeBestText.innerText = updated.best;
  endBoardTitle.innerText =
    controlMode === "CAMERA" ? "📷 TOP 5 CAMERA AI" : "📱 TOP 5 CHUỘT / ĐIỆN THOẠI";

  renderBoardList(endLeaderboardList, updated.board);
  gameOverOverlay.classList.remove("hidden");
}

btnStartCamera.addEventListener("click", () => startGame("CAMERA"));
btnStartTouch.addEventListener("click", () => startGame("TOUCH_KEY"));
btnReplay.addEventListener("click", () => startGame(controlMode));
btnBackMenu.addEventListener("click", () => {
  stopWebcam();
  gameState = "START";
  gameOverOverlay.classList.add("hidden");
  refreshStartLeaderboards();
  startOverlay.classList.remove("hidden");
});

// =========================================================================
// 5. NẠP ĐẠN 2S, BOM, SẤM SÉT LAN & BẮN SÚNG (1 NÒNG / 3 NÒNG / VÔ HẠN)
// =========================================================================
function startAutoReload() {
  if (isReloading) return;
  isReloading = true;
  reloadStartAt = performance.now();
  setTimeout(() => {
    if (isReloading) {
      currentAmmo = MAX_AMMO;
      isReloading = false;
    }
  }, AUTO_RELOAD_DURATION);
}

function activateTimeBomb() {
  const count = ducks.length;
  const bonusSec = count > 0 ? count * 5 : 5;
  const maxTime = getMaxSurvivalTime(wave);

  if (count > 0) {
    ducks.forEach((d) => {
      score += d.type === "normal" ? 10 : 20;
      if (d.type !== "trap") {
        killedInWave++;
        fallingDucks.push({
          x: d.x, y: d.y, w: d.w, h: d.h, dir: d.dir,
          vx: d.speedX * 0.3, vy: -3, rot: 0,
          img: getDuckImage(d, performance.now()),
          fallImg: getFallImage(d.type)
        });
      }
    });
    ducks = [];
    explosionFx.text = `💥 QUÉT SẠCH ${count} CHIM! +${bonusSec}s!`;
  } else {
    explosionFx.text = `💥 BOM NỔ! +5s!`;
  }

  survivalTimeLeft = Math.min(maxTime, survivalTimeLeft + bonusSec);
  explosionFx.flashTimer = explosionFx.flashDuration;
  explosionFx.shakeTimer = 0.65;
  playSfx("explosion", 0.25);
}

function damageDuckAtIndex(idx, now, { silent = false, isLightningChain = false } = {}) {
  const d = ducks[idx];
  if (!d) return false;

  const maxTime = getMaxSurvivalTime(wave);

  if (d.type === "trap") {
    if (isLightningChain) {
      const cx = d.x + d.w / 2;
      const cy = d.y + d.h / 2;
      ducks.splice(idx, 1);
      addFloatingText(cx, cy, "⚡ TIÊU DIỆT BẪY!", "#facc15");
      return true;
    } else {
      if (!silent) playSfx("faker_hit", 0.22);
      triggerGameOver("💀 BẠN ĐÃ BẮN NHẦM CHIM CẤM BẮN!");
      return "GAMEOVER";
    }
  }

  d.hp--;
  const timeBonus = getHitTimeBonus(wave);
  survivalTimeLeft = Math.min(maxTime, survivalTimeLeft + timeBonus);
  addFloatingText(d.x + d.w / 2, d.y, `+${timeBonus}s`, isLightningChain ? "#facc15" : "#22c55e");

  if (!silent) {
    if (d.type === "faker") playSfx("faker_hit", 0.18);
    else if (d.type === "dat09") playSfx("dat09_hit", 0.18);
    else if (d.type === "ronaldo") playSfx("ronaldo_hit", 0.18);
    else playSfx("duck1_hit", 0.18);
  }

  if (d.type === "faker" && d.hp > 0) {
    if (activeBuffs.freezeTimer <= 0) {
      d.x = 60 + Math.random() * (canvas.width - d.w - 120);
      d.y = 60 + Math.random() * (canvas.height - 220);
      d.dir *= -1;
      d.speedX = Math.abs(d.speedX) * d.dir;
      d.transformed = true;
    }
    return true;
  }

  if (d.hp <= 0) {
    ducks.splice(idx, 1);
    fallingDucks.push({
      x: d.x, y: d.y, w: d.w, h: d.h, dir: d.dir,
      vx: d.speedX * 0.3, vy: -3, rot: 0,
      img: getDuckImage(d, now),
      fallImg: getFallImage(d.type)
    });
    killedInWave++;
    score += d.type === "normal" ? 10 : 20;
  }
  return true;
}

// ---------- Hiệu ứng Sấm Sét ----------
function makeBoltPath(x1, y1, x2, y2, jag = 20) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const steps = Math.max(4, Math.round(len / 24));
  const pts = [{ x: x1, y: y1 }];
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const off = (Math.random() - 0.5) * 2 * jag * Math.sin(t * Math.PI);
    pts.push({ x: x1 + dx * t + nx * off, y: y1 + dy * t + ny * off });
  }
  pts.push({ x: x2, y: y2 });
  return pts;
}

function addBolt(x1, y1, x2, y2, at) {
  const pts = makeBoltPath(x1, y1, x2, y2);
  const branches = [];
  const branchCount = 1 + Math.floor(Math.random() * 2);
  for (let i = 0; i < branchCount; i++) {
    const from = pts[1 + Math.floor(Math.random() * (pts.length - 2))];
    const ang = Math.atan2(y2 - y1, x2 - x1) + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6);
    const L = 35 + Math.random() * 45;
    branches.push(makeBoltPath(from.x, from.y, from.x + Math.cos(ang) * L, from.y + Math.sin(ang) * L, 8));
  }
  lightningBolts.push({ pts, branches, at });
}

function addImpact(x, y, at, ringMax = 60, sparkCount = 10) {
  lightningRings.push({ x, y, at, max: ringMax });
  for (let i = 0; i < sparkCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 2 + Math.random() * 5;
    lightningSparks.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      at,
      life: 0.35 + Math.random() * 0.25
    });
  }
}

function triggerLightningChain(originX, originY, now, excludeDuck = null) {
  const CHAIN_RADIUS = 230;
  const MAX_JUMPS = 4;
  const HOP_DELAY = 90;

  const visited = new Set();
  if (excludeDuck) visited.add(excludeDuck);

  const targets = [];
  let fromX = originX, fromY = originY;
  for (let j = 0; j < MAX_JUMPS; j++) {
    let best = null, bestDist = CHAIN_RADIUS;
    for (const d of ducks) {
      if (visited.has(d)) continue;
      const dd = Math.hypot(d.x + d.w / 2 - fromX, d.y + d.h / 2 - fromY);
      if (dd < bestDist) { bestDist = dd; best = d; }
    }
    if (!best) break;
    visited.add(best);
    const cx = best.x + best.w / 2, cy = best.y + best.h / 2;
    targets.push({ d: best, cx, cy });
    fromX = cx; fromY = cy;
  }
  if (targets.length === 0) return;

  playSfx("buff_lightning", 0.2);
  lightningFlashAt = now;

  let px = originX, py = originY;
  targets.forEach((t, i) => {
    const at = now + i * HOP_DELAY;
    addBolt(px, py, t.cx, t.cy, at);
    addImpact(t.cx, t.cy, at);
    px = t.cx; py = t.cy;
  });

  for (const t of targets) {
    const idx = ducks.indexOf(t.d);
    if (idx !== -1) damageDuckAtIndex(idx, now, { silent: true, isLightningChain: true });
  }
}

function strokeBolt(pts, alpha, width) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.shadowColor = "#fde047";
  ctx.shadowBlur = 22;
  ctx.strokeStyle = `rgba(250, 204, 21, ${alpha * 0.55})`;
  ctx.lineWidth = width * 3.2;
  ctx.stroke();

  ctx.shadowBlur = 8;
  ctx.strokeStyle = `rgba(254, 240, 138, ${alpha})`;
  ctx.lineWidth = width * 1.6;
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
  ctx.lineWidth = width * 0.7;
  ctx.stroke();
}

function drawLightningEffects(now, dt) {
  const flashAge = now - lightningFlashAt;
  if (flashAge >= 0 && flashAge < 150) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 250, 200, ${0.22 * (1 - flashAge / 150)})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  for (let i = lightningRings.length - 1; i >= 0; i--) {
    const r = lightningRings[i];
    const age = now - r.at;
    if (age < 0) continue;
    if (age > 400) { lightningRings.splice(i, 1); continue; }
    const p = age / 400;
    ctx.save();
    ctx.strokeStyle = `rgba(253, 224, 71, ${1 - p})`;
    ctx.shadowColor = "#fde047";
    ctx.shadowBlur = 14;
    ctx.lineWidth = 4 * (1 - p) + 1;
    ctx.beginPath();
    ctx.arc(r.x, r.y, 10 + p * r.max, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - p) * 0.9})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r.x, r.y, 6 + p * r.max * 0.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (let i = lightningBolts.length - 1; i >= 0; i--) {
    const b = lightningBolts[i];
    const age = now - b.at;
    if (age < 0) continue;
    if (age > 340) { lightningBolts.splice(i, 1); continue; }
    const alpha = (1 - age / 340) * (0.75 + Math.random() * 0.25);
    ctx.save();
    strokeBolt(b.pts, alpha, 4);
    for (const br of b.branches) strokeBolt(br, alpha * 0.7, 2);
    ctx.restore();
  }

  for (let i = lightningSparks.length - 1; i >= 0; i--) {
    const s = lightningSparks[i];
    if (now < s.at) continue;
    s.life -= dt;
    if (s.life <= 0) { lightningSparks.splice(i, 1); continue; }
    s.x += s.vx; s.y += s.vy;
    s.vx *= 0.94; s.vy *= 0.94;
    ctx.save();
    ctx.fillStyle = `rgba(255, 245, 160, ${Math.min(1, s.life * 3)})`;
    ctx.shadowColor = "#fde047";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawElectricAura(cx, cy, radius) {
  ctx.save();
  ctx.strokeStyle = "rgba(250, 204, 21, 0.9)";
  ctx.shadowColor = "#fde047";
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2;
  for (let k = 0; k < 3; k++) {
    const a0 = Math.random() * Math.PI * 2;
    ctx.beginPath();
    for (let s = 0; s <= 4; s++) {
      const a = a0 + s * 0.18;
      const r = radius + 6 + (Math.random() - 0.5) * 14;
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function fireSinglePoint(x, y, now, extraRadius) {
  // 1. Kiểm tra bắn trúng VẬT PHẨM BUFF
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (Math.hypot(x - it.x, y - it.y) <= it.r + extraRadius) {
      const bonus = getHitTimeBonus(wave);
      survivalTimeLeft = Math.min(getMaxSurvivalTime(wave), survivalTimeLeft + bonus);
      addFloatingText(it.x, it.y, `+${bonus}s`, "#38bdf8");

      if (it.type === "TIME_BOMB") {
        activateTimeBomb();
      } else if (it.type === "SHOTGUN") {
        activeBuffs.shotgunTimer = BUFF_DURATION;
        playSfx("buff_shotgun", 0.18);
      } else if (it.type === "FREEZE") {
        activeBuffs.freezeTimer = BUFF_DURATION;
        playSfx("buff_freeze", 0.18);
      } else if (it.type === "LIGHTNING") {
        activeBuffs.lightningTimer = BUFF_DURATION;
        playSfx("buff_lightning", 0.2);
        lightningFlashAt = now;
        addImpact(it.x, it.y, now, 150, 18);
        addFloatingText(it.x, it.y - 26, "⚡ SẤM SÉT!", "#facc15");
      } else if (it.type === "TRIPLE") {
        activeBuffs.tripleTimer = BUFF_DURATION;
      } else if (it.type === "UNLIMITED") {
        activeBuffs.unlimitedTimer = BUFF_DURATION;
        currentAmmo = MAX_AMMO;
        isReloading = false;
        addFloatingText(it.x, it.y - 26, "∞ VÔ HẠN ĐẠN!", "#10b981");
      }

      items.splice(i, 1);
      shotFxList.push({ x, y, hit: true, at: now });
      return true;
    }
  }

  // 2. Kiểm tra bắn trúng VỊT / CHIM BẪY
  for (let i = ducks.length - 1; i >= 0; i--) {
    const d = ducks[i];
    const pad = d.type === "trap" ? 0 : extraRadius;
    const hit =
      x >= d.x - pad &&
      x <= d.x + d.w + pad &&
      y >= d.y - pad &&
      y <= d.y + d.h + pad;

    if (!hit) continue;

    const hitCx = d.x + d.w / 2;
    const hitCy = d.y + d.h / 2;
    const hasLightning = activeBuffs.lightningTimer > 0;

    const result = damageDuckAtIndex(i, now, { silent: hasLightning, isLightningChain: false });
    if (result === "GAMEOVER") return "GAMEOVER";

    if (hasLightning) {
      triggerLightningChain(hitCx, hitCy, now, d);
    }

    shotFxList.push({ x, y, hit: true, at: now });
    return true;
  }

  shotFxList.push({ x, y, hit: false, at: now });
  return false;
}

function triggerShoot(x, y) {
  const isUnlimited = activeBuffs.unlimitedTimer > 0;
  if (gameState !== "PLAYING" || (isReloading && !isUnlimited)) return;

  const t = performance.now();
  const currentDelay = isUnlimited ? 220 : SHOOT_DELAY;
  if (t - lastShootAt < currentDelay) return;

  if (!isUnlimited) {
    if (currentAmmo <= 0) {
      startAutoReload();
      return;
    }
    currentAmmo--;
    if (currentAmmo === 0) {
      startAutoReload();
    }
  }

  lastShootAt = t;
  isShooting = true;
  setTimeout(() => (isShooting = false), 150);
  playSfx("shoot", 0.15);

  const aiAssistPad = controlMode === "CAMERA" ? 22 : 0;
  const extraRadius = (activeBuffs.shotgunTimer > 0 ? 55 : 0) + aiAssistPad;

  const aimPoints =
    activeBuffs.tripleTimer > 0
      ? [
          { x, y },
          { x: x - 95, y },
          { x: x + 95, y }
        ]
      : [{ x, y }];

  for (const pt of aimPoints) {
    const res = fireSinglePoint(pt.x, pt.y, t, extraRadius);
    if (res === "GAMEOVER") return;
  }
}

// =========================================================================
// 6. ĐIỀU KHIỂN CHUỘT / CẢM ỨNG / BÀN PHÍM
// =========================================================================
canvas.addEventListener("pointerdown", (e) => {
  if (gameState !== "PLAYING" || controlMode !== "TOUCH_KEY") return;
  const rect = canvas.getBoundingClientRect();
  aimX = ((e.clientX - rect.left) / rect.width) * canvas.width;
  aimY = ((e.clientY - rect.top) / rect.height) * canvas.height;
  triggerShoot(aimX, aimY);
});

canvas.addEventListener("pointermove", (e) => {
  if (gameState !== "PLAYING" || controlMode !== "TOUCH_KEY") return;
  const rect = canvas.getBoundingClientRect();
  aimX = ((e.clientX - rect.left) / rect.width) * canvas.width;
  aimY = ((e.clientY - rect.top) / rect.height) * canvas.height;
});

window.addEventListener("keydown", (e) => {
  keysPressed[e.code] = true;
  if (gameState !== "PLAYING" || controlMode !== "TOUCH_KEY") return;

  if (e.code === "Space" || e.code === "Enter") {
    e.preventDefault();
    triggerShoot(aimX, aimY);
  }
});

window.addEventListener("keyup", (e) => {
  keysPressed[e.code] = false;
});

// =========================================================================
// 7. VÒNG LẶP GAME (GAME LOOP)
// =========================================================================
function drawItemIcon(item) {
  // Tự vẽ huy hiệu Vô hạn đạn đẹp mắt bằng Canvas
  if (item.type === "UNLIMITED") {
    const grad = ctx.createRadialGradient(item.x - 8, item.y - 8, 4, item.x, item.y, item.r);
    grad.addColorStop(0, "#34d399");
    grad.addColorStop(1, "#047857");

    ctx.shadowColor = "#10b981";
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(item.x, item.y, item.r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "#fef08a";
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Biểu tượng vô cực ∞
    ctx.fillStyle = "#fff";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("∞", item.x, item.y - 3);

    // Nhãn nhỏ bên dưới
    ctx.font = "bold 10px sans-serif";
    ctx.fillStyle = "#fef08a";
    ctx.fillText("ĐẠN", item.x, item.y + 21);
    return;
  }

  const img = item.imgKey ? IMGS[item.imgKey] : null;
  if (img && img.complete && img.naturalWidth > 0) {
    ctx.drawImage(img, item.x - item.r, item.y - item.r, item.r * 2, item.r * 2);
  } else {
    ctx.beginPath();
    ctx.arc(item.x, item.y, item.r, 0, Math.PI * 2);
    ctx.fillStyle = item.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(item.label, item.x, item.y + 4);
  }
}

function drawCrosshair(cx, cy, radius, ringProgress) {
  const isUnlimited = activeBuffs.unlimitedTimer > 0;
  ctx.strokeStyle = isReloading
    ? "#ffd54f"
    : isShooting
    ? "#ff2e2e"
    : isUnlimited
    ? "#34d399"
    : ringProgress < 1
    ? "#ffaa00"
    : "#00ff00";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ringProgress);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - radius - 8, cy);
  ctx.lineTo(cx + radius + 8, cy);
  ctx.moveTo(cx, cy - radius - 8);
  ctx.lineTo(cx, cy + radius + 8);
  ctx.stroke();
}

function gameLoop(now) {
  const dt = lastFrameTime ? (now - lastFrameTime) / 1000 : 0.016;
  lastFrameTime = now;

  // Rung màn hình đặt TRƯỚC khi vẽ nền tràn viền
  ctx.save();
  if (gameState === "PLAYING" && explosionFx.shakeTimer > 0) {
    explosionFx.shakeTimer = Math.max(0, explosionFx.shakeTimer - dt);
    const intensity = 18 * (explosionFx.shakeTimer / 0.65);
    const dx = (Math.random() - 0.5) * 2 * intensity;
    const dy = (Math.random() - 0.5) * 2 * intensity;
    ctx.translate(dx, dy);
  }

  const bgPad = 24;
  if (IMGS.bg.complete && IMGS.bg.naturalWidth > 0) {
    ctx.drawImage(IMGS.bg, -bgPad, -bgPad, canvas.width + bgPad * 2, canvas.height + bgPad * 2);
  } else {
    ctx.clearRect(-bgPad, -bgPad, canvas.width + bgPad * 2, canvas.height + bgPad * 2);
  }

  if (gameState !== "PLAYING") {
    ctx.restore();
    requestAnimationFrame(gameLoop);
    return;
  }

  // --- A. Xử lý điều khiển ---
  if (controlMode === "CAMERA") {
    const camResult = processCameraFrame(now, canvas.width, canvas.height);
    if (camResult) {
      debugText = camResult.debugText;
      if (camResult.found) {
        aimX += (camResult.targetX - aimX) * 0.42;
        aimY += (camResult.targetY - aimY) * 0.42;
        if (camResult.shouldShoot) triggerShoot(camResult.shootX, camResult.shootY);
      }
    }
  } else {
    debugText = "";
    const aimSpeed = 580 * dt;
    if (keysPressed["ArrowLeft"] || keysPressed["KeyA"]) aimX -= aimSpeed;
    if (keysPressed["ArrowRight"] || keysPressed["KeyD"]) aimX += aimSpeed;
    if (keysPressed["ArrowUp"] || keysPressed["KeyW"]) aimY -= aimSpeed;
    if (keysPressed["ArrowDown"] || keysPressed["KeyS"]) aimY += aimSpeed;
    aimX = Math.max(0, Math.min(canvas.width, aimX));
    aimY = Math.max(0, Math.min(canvas.height, aimY));
  }

  // --- B. Đồng hồ sinh tồn cộng dồn ---
  const currentMaxSurvival = getMaxSurvivalTime(wave);
  survivalTimeLeft = Math.min(survivalTimeLeft, currentMaxSurvival);

  const hasAnyBuff =
    activeBuffs.shotgunTimer > 0 ||
    activeBuffs.freezeTimer > 0 ||
    activeBuffs.lightningTimer > 0 ||
    activeBuffs.tripleTimer > 0 ||
    activeBuffs.unlimitedTimer > 0;
  const isTimerFrozen = nextWaveAt > 0 || hasAnyBuff;

  if (!isTimerFrozen) {
    survivalTimeLeft -= dt;
    if (survivalTimeLeft <= 0) {
      survivalTimeLeft = 0;
      ctx.restore();
      triggerGameOver("⏰ Đã hết thời gian sinh tồn!");
      requestAnimationFrame(gameLoop);
      return;
    }
  }

  if (activeBuffs.shotgunTimer > 0) activeBuffs.shotgunTimer = Math.max(0, activeBuffs.shotgunTimer - dt);
  if (activeBuffs.freezeTimer > 0) activeBuffs.freezeTimer = Math.max(0, activeBuffs.freezeTimer - dt);
  if (activeBuffs.lightningTimer > 0) activeBuffs.lightningTimer = Math.max(0, activeBuffs.lightningTimer - dt);
  if (activeBuffs.tripleTimer > 0) activeBuffs.tripleTimer = Math.max(0, activeBuffs.tripleTimer - dt);
  if (activeBuffs.unlimitedTimer > 0) activeBuffs.unlimitedTimer = Math.max(0, activeBuffs.unlimitedTimer - dt);

  // --- C. Quản lý đợt xuất hiện (Wave) ---
  const quota = getWaveQuota();
  if (nextWaveAt > 0) {
    if (now >= nextWaveAt) {
      nextWaveAt = 0;
      wave++;
      spawnedInWave = 0;
      killedInWave = 0;
      nextSpawnAt = now;
    }
  } else if (spawnedInWave < quota && now >= nextSpawnAt) {
    const spawnedType = spawnDuck();
    if (spawnedType !== "trap") {
      spawnedInWave++;
    }
    nextSpawnAt = now + (controlMode === "CAMERA" ? 1300 : 950);
  } else if (spawnedInWave >= quota && ducks.filter((d) => d.type !== "trap").length === 0) {
    nextWaveAt = now + 2600;
    // Chỉ phát âm thanh wave_clear nếu đã bắn hạ hết toàn bộ chim trong lượt
    if (killedInWave >= quota) {
      playSfx("wave_clear", 0.2);
    }
  }

  // --- D. Kiểm tra tỷ lệ rớt Buff mỗi 1.0s (gốc 0%, +5%/wave, tối đa 75%) ---
  if (now >= nextBuffCheckAt) {
    nextBuffCheckAt = now + BUFF_CHECK_INTERVAL;
    if (nextWaveAt === 0 && items.length < MAX_ITEMS_ON_SCREEN) {
      const chance = Math.min(MAX_BUFF_CHANCE, BASE_BUFF_CHANCE + (wave - 1) * BUFF_GROWTH_PER_WAVE);
      if (Math.random() < chance) {
        spawnItem();
      }
    }
  }

  // --- E. Vẽ vịt, tia sét, vật phẩm và giao diện ---
  const freezeMul = activeBuffs.freezeTimer > 0 ? 0.35 : 1.0;

  for (let i = ducks.length - 1; i >= 0; i--) {
    const d = ducks[i];
    d.x += d.speedX * freezeMul;
    d.y += d.speedY * freezeMul;
    if (d.y < 30 || d.y > canvas.height - 150) d.speedY *= -1;
    if (Math.random() < 0.015) d.speedY *= -1;

    if (d.x < -d.w - 20 || d.x > canvas.width + 20) {
      ducks.splice(i, 1);
      continue;
    }

    const img = getDuckImage(d, now);
    const isWingDown = d.type !== "trap" && Math.floor((now + (d.animOffset || 0)) / 160) % 2 === 1;
    const bobY = d.type === "trap" ? 0 : isWingDown ? -3 : 3;

    ctx.save();
    ctx.translate(d.x + d.w / 2, d.y + d.h / 2 + bobY);
    ctx.scale(d.dir, 1);
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -d.w / 2, -d.h / 2, d.w, d.h);
    } else {
      ctx.fillStyle = d.type === "trap" ? "#111827" : d.type === "faker" ? "#a855f7" : d.type === "normal" ? "#facc15" : "#ef4444";
      ctx.fillRect(-d.w / 2, -d.h / 2, d.w, d.h);
    }
    ctx.restore();
  }

  // Vẽ vịt rơi
  for (let i = fallingDucks.length - 1; i >= 0; i--) {
    const f = fallingDucks[i];
    f.vy += 0.6;
    f.x += f.vx;
    f.y += f.vy;
    f.rot += 0.15;
    if (f.y > canvas.height + 120) {
      fallingDucks.splice(i, 1);
      continue;
    }
    const hasOwnFall = f.fallImg && f.fallImg.complete && f.fallImg.naturalWidth > 0;
    const fallImg = hasOwnFall ? f.fallImg : f.img;
    ctx.save();
    ctx.translate(f.x + f.w / 2, f.y + f.h / 2);
    ctx.scale(f.dir, 1);
    if (!hasOwnFall) ctx.rotate(f.rot);
    if (fallImg && fallImg.complete && fallImg.naturalWidth > 0) {
      ctx.drawImage(fallImg, -f.w / 2, -f.h / 2, f.w, f.h);
    } else {
      ctx.fillStyle = "#facc15";
      ctx.fillRect(-f.w / 2, -f.h / 2, f.w, f.h);
    }
    ctx.restore();
  }

  // Vẽ hiệu ứng sấm sét lan
  drawLightningEffects(now, dt);

  // Vẽ vật phẩm buff
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    it.y += it.vy;
    if (it.y > canvas.height + 50) {
      items.splice(i, 1);
      continue;
    }
    ctx.save();
    drawItemIcon(it);
    ctx.restore();
  }

  // Chữ bay lên
  for (let i = floatingPopups.length - 1; i >= 0; i--) {
    const p = floatingPopups[i];
    p.y -= 42 * dt;
    p.life -= dt;
    if (p.life <= 0) {
      floatingPopups.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = Math.min(1, p.life * 1.4);
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 4;
    ctx.strokeText(p.text, p.x, p.y);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y);
    ctx.restore();
  }

  // Hiệu ứng vòng nổ khi bắn
  for (let i = shotFxList.length - 1; i >= 0; i--) {
    const fx = shotFxList[i];
    const age = now - fx.at;
    if (age < 260) {
      const p = age / 260;
      ctx.save();
      ctx.strokeStyle = fx.hit ? `rgba(255, 215, 0, ${1 - p})` : `rgba(255, 255, 255, ${1 - p})`;
      ctx.lineWidth = fx.hit ? 5 : 3;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 12 + p * 38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else {
      shotFxList.splice(i, 1);
    }
  }

  // Vẽ tâm ngắm (1 tâm hoặc 3 tâm nếu đang có buff x3 Nòng)
  const aimRadius = activeBuffs.shotgunTimer > 0 ? 55 : 22;
  const activeDelay = activeBuffs.unlimitedTimer > 0 ? 220 : SHOOT_DELAY;
  const ringProgress = isReloading
    ? Math.min(1, (now - reloadStartAt) / AUTO_RELOAD_DURATION)
    : Math.min(1, (now - lastShootAt) / activeDelay);

  drawCrosshair(aimX, aimY, aimRadius, ringProgress);
  if (activeBuffs.lightningTimer > 0) drawElectricAura(aimX, aimY, aimRadius);
  if (activeBuffs.tripleTimer > 0) {
    drawCrosshair(aimX - 95, aimY, aimRadius, ringProgress);
    drawCrosshair(aimX + 95, aimY, aimRadius, ringProgress);
  }

  ctx.restore(); // Kết thúc khối rung màn hình

  // --- F. Hiệu ứng lóa trắng cực mạnh khi Bom Thời Gian nổ ---
  if (explosionFx.flashTimer > 0) {
    const progress = explosionFx.flashTimer / explosionFx.flashDuration;
    ctx.save();

    if (progress > 0.65) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.98)";
    } else if (progress > 0.35) {
      const alpha = (progress - 0.35) / 0.3;
      ctx.fillStyle = `rgba(255, 245, 180, ${0.45 + alpha * 0.5})`;
    } else {
      const alpha = (progress / 0.35) * 0.45;
      ctx.fillStyle = `rgba(255, 180, 40, ${alpha})`;
    }
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.globalAlpha = Math.min(1, progress * 2);
    ctx.fillStyle = "#ff1744";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 6;
    ctx.font = "bold 38px sans-serif";
    ctx.textAlign = "center";
    ctx.strokeText(explosionFx.text, canvas.width / 2, canvas.height / 2 - 40);
    ctx.fillText(explosionFx.text, canvas.width / 2, canvas.height / 2 - 40);
    ctx.restore();

    explosionFx.flashTimer = Math.max(0, explosionFx.flashTimer - dt);
  }

  // --- G. Hiển thị HUD ---
  const modeBest = getModeStats(controlMode).best;
  const hitBonusNow = getHitTimeBonus(wave);

  ctx.save();
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "rgba(0,0,0,0.65)";
  ctx.lineWidth = 3;
  ctx.font = "bold 20px sans-serif";
  ctx.textAlign = "left";
  const headerStr = `Đợt: ${wave} | Đã hạ: ${killedInWave}/${quota} | Điểm: ${score} | Kỷ lục: ${Math.max(score, modeBest)}`;
  ctx.strokeText(headerStr, 20, 34);
  ctx.fillText(headerStr, 20, 34);

  // Thanh thời gian sinh tồn thu ngắn dần & số nhỏ cố định phía trên đầu trái
  const barX = 20;
  const barY = 64;
  const barMaxW = 240;
  const barH = 10;
  const timeRatio = Math.max(0, Math.min(1, survivalTimeLeft / currentMaxSurvival));

  ctx.font = "bold 13.5px sans-serif";
  const smallTimeLabel = isTimerFrozen
    ? `❄️ ${survivalTimeLeft.toFixed(1)}s / ${currentMaxSurvival}s (TẠM DỪNG)`
    : `⏳ ${survivalTimeLeft.toFixed(1)}s / ${currentMaxSurvival}s (+${hitBonusNow}s)`;
  ctx.fillStyle = isTimerFrozen ? "#38bdf8" : survivalTimeLeft <= 1.8 ? "#ff4757" : "#fff";
  ctx.strokeText(smallTimeLabel, barX, barY - 6);
  ctx.fillText(smallTimeLabel, barX, barY - 6);

  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.beginPath();
  ctx.roundRect(barX, barY, barMaxW, barH, 5);
  ctx.fill();

  if (timeRatio > 0) {
    ctx.fillStyle = isTimerFrozen ? "#38bdf8" : survivalTimeLeft <= 1.8 ? "#ff4757" : "#22c55e";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barMaxW * timeRatio, barH, 5);
    ctx.fill();
  }

  // Đạn
  ctx.font = "bold 18px sans-serif";
  if (activeBuffs.unlimitedTimer > 0) {
    ctx.fillStyle = "#34d399";
    ctx.strokeText(`🔫 Đạn: ∞ / ${MAX_AMMO}`, 20, 102);
    ctx.fillText(`🔫 Đạn: ∞ / ${MAX_AMMO}`, 20, 102);
  } else if (isReloading) {
    const pct = Math.min(100, Math.round(((now - reloadStartAt) / AUTO_RELOAD_DURATION) * 100));
    ctx.fillStyle = "#ffd54f";
    ctx.strokeText(`🔄 Tự động nạp đạn... ${pct}%`, 20, 102);
    ctx.fillText(`🔄 Tự động nạp đạn... ${pct}%`, 20, 102);
  } else {
    ctx.fillStyle = "#fff";
    ctx.strokeText(`🔫 Đạn: ${currentAmmo}/${MAX_AMMO}`, 20, 102);
    ctx.fillText(`🔫 Đạn: ${currentAmmo}/${MAX_AMMO}`, 20, 102);
  }

  if (debugText) {
    ctx.fillStyle = "#0ff";
    ctx.font = "15px sans-serif";
    ctx.fillText(debugText, 20, 128);
  }

  // Buff góc phải
  let buffY = 34;
  ctx.textAlign = "right";
  ctx.font = "bold 17px sans-serif";
  if (activeBuffs.shotgunTimer > 0) {
    ctx.fillStyle = "#ff7043";
    ctx.strokeText(`🔥 Đạn chùm: ${activeBuffs.shotgunTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    ctx.fillText(`🔥 Đạn chùm: ${activeBuffs.shotgunTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    buffY += 24;
  }
  if (activeBuffs.freezeTimer > 0) {
    ctx.fillStyle = "#38bdf8";
    ctx.strokeText(`❄️ Đóng băng: ${activeBuffs.freezeTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    ctx.fillText(`❄️ Đóng băng: ${activeBuffs.freezeTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    buffY += 24;
  }
  if (activeBuffs.lightningTimer > 0) {
    ctx.fillStyle = "#facc15";
    ctx.strokeText(`⚡ Sấm sét: ${activeBuffs.lightningTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    ctx.fillText(`⚡ Sấm sét: ${activeBuffs.lightningTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    buffY += 24;
  }
  if (activeBuffs.tripleTimer > 0) {
    ctx.fillStyle = "#c084fc";
    ctx.strokeText(`🔱 x3 Nòng: ${activeBuffs.tripleTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    ctx.fillText(`🔱 x3 Nòng: ${activeBuffs.tripleTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    buffY += 24;
  }
  if (activeBuffs.unlimitedTimer > 0) {
    ctx.fillStyle = "#34d399";
    ctx.strokeText(`∞ Vô hạn đạn: ${activeBuffs.unlimitedTimer.toFixed(1)}s`, canvas.width - 20, buffY);
    ctx.fillText(`∞ Vô hạn đạn: ${activeBuffs.unlimitedTimer.toFixed(1)}s`, canvas.width - 20, buffY);
  }
  ctx.restore();

  if (nextWaveAt > 0) {
    const secLeft = Math.max(0, (nextWaveAt - now) / 1000).toFixed(1);
    const waveText = `Hết đợt ${wave}! Đợt mới sau ${secLeft}s...`;
    ctx.save();
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
    ctx.fillStyle = "#ffeb3b";
    ctx.strokeText(waveText, canvas.width / 2, canvas.height / 2 + 40);
    ctx.fillText(waveText, canvas.width / 2, canvas.height / 2 + 40);
    ctx.restore();
  }

  requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);