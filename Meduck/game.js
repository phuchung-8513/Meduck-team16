import { HandLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const video = document.getElementById("webcam");
const startBtn = document.getElementById("startBtn");

// =========================================================================
// 1. KHU VỰC CHÈN LINK / TÊN FILE ẢNH & ÂM THANH CỦA BẠN
// =========================================================================
const IMG_PATHS = {
  bg: "assets/bg.png",             // Ảnh nền game
  duck1: "assets/duck1.png",       // Vịt loại 1 (Thường - 70%)
  duck2: "assets/dat09.png",       // Vịt loại 2 (Dat09 - 10%)
  duck3: "assets/ronaldo.png",     // Vịt loại 3 (Ronaldo - 10%)
  faker1: "assets/faker1.png",     // Vịt loại 4 (Faker dạng ban đầu - 10%)
  faker2: "assets/faker2.png",     // Vịt loại 4 (Faker sau khi đổi dạng)
  // Ảnh vịt rơi xuống (ĐỔI TÊN FILE cho đúng với file của bạn). Faker không có ảnh rơi riêng.
  fallNormal: "assets/duck1_fall.png",   // Vịt thường rơi
  fallDat09: "assets/dat09_fall.png",    // Dat09 rơi
  fallRonaldo: "assets/ronaldo_fall.png" // Ronaldo rơi
};

const SFX_PATHS = {
  shoot: "assets/shoot.mp3",               // Tiếng súng bắn
  duck1_hit: "assets/hit.mp3",             // Vịt loại 1: âm thanh vịt kêu khi rụng
  dat09_spawn: "assets/Dat091.mp3",        // Vịt loại 2 (Dat09): âm thanh khi xuất hiện
  dat09_hit: "assets/Dat092.mp3",          // Vịt loại 2 (Dat09): âm thanh khi bị bắn rụng
  ronaldo_spawn: "assets/ronaldo1.mp3",    // Vịt loại 3 (Ronaldo): âm thanh khi xuất hiện
  ronaldo_hit: "assets/ronaldo2.mp3",      // Vịt loại 3 (Ronaldo): âm thanh khi bị bắn rụng
  faker_hit: "assets/faker.mp3"            // Vịt loại 4 (Faker): âm thanh khi trúng đạn/dịch chuyển
};
// =========================================================================

// ---- Cấu hình bắn súng bằng tay ----
const SHOOT_DELAY = 450;  // ms giữa 2 phát bắn
const THUMB_DOWN = 0.9;   // tỉ lệ đạt mức này trở lên = ngón cái gập xuống (bắn)
const THUMB_UP = 0.8;     // tỉ lệ nhỏ hơn mức này = ngón cái nhả cò (sẵn sàng bắn tiếp)
let lastShootAt = 0;
let shotFx = null;        // Hiệu ứng vòng nổ tại điểm vừa bắn
let thumbArmed = true;
let downFrames = 0;
let debugText = "";
const aimHistory = [];    // lưu vị trí ngắm gần đây để bắn đúng chỗ trước khi tay rung

// Nạp ảnh và âm thanh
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

function playSfx(key) {
  const audio = SFXS[key];
  if (!audio) return;
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

// 2. Biến trạng thái AI, Game & Đợt xuất hiện (Wave)
let handLandmarker;
let aimX = canvas.width / 2, aimY = canvas.height / 2;
let isShooting = false;
let score = 0;

const BASE_DUCKS_PER_WAVE = 3;
const FAKER_HP = 3;
let wave = 1;
let ducks = [];
let fallingDucks = []; // vịt vừa bị bắn đang rơi xuống
let spawnedInWave = 0;
let killedInWave = 0;
let nextSpawnAt = 0;
let nextWaveAt = 0;

function getWaveQuota() {
  return BASE_DUCKS_PER_WAVE + Math.floor((wave - 1) / 2);
}

function pickDuckType() {
  const r = Math.random();
  if (r < 0.70) return "normal";
  if (r < 0.80) return "dat09";
  if (r < 0.90) return "ronaldo";
  return "faker";
}

function spawnDuck() {
  const type = pickDuckType();
  const dir = Math.random() < 0.5 ? 1 : -1; // 1: trái -> phải, -1: phải -> trái
  const w = 90;
  ducks.push({
    type,
    dir,
    x: dir === 1 ? -w : canvas.width,
    y: 70 + Math.random() * (canvas.height - 240),
    w,
    h: 90,
    speedX: (1.8 + Math.random() * 1.2 + wave * 0.25) * dir,
    speedY: (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 1.1),
    hp: type === "faker" ? FAKER_HP : 1,
    transformed: false
  });

  if (type === "dat09") playSfx("dat09_spawn");
  if (type === "ronaldo") playSfx("ronaldo_spawn");
}

function getDuckImage(d) {
  if (d.type === "dat09") return IMGS.duck2;
  if (d.type === "ronaldo") return IMGS.duck3;
  if (d.type === "faker") return d.transformed ? IMGS.faker2 : IMGS.faker1;
  return IMGS.duck1;
}

// Ảnh rơi riêng của từng loại vịt (Faker không có -> trả về null)
function getFallImage(type) {
  if (type === "normal") return IMGS.fallNormal;
  if (type === "dat09") return IMGS.fallDat09;
  if (type === "ronaldo") return IMGS.fallRonaldo;
  return null;
}

async function initAI() {
  const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      delegate: "CPU"
    },
    runningMode: "VIDEO",
    numHands: 1
  });
}

startBtn.addEventListener("click", async () => {
  startBtn.disabled = true;
  startBtn.innerText = "Đang tải AI...";

  try {
    await initAI();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false
    });
    video.srcObject = stream;
    await video.play();

    startBtn.style.display = "none";
    nextSpawnAt = performance.now();
    requestAnimationFrame(gameLoop);
  } catch (error) {
    console.error(error);
    startBtn.disabled = false;
    startBtn.innerText = "THỬ LẠI";
    alert("Không thể khởi động game: " + (error.message || "Kiểm tra webcam và kết nối mạng."));
  }
});

// Khoảng cách có sửa tỉ lệ khung hình (tọa độ MediaPipe chuẩn hóa 0..1 nên bị méo nếu không nhân kích thước video)
function dist(a, b) {
  const w = video.videoWidth || 1;
  const h = video.videoHeight || 1;
  return Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
}

// Ánh xạ vùng trung tâm webcam [0.2..0.8] ra toàn màn hình để đỡ phải vươn tay xa
function mapHandAxis(v) {
  return Math.min(1, Math.max(0, (v - 0.2) / 0.6));
}

// Nhận diện tay hình khẩu súng: ngón trỏ thẳng, các ngón còn lại co, ngón cái là cò
function detectGun(lm) {
  const palm = dist(lm[0], lm[9]);

  // Ngón trỏ thẳng: đầu ngón xa cổ tay hơn khớp giữa
  const indexStraight = dist(lm[0], lm[8]) > dist(lm[0], lm[6]) * 1.15;

  // Ngón giữa, áp út, út co lại: đầu ngón gần cổ tay hơn khớp giữa
  let curled = 0;
  for (const [tip, pip] of [[12, 10], [16, 14], [20, 18]]) {
    if (dist(lm[0], lm[tip]) < dist(lm[0], lm[pip]) * 1.05) curled++;
  }

  // Cò súng: khoảng cách đầu ngón cái tới gốc ngón giữa / độ dài lòng bàn tay
  const thumbRatio = dist(lm[4], lm[9]) / palm;
  return { isGun: indexStraight && curled >= 2, thumbRatio };
}

function triggerShoot(x, y) {
  const t = performance.now();
  if (t - lastShootAt < SHOOT_DELAY) return;
  lastShootAt = t;

  isShooting = true;
  setTimeout(() => (isShooting = false), 150);
  playSfx("shoot");

  let hitAny = false;
  for (let i = ducks.length - 1; i >= 0; i--) {
    const d = ducks[i];
    const hit = x >= d.x && x <= d.x + d.w && y >= d.y && y <= d.y + d.h;
    if (!hit) continue;

    hitAny = true;
    d.hp--;

    if (d.type === "faker") {
      playSfx("faker_hit");
      if (d.hp > 0) {
        d.x = 60 + Math.random() * (canvas.width - d.w - 120);
        d.y = 60 + Math.random() * (canvas.height - 220);
        d.dir *= -1;
        d.speedX = Math.abs(d.speedX) * d.dir;
        d.transformed = true;
        break;
      }
    } else if (d.type === "dat09") {
      playSfx("dat09_hit");
    } else if (d.type === "ronaldo") {
      playSfx("ronaldo_hit");
    } else {
      playSfx("duck1_hit");
    }

    ducks.splice(i, 1);
    fallingDucks.push({
      x: d.x, y: d.y, w: d.w, h: d.h, dir: d.dir,
      vx: d.speedX * 0.3, vy: -3, rot: 0,
      img: getDuckImage(d),
      fallImg: getFallImage(d.type)
    });
    killedInWave++;
    score += d.type === "normal" ? 10 : 20;
    break; // 1 viên đạn chỉ trúng 1 mục tiêu
  }

  shotFx = { x, y, hit: hitAny, at: t };
}

function gameLoop(now) {
  if (!handLandmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    requestAnimationFrame(gameLoop);
    return;
  }

  // --- A. Xử lý AI nhận diện tay ---
  const results = handLandmarker.detectForVideo(video, now);
  if (results.landmarks && results.landmarks.length > 0) {
    const lm = results.landmarks[0];

    // Dùng khớp gốc ngón trỏ (lm[5]) để tâm ngắm không bị giật khi gập ngón cái
    const targetX = mapHandAxis(1 - lm[5].x) * canvas.width;
    const targetY = mapHandAxis(lm[5].y) * canvas.height;
    aimX += (targetX - aimX) * 0.35;
    aimY += (targetY - aimY) * 0.35;

    // Lưu lịch sử vị trí ngắm (giữ ~300ms)
    aimHistory.push({ t: now, x: aimX, y: aimY });
    while (aimHistory.length && now - aimHistory[0].t > 300) aimHistory.shift();

    const { isGun, thumbRatio } = detectGun(lm);
    debugText = `Súng: ${isGun ? "CÓ" : "KHÔNG"} | Cò: ${thumbRatio.toFixed(2)}`;

    if (isGun) {
      if (thumbRatio < THUMB_UP) {
        thumbArmed = true;
        downFrames = 0;
      } else if (thumbRatio >= THUMB_DOWN && thumbArmed) {
        downFrames++;
        if (downFrames >= 2) { // gập đủ 2 frame liên tiếp để tránh nhiễu
          thumbArmed = false;
          // Dùng vị trí ngắm ~120ms trước, lúc tay chưa rung do gập ngón cái
          const past = aimHistory.find(p => now - p.t <= 120) || { x: aimX, y: aimY };
          triggerShoot(past.x, past.y);
        }
      } else {
        downFrames = 0;
      }
    } else {
      downFrames = 0;
    }
  } else {
    debugText = "Không thấy tay";
  }

  // --- B. Quản lý đợt xuất hiện ---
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
    spawnDuck();
    spawnedInWave++;
    nextSpawnAt = now + 1800; // Giãn nhịp xuất hiện lên 1.8s
  } else if (spawnedInWave >= quota && ducks.length === 0) {
    nextWaveAt = now + 3500; // Hết vịt trong đợt (bắn trúng hay bay thoát) thì qua đợt mới
  }

  // --- C. Vẽ nền, vịt và giao diện ---
  if (IMGS.bg.complete && IMGS.bg.naturalWidth > 0) {
    ctx.drawImage(IMGS.bg, 0, 0, canvas.width, canvas.height);
  } else {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  for (let i = ducks.length - 1; i >= 0; i--) {
    const d = ducks[i];
    d.x += d.speedX;
    d.y += d.speedY;
    if (d.y < 30 || d.y > canvas.height - 150) d.speedY *= -1;
    if (Math.random() < 0.015) d.speedY *= -1; // Đổi hướng lên/xuống ngẫu nhiên

    // Bay khỏi màn hình thì thoát luôn, không lặp lại
    if (d.x < -d.w - 20 || d.x > canvas.width + 20) {
      ducks.splice(i, 1);
      continue;
    }

    const img = getDuckImage(d);
    ctx.save();
    ctx.translate(d.x + d.w / 2, d.y + d.h / 2);
    ctx.scale(d.dir, 1); // Lật hình theo chiều bay (ảnh gốc hướng sang phải)
    if (img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -d.w / 2, -d.h / 2, d.w, d.h);
    } else {
      ctx.fillStyle = d.type === "faker" ? "#a855f7" : d.type === "normal" ? "#facc15" : "#ef4444";
      ctx.fillRect(-d.w / 2, -d.h / 2, d.w, d.h);
    }
    ctx.restore();
  }

  // Vẽ vịt rơi xuống (dùng ảnh rơi riêng của từng loại, không có thì dùng ảnh gốc và xoay)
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
    if (!hasOwnFall) ctx.rotate(f.rot); // Faker (hoặc thiếu ảnh rơi) thì xoay tròn khi rơi
    if (fallImg.complete && fallImg.naturalWidth > 0) {
      ctx.drawImage(fallImg, -f.w / 2, -f.h / 2, f.w, f.h);
    } else {
      ctx.fillStyle = "#facc15";
      ctx.fillRect(-f.w / 2, -f.h / 2, f.w, f.h);
    }
    ctx.restore();
  }

  // Hiệu ứng vòng nổ khi bắn (vàng = trúng, trắng = trượt)
  if (shotFx) {
    const age = now - shotFx.at;
    if (age < 260) {
      const p = age / 260;
      ctx.save();
      ctx.strokeStyle = shotFx.hit ? `rgba(255, 215, 0, ${1 - p})` : `rgba(255, 255, 255, ${1 - p})`;
      ctx.lineWidth = shotFx.hit ? 5 : 3;
      ctx.beginPath();
      ctx.arc(shotFx.x, shotFx.y, 12 + p * 38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else {
      shotFx = null;
    }
  }

  // Vẽ tâm ngắm + vòng nạp đạn
  const reloadProgress = Math.min(1, (now - lastShootAt) / SHOOT_DELAY);
  ctx.strokeStyle = isShooting ? "#ff2e2e" : reloadProgress < 1 ? "#ffaa00" : "#00ff00";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(aimX, aimY, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * reloadProgress);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(aimX - 30, aimY); ctx.lineTo(aimX + 30, aimY);
  ctx.moveTo(aimX, aimY - 30); ctx.lineTo(aimX, aimY + 30);
  ctx.stroke();

  // Hiển thị Điểm & Đợt
  ctx.fillStyle = "#fff";
  ctx.font = "bold 24px sans-serif";
  ctx.fillText(`Đợt: ${wave} | Đã hạ: ${killedInWave}/${quota} | Điểm: ${score}`, 20, 38);

  // Số debug để chỉnh ngưỡng (xóa 3 dòng này khi chơi chính thức)
  ctx.fillStyle = "#0ff";
  ctx.font = "18px sans-serif";
  ctx.fillText(debugText, 20, 66);

  if (nextWaveAt > 0) {
    const secLeft = Math.max(0, (nextWaveAt - now) / 1000).toFixed(1);
    ctx.fillStyle = "#ffeb3b";
    ctx.font = "bold 36px sans-serif";
    ctx.fillText(`Hết đợt ${wave}! Đợt mới sau ${secLeft}s...`, canvas.width / 2 - 230, canvas.height / 2);
  }

  requestAnimationFrame(gameLoop);
}
