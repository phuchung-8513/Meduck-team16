import { HandLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const video = document.getElementById("webcam");

const THUMB_DOWN = 1.03;   // Nhấp nhẹ ngón cái xuống là bắn
const THUMB_UP = 0.94;     // Nhả cò nhanh

let handLandmarker = null;
let mediaStream = null;
let thumbArmed = true;
let downFrames = 0;
const aimHistory = [];

export async function initAI() {
  if (handLandmarker) return;
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
  );
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      delegate: "CPU"
    },
    runningMode: "VIDEO",
    numHands: 1
  });
}

export async function startWebcam() {
  if (!mediaStream) {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false
    });
  }
  video.srcObject = mediaStream;
  video.classList.remove("hidden");
  await video.play();
}

export function stopWebcam() {
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  video.srcObject = null;
  video.classList.add("hidden");
}

function dist(a, b) {
  const w = video.videoWidth || 1;
  const h = video.videoHeight || 1;
  return Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
}

// Ánh xạ vùng trung tâm [0.28..0.72] ra toàn màn hình để đỡ mỏi tay
function mapHandAxis(v) {
  return Math.min(1, Math.max(0, (v - 0.28) / 0.44));
}

function detectGun(lm) {
  const palm = dist(lm[0], lm[9]);
  const indexStraight = dist(lm[0], lm[8]) > dist(lm[0], lm[6]) * 1.12;

  let curled = 0;
  for (const [tip, pip] of [[12, 10], [16, 14], [20, 18]]) {
    if (dist(lm[0], lm[tip]) < dist(lm[0], lm[pip]) * 1.08) curled++;
  }

  const thumbRatio = dist(lm[4], lm[9]) / palm;
  return { isGun: indexStraight && curled >= 1, thumbRatio };
}

export function processCameraFrame(now, canvasWidth, canvasHeight) {
  if (!handLandmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    return null;
  }

  const results = handLandmarker.detectForVideo(video, now);
  if (!results.landmarks || results.landmarks.length === 0) {
    downFrames = 0;
    return { found: false, debugText: "Không thấy tay" };
  }

  const lm = results.landmarks[0];
  const targetX = mapHandAxis(1 - lm[5].x) * canvasWidth;
  const targetY = mapHandAxis(lm[5].y) * canvasHeight;

  aimHistory.push({ t: now, x: targetX, y: targetY });
  while (aimHistory.length && now - aimHistory[0].t > 300) aimHistory.shift();

  const { isGun, thumbRatio } = detectGun(lm);
  let shouldShoot = false;
  let shootX = targetX;
  let shootY = targetY;

  if (isGun) {
    if (thumbRatio < THUMB_UP) {
      thumbArmed = true;
      downFrames = 0;
    } else if (thumbRatio >= THUMB_DOWN && thumbArmed) {
      downFrames++;
      if (downFrames >= 2) {
        thumbArmed = false;
        shouldShoot = true;
        const past = aimHistory.find((p) => now - p.t <= 120) || { x: targetX, y: targetY };
        shootX = past.x;
        shootY = past.y;
      }
    } else {
      downFrames = 0;
    }
  } else {
    downFrames = 0;
  }

  return {
    found: true,
    targetX,
    targetY,
    shouldShoot,
    shootX,
    shootY,
    debugText: `Súng: ${isGun ? "CÓ" : "KHÔNG"} | Cò: ${thumbRatio.toFixed(2)}`
  };
}