// Blooming Oracle - classroom-scale prototype
// p5.js + ml5.js HandPose

let video;
let handPose;
let hands = [];

let state = "WELCOME";
let stateStarted = 0;
let mouseMode = false;
let cameraReady = false;

let flower;
let garden = [];
let flowerCount = 0; // how many flowers have ever been finished, for postcard numbers
let openAmount = 0.1;
let targetOpen = 0.1;
let paletteIndex = 0;
let bloomHold = 0;
let chooseHold = 0;
let selectedSpecies = 0;
let stillHold = 0;
let targetLean = 0;
let lastFrameTime = 0;
let paperTexture;
let reduceMotion = false;
let lastHandsSeen = 0;
let chooseMarkerX = null; // where the hands point on the Select screen (0..1), or null
let shapeActivity = [0, 0, 0, 0, 0]; // recent movement for color, bend, size, petal shape, pattern
let particles = [];
let flowerAnchor = null; // where the flower head sits between the hands (canvas px)
let prevTips = {}; // last fingertip position per hand, for pollen trails
let floatPetals = []; // petals drifting in the air during Shape
let gathered = 0; // petals that have settled on the flower
let lastGatherAt = 0;
let calm = 0; // 0 = hands moving fast, 1 = hands slow and steady
let lastShapeSample = null;
let lastBloomLevel = 0; // for the rising notes while the petals open
let cameraIssue = false; // camera denied or not starting
let audioCtx = null;
let masterGain = null;
let soundOn = true;

// How hand speed turns into calm. Speeds are in screen-widths (or radians) per second.
// Tune these after playtesting with real hands: raise CALM_DEADZONE if calm never reaches 1.
const CALM_DEADZONE = 0.15;
const CALM_RANGE = 0.6;

// Timings in milliseconds.
const TIMING = {
  welcomeDelay: 1500, // wait before two hands can start a new round
  chooseHold: 2000, // keep the hands on one flower this long to choose it
  grow: 2400, // seed-to-bud growth animation at the start of Bloom
  bloomHold: 2000, // keep the petals open this long to finish Bloom
  shapeMin: 4000, // free play in Shape before stillness can finish it
  shapeStill: 4000, // stay calm this long to finish Shape (petals gather meanwhile)
  cameraWait: 8000, // show camera help if the camera hasn't started by then
  result: 8000, // reading time on the Oracle screen
  postcard: 15000, // time to scan the QR code or photograph the postcard
  garden: 9000, // time in the garden before returning to Welcome
  idle: 8000 // no hands for this long during an interaction resets it
};

// Text for the gesture card at the start of each interactive step.
const INTROS = {
  CHOOSE: {
    step: "STEP 1 OF 3",
    title: "Choose a seed",
    hands: "Hold up both hands. Move them left or right to point at a flower, then keep them still.",
    mouse: "Move the mouse across the flowers and click the one you want."
  },
  GROW: {
    step: "STEP 2 OF 3",
    title: "Let it bloom",
    hands: "Your flower grows between your hands. Start with them close together, then slowly pull them apart to open the petals.",
    mouse: "Move the mouse up to open the petals."
  },
  SHAPE: {
    step: "STEP 3 OF 3",
    title: "Give it a personality",
    hands: "Move both hands left or right to pick a color, tilt to bend it, widen to grow it, curl or open your fingers to reshape the petals. Then stay still: calm hands draw petals to your flower.",
    mouse: "Move the mouse left or right to pick a color, up or down to bend. Move slowly to draw petals in, then click."
  }
};

const COLORS = {
  cream: "#F8F1E7",
  ink: "#332435",
  muted: "#788572",
  pink: "#D27891",
  palePink: "#F1D7DE",
  paleGreen: "#E2E9DC",
  yellow: "#FFD447"
};

const PALETTES = [
  { petal: "#F0442F", petal2: "#F28BC5", center: "#F4C9E4", stem: "#238B57" },
  { petal: "#C8B8F4", petal2: "#2C69C9", center: "#F0442F", stem: "#2C69C9" },
  { petal: "#F28BC5", petal2: "#F0442F", center: "#FFF7E8", stem: "#238B57" },
  { petal: "#F5D432", petal2: "#FFF7E8", center: "#F06055", stem: "#238B57" },
  { petal: "#2C69C9", petal2: "#C8B8F4", center: "#F28BC5", stem: "#F0442F" }
];

// The colors a visitor can pick in Shape, in rainbow order from left to right.
const COLOR_SWATCHES = [
  { name: "Coral", hue: 6 },
  { name: "Apricot", hue: 28 },
  { name: "Sunshine", hue: 48 },
  { name: "Mint", hue: 150 },
  { name: "Sky", hue: 198 },
  { name: "Blue", hue: 224 },
  { name: "Lilac", hue: 266 },
  { name: "Rose", hue: 326 }
];
let colorPointer = null; // where the hands are along the color row in Shape (0..1), or null

// Turn a hue (0-360), saturation and lightness (0-100) into a hex color.
function hslHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
  return "#" + hex(f(0)) + hex(f(8)) + hex(f(4));
}

// Colors for one flower. New flowers have a hue anywhere on the color wheel;
// older saved flowers only have one of the five fixed palettes.
function paletteFor(data) {
  if (typeof data.hue !== "number") return PALETTES[data.palette];
  const h = data.hue;
  const greenish = h > 75 && h < 175;
  return {
    petal: hslHex(h, 80, 60),
    petal2: hslHex(h + 12, 85, 80), // a lighter shade of the same color, so the flower reads as one color
    center: hslHex(h + 160, 75, 64),
    stem: greenish ? "#2C69C9" : "#238B57", // a blue stem when the petals are green
    deep: hslHex(h, 70, 38), // for text on the postcard
    backdrop: hslHex(h + 180, 72, 82) // postcard sky, opposite the petal color
  };
}

const FLOWERS = [
  {
    name: "Daisy",
    meaning: "New beginnings",
    messages: [
      "You do not have to bloom all at once.",
      "A small beginning is still a beginning.",
      "Make room for something new today."
    ]
  },
  {
    name: "Tulip",
    meaning: "Care and quiet devotion",
    messages: [
      "Let someone take care of you, too.",
      "Softness can still take up space.",
      "The care you give can return to you."
    ]
  },
  {
    name: "Lily of the Valley",
    meaning: "The return of happiness",
    messages: [
      "Lighter moments are already on their way.",
      "Leave a little space for joy to return.",
      "Rest now. Happiness knows the way back."
    ]
  },
  {
    name: "Baby's Breath",
    meaning: "Gentle, lasting kindness",
    messages: [
      "Small kindnesses are never wasted.",
      "You are part of someone's quiet good day.",
      "You are held by more care than you notice."
    ]
  },
  {
    name: "Peony",
    meaning: "Abundance and confidence",
    messages: [
      "Good things can grow one layer at a time.",
      "There is more of you ready to unfold.",
      "Be generous with your own heart today."
    ]
  }
];

function preload() {
  if (window.POSTCARD_VIEW) return; // the phone postcard page needs no hand tracking
  handPose = ml5.handPose({ maxHands: 2, flipped: true });
}

function setup() {
  // postcard.html reuses this file only to draw one postcard.
  if (window.POSTCARD_VIEW) {
    setupPostcardView();
    return;
  }
  createCanvas(windowWidth, windowHeight);
  pixelDensity(1);
  textFont("DM Sans");
  noStroke();
  paperTexture = makePaperTexture();
  reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  video = createCapture(VIDEO, { flipped: true }, () => {
    cameraReady = true;
    cameraIssue = false;
  });
  // If the visitor's browser has blocked the camera, show the help panel right away.
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions
      .query({ name: "camera" })
      .then((status) => {
        if (status.state === "denied") cameraIssue = true;
        status.onchange = () => {
          if (status.state === "granted") location.reload();
        };
      })
      .catch(() => {});
  }
  video.size(640, 480);
  video.hide();

  handPose.detectStart(video, gotHands);
  loadGarden();
  loadFlowerCount();
  startNewFlower();
  lastFrameTime = millis();
}

function draw() {
  if (window.POSTCARD_VIEW) return;
  const now = millis();
  const dt = min(now - lastFrameTime, 100);
  lastFrameTime = now;

  if (hands.length >= 2) lastHandsSeen = now;
  if (!cameraReady && !mouseMode && now > TIMING.cameraWait) cameraIssue = true;
  updateAutoFlow(now);
  updateIntroDwell(dt);
  updateFlowerAnchor();
  updateHandTrails();

  background(COLORS.cream);
  drawCollageBackdrop();
  drawGardenBackground();

  if (state === "WELCOME") {
    drawWelcome();
  } else if (state === "CHOOSE") {
    updateChoose(dt);
    drawChooseScreen();
  } else if (state === "GROW") {
    updateGrow(dt);
    drawGrowScreen();
  } else if (state === "SHAPE") {
    updateShape(dt);
    drawShapeScreen();
  } else if (state === "RESULT") {
    drawResultScreen();
  } else if (state === "POSTCARD") {
    drawPostcardScreen();
  } else if (state === "GARDEN") {
    drawCollectiveGarden();
  }

  updateAndDrawParticles(dt);
  drawIntroCard();
  drawFingertipCursors();
  drawStateTransition();
  drawHeader();
  image(paperTexture, 0, 0, width, height);
}

// ---------- Gesture card state ----------
// Each interactive step opens with a gesture card. It stays until the visitor
// rests a fingertip on "I'm ready" (or clicks), so they choose when to start.
let introDismissedAt = null; // millis() when the card was dismissed, or null while it shows
let introDwell = 0; // how long a fingertip has rested on the ready button

// True while the gesture card is showing. Hand input is ignored until it ends.
function introActive() {
  return INTROS[state] !== undefined && introDismissedAt === null;
}

function dismissIntro() {
  if (introDismissedAt !== null) return;
  introDismissedAt = millis();
  introDwell = 0;
  lastHandsSeen = millis();
  playChord([0, 2, 4], 0.06, 0.6, 0.08);
}

// Time since the gesture card was dismissed, in milliseconds (0 while it shows).
function activeAge() {
  if (!INTROS[state]) return millis() - stateStarted;
  return introDismissedAt === null ? 0 : millis() - introDismissedAt;
}

// Card geometry, shared by drawing and the fingertip hit test.
function introCardRect() {
  const cw = min(640, width * 0.86);
  const ch = min(420, height * 0.8);
  return { cx: width / 2, cy: height / 2 + 10, cw, ch, top: height / 2 + 10 - ch / 2 };
}

function readyButtonRect() {
  const c = introCardRect();
  return { x: c.cx, y: c.top + c.ch * 0.86, w: 230, h: 58 };
}

function updateIntroDwell(dt) {
  if (!introActive()) return;
  const b = readyButtonRect();
  const over = touchPoints().some((p) => abs(p.x - b.x) < b.w / 2 + 14 && abs(p.y - b.y) < b.h / 2 + 14);
  if (over) {
    introDwell += dt;
    if (introDwell > 1200) dismissIntro();
  } else {
    introDwell = max(0, introDwell - dt * 2);
  }
  // The visitor is clearly present while reading the card; don't idle-reset.
  if (hands.length > 0) lastHandsSeen = millis();
}

// Moves the experience forward without a mouse or keyboard,
// and resets it when the visitor walks away mid-interaction.
function updateAutoFlow(now) {
  if (mouseMode) return;
  const age = now - stateStarted;

  if ((state === "CHOOSE" || state === "GROW" || state === "SHAPE") && now - lastHandsSeen > TIMING.idle) {
    startNewFlower();
    changeState("WELCOME");
  } else if (state === "RESULT" && age > TIMING.result) {
    changeState("POSTCARD");
  } else if (state === "POSTCARD" && age > TIMING.postcard) {
    addFlowerToGarden();
    changeState("GARDEN");
  } else if (state === "GARDEN" && age > TIMING.garden) {
    startNewFlower();
    changeState("WELCOME");
  }
}

function drawStateTransition() {
  if (reduceMotion || state === "WELCOME") return;
  const age = millis() - stateStarted;
  if (age > 420) return;
  fill(248, 241, 231, map(age, 0, 420, 235, 0));
  rect(0, 0, width, height);
}

function drawCollageBackdrop() {
  push();
  noStroke();

  fill(242, 139, 197, state === "WELCOME" ? 34 : 22);
  beginShape();
  vertex(width * 0.48, -20);
  vertex(width * 0.73, 0);
  vertex(width * 0.69, height * 0.12);
  vertex(width * 0.92, height * 0.16);
  vertex(width + 20, height * 0.1);
  vertex(width + 20, -20);
  endShape(CLOSE);

  fill(35, 139, 87, state === "WELCOME" ? 28 : 18);
  beginShape();
  vertex(-20, height * 0.72);
  vertex(width * 0.18, height * 0.65);
  vertex(width * 0.34, height * 0.74);
  vertex(width * 0.28, height + 20);
  vertex(-20, height + 20);
  endShape(CLOSE);

  fill(245, 212, 50, 22);
  circle(width * 0.88, height * 0.78, min(width, height) * 0.28);
  pop();
}

function drawPaperPanel(cx, cy, w, h, colorValue) {
  push();
  translate(cx, cy);
  fill(colorValue);
  noStroke();
  beginShape();
  vertex(-w * 0.47, -h * 0.5);
  vertex(-w * 0.08, -h * 0.52);
  vertex(w * 0.5, -h * 0.46);
  vertex(w * 0.48, -h * 0.05);
  vertex(w * 0.52, h * 0.48);
  vertex(w * 0.12, h * 0.51);
  vertex(-w * 0.49, h * 0.46);
  vertex(-w * 0.51, h * 0.06);
  endShape(CLOSE);
  pop();
}

function makePaperTexture() {
  const texture = createGraphics(700, 500);
  texture.pixelDensity(1);
  texture.clear();
  texture.noStroke();
  randomSeed(46);
  for (let i = 0; i < 9000; i++) {
    const value = random() > 0.5 ? 70 : 255;
    texture.fill(value, value, value, random(2, 10));
    texture.circle(random(texture.width), random(texture.height), random(0.4, 1.8));
  }
  // Reseed so flowers, palettes and messages stay random after the fixed texture.
  randomSeed(Math.floor(Math.random() * 1e9));
  return texture;
}

function gotHands(results) {
  hands = results;
}

function startNewFlower() {
  flower = {
    species: 0,
    palette: floor(random(PALETTES.length)),
    colorIndex: floor(random(COLOR_SWATCHES.length)),
    petalShape: 0.55, // 0 = thin pointed petals, 1 = wide round petals (fingers in Shape)
    open: 0.1,
    lean: random(-0.08, 0.08),
    size: 1, // head size, set by hand height in Shape
    detail: 0.5, // pattern density, set by hand distance in Shape
    grow: 0, // 0 = seed, 1 = fully grown stem and bud (animated in Bloom)
    seed: random(1000),
    message: ""
  };
  flower.hue = COLOR_SWATCHES[flower.colorIndex].hue;
  colorPointer = null;
  openAmount = 0.1;
  targetOpen = 0.1;
  paletteIndex = flower.palette;
  bloomHold = 0;
  chooseHold = 0;
  stillHold = 0;
  targetLean = 0;
  chooseMarkerX = null;
  shapeActivity = [0, 0, 0, 0, 0];
}

function changeState(next) {
  const previous = state;
  state = next;
  stateStarted = millis();
  lastHandsSeen = stateStarted;
  introDismissedAt = null;
  introDwell = 0;
  if (next !== "GROW" && next !== "SHAPE") flowerAnchor = null;

  if (next === "CHOOSE") {
    chooseHold = 0;
    if (previous === "WELCOME") playChord([0, 4], 0.08, 0.8, 0.08);
  }

  if (next === "GROW") {
    flower.grow = reduceMotion ? 1 : 0;
    bloomHold = 0;
    lastBloomLevel = 0;
    if (previous === "CHOOSE") playChord([0, 2, 4, 7], 0.09, 1.1, 0.1);
  }

  if (next === "SHAPE") {
    stillHold = 0;
    flower.grow = 1;
    flower.detail = 0.15;
    gathered = 0;
    calm = 0;
    lastShapeSample = null;
    floatPetals = [];
    shapeActivity = [0, 0, 0, 0, 0];
    // Celebrate the finished bloom.
    if (previous === "GROW") {
      burstAtFlower(stageFlowerLayout(), 28);
      playChord([5, 7, 9, 12], 0.07, 1.2, 0.11);
    }
  }

  if (next === "RESULT") {
    flower.grow = 1;
    flower.open = max(openAmount, 0.82);
    flower.palette = paletteIndex;
    flower.message = FLOWERS[flower.species].messages[messageIndexFor(flower)];
    // Every finished flower gets the next number: No. 001, No. 002...
    flowerCount++;
    flower.number = flowerCount;
    flower.date = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time
    saveFlowerCount();
    burstAtFlower(resultFlowerLayout(), 36);
    playChord([0, 4, 7, 9, 12, 14], 0.16, 2.2, 0.1);
  }

  if (next === "POSTCARD") playChord([7, 12], 0.12, 1.2, 0.07);
  if (next === "GARDEN") playChord([0, 2, 4, 7, 9], 0.14, 1.8, 0.08);
}

// The finished shape chooses the message: leaning left, standing upright,
// or leaning right each gives one of the species' three messages.
function messageIndexFor(f) {
  if (f.lean < -0.1) return 0;
  if (f.lean > 0.1) return 2;
  return 1;
}

function updateChoose(dt) {
  const control = getHandControl();
  if (introActive()) return;

  // The pointer moves smoothly so a selection doesn't flicker between neighbors.
  const pointer = mouseMode
    ? constrain(map(mouseX, width * 0.08, width * 0.92, 0, 1), 0, 0.999)
    : control.valid
      ? control.midX
      : null;
  if (pointer === null) {
    chooseMarkerX = null;
    chooseHold = max(0, chooseHold - dt);
    return;
  }
  chooseMarkerX = chooseMarkerX === null ? pointer : lerp(chooseMarkerX, pointer, 0.25);

  const nextSpecies = constrain(floor(chooseMarkerX * FLOWERS.length), 0, FLOWERS.length - 1);
  if (nextSpecies === selectedSpecies) {
    chooseHold += dt;
  } else {
    selectedSpecies = nextSpecies;
    chooseHold = 0;
    playNote(scaleNote(5 + nextSpecies), 0.35, 0.07, "sine");
  }

  flower.species = selectedSpecies;

  if (!mouseMode && chooseHold > TIMING.chooseHold) {
    changeState("GROW");
  }
}

// 0..1 progress of the seed-to-bud animation.
function growDone() {
  return flower.grow >= 1;
}

function updateGrow(dt) {
  const control = getHandControl();
  if (introActive()) return;

  // First the seed sprouts into a stem and bud on its own.
  if (!growDone()) {
    const before = flower.grow;
    flower.grow = min(1, flower.grow + dt / TIMING.grow);
    flower.open = lerp(flower.open, 0.1, 0.1);
    // Low notes as the stem rises, a brighter one when the bud pops.
    [0.12, 0.28, 0.44].forEach((mark, i) => {
      if (before < mark && flower.grow >= mark) playNote(scaleNote(i), 0.5, 0.08, "sine");
    });
    if (before < 0.6 && flower.grow >= 0.6) playNote(scaleNote(7), 0.8, 0.1);
    return;
  }

  // Bloom only teaches one action: hand distance opens the petals.
  // Color is left for the Shape stage.
  if (mouseMode) {
    targetOpen = constrain(map(mouseY, height * 0.82, height * 0.18, 0, 1), 0, 1);
  } else if (control.valid) {
    targetOpen = control.open;
  }

  openAmount = lerp(openAmount, targetOpen, 0.1);
  flower.open = openAmount;

  // Each step of opening plays the next note up: the wider, the higher.
  const level = floor(openAmount * 8);
  if (level > lastBloomLevel) {
    playNote(scaleNote(4 + level), 0.7, 0.09);
    lastBloomLevel = level;
  } else if (level < lastBloomLevel - 1) {
    lastBloomLevel = level;
  }

  if (openAmount > 0.8 && (mouseMode || control.valid)) {
    bloomHold += dt;
    // A few petals drift up while the flower is held open.
    if (!reduceMotion && random() < 0.18) {
      const layout = stageFlowerLayout();
      spawnParticle(layout.x + random(-60, 60) * layout.s, layout.headY, paletteFor(flower), true);
    }
  } else {
    bloomHold = max(0, bloomHold - dt * 1.5);
  }

  if (bloomHold > TIMING.bloomHold) {
    changeState("SHAPE");
  }
}

function updateShape(dt) {
  const control = getHandControl();
  flower.open = lerp(flower.open, 0.95, 0.05);
  updateFloatPetals(dt);
  if (introActive()) return;

  // Slide for color, tilt to bend, widen to grow.
  let sample = null;
  if (mouseMode) {
    sample = { x: constrain(mouseX / width, 0, 1), tilt: map(mouseY, 0, height, -0.28, 0.28), spread: null, fingers: null };
  } else if (control.valid) {
    sample = { x: control.midX, tilt: control.tilt, spread: control.spread, fingers: control.fingers };
  }

  if (sample) {
    // Color works like Select: moving both hands left or right picks one swatch from a row.
    // Only the middle of the camera is used, so visitors don't have to walk across the room,
    // and a small dead band keeps the color from flickering while they tilt or widen.
    colorPointer = mouseMode ? sample.x : map(sample.x, 0.2, 0.8, 0, 0.999, true);
    const n = COLOR_SWATCHES.length;
    const current = flower.colorIndex ?? 0;
    const cellLeft = current / n - 0.03;
    const cellRight = (current + 1) / n + 0.03;
    if (colorPointer < cellLeft || colorPointer > cellRight) {
      flower.colorIndex = constrain(floor(colorPointer * n), 0, n - 1);
      shapeActivity[0] = 1;
      playNote(scaleNote(3 + flower.colorIndex), 0.25, 0.05, "sine");
    }
    // Ease toward the chosen hue along the short way round the color wheel.
    const targetHue = COLOR_SWATCHES[flower.colorIndex ?? 0].hue;
    const delta = ((targetHue - flower.hue + 540) % 360) - 180;
    flower.hue = (flower.hue + delta * 0.15 + 360) % 360;
    paletteIndex = constrain(floor((flower.hue / 360) * PALETTES.length), 0, PALETTES.length - 1);
    flower.palette = paletteIndex;
    if (sample.fingers !== null) {
      flower.petalShape = lerp(flower.petalShape, sample.fingers, 0.08);
    }
    flower.lean = lerp(flower.lean, constrain(sample.tilt, -0.3, 0.3), 0.08);
    if (sample.spread !== null) {
      flower.size = lerp(flower.size, map(sample.spread, 0.2, 0.9, 0.82, 1.22, true), 0.08);
    }

    // Calm grows when the hands move slowly and fades when they move fast.
    if (lastShapeSample) {
      const dx = abs(sample.x - lastShapeSample.x);
      const dTilt = abs(sample.tilt - lastShapeSample.tilt);
      const dSpread = sample.spread !== null && lastShapeSample.spread !== null ? abs(sample.spread - lastShapeSample.spread) : 0;
      const dFingers = sample.fingers !== null && lastShapeSample.fingers !== null ? abs(sample.fingers - lastShapeSample.fingers) : 0;
      const moves = [0, dTilt * 14, dSpread * 10, dFingers * 8];
      for (let k = 0; k < 4; k++) {
        shapeActivity[k] = max(shapeActivity[k] * 0.94, min(1, moves[k]));
      }
      const speed = ((dx + dTilt * 0.7 + dSpread * 0.5) / max(dt, 1)) * 1000;
      const target = 1 - constrain((speed - CALM_DEADZONE) / CALM_RANGE, 0, 1);
      calm = lerp(calm, target, 0.05);
    }
    lastShapeSample = sample;
  } else {
    calm = lerp(calm, 0, 0.05);
    lastShapeSample = null;
    colorPointer = null;
  }
  shapeActivity[4] *= 0.96;

  // Finish by staying calm, after a few seconds of shaping.
  const canFinish = activeAge() > TIMING.shapeMin;
  if (!mouseMode && canFinish && sample && calm > 0.7) {
    stillHold += dt;
  } else if (!mouseMode) {
    stillHold = max(0, stillHold - dt * 1.2);
  }

  if (!mouseMode && stillHold > TIMING.shapeStill) {
    changeState("RESULT");
  }
}

// ---------- Drifting petals: calm hands draw them to the flower ----------

function spawnFloatPetal(anywhere) {
  const edge = floor(random(4));
  let x = random(width);
  let y = random(height * 0.1, height * 0.9);
  if (!anywhere) {
    if (edge === 0) x = -30;
    if (edge === 1) x = width + 30;
    if (edge === 2) y = -30;
    if (edge === 3) y = height + 30;
  }
  floatPetals.push({
    x,
    y,
    vx: random(-0.6, 0.6),
    vy: random(-0.4, 0.4),
    rot: random(TWO_PI),
    vr: random(-0.02, 0.02),
    palette: floor(random(PALETTES.length)),
    size: random(0.8, 1.25)
  });
}

function updateFloatPetals(dt) {
  const target = 12;
  if (floatPetals.length === 0) {
    for (let i = 0; i < target; i++) spawnFloatPetal(true);
  } else if (floatPetals.length < target && random() < 0.05) {
    spawnFloatPetal(false);
  }

  const step = dt / 16.7;
  const fl = stageFlowerLayout();
  const headR = 40 * fl.s * (flower.size || 1);
  // Kept gentle on purpose: petals drift in one at a time rather than rushing.
  const pull = introActive() ? 0 : max(0, calm - 0.35) * 0.14;
  const push = introActive() ? 0 : max(0, 0.3 - calm) * 0.25;

  for (let i = floatPetals.length - 1; i >= 0; i--) {
    const p = floatPetals[i];
    const dx = fl.x - p.x;
    const dy = fl.headY - p.y;
    const d = max(1, sqrt(dx * dx + dy * dy));

    // Gentle wandering, then attraction (calm) or scattering (busy hands).
    p.vx += random(-0.04, 0.04) * step + (dx / d) * (pull - push) * step;
    p.vy += random(-0.04, 0.04) * step + (dy / d) * (pull - push) * step;
    p.vx *= 0.97;
    p.vy *= 0.97;
    const maxV = 1 + calm * 1.4;
    const v = sqrt(p.vx * p.vx + p.vy * p.vy);
    if (v > maxV) {
      p.vx = (p.vx / v) * maxV;
      p.vy = (p.vy / v) * maxV;
    }
    p.x += p.vx * step;
    p.y += p.vy * step;
    p.rot += (p.vr + p.vx * 0.01) * step;

    if (p.x < -60 || p.x > width + 60 || p.y < -60 || p.y > height + 60) {
      floatPetals.splice(i, 1);
      continue;
    }

    // A petal that reaches the flower settles on it and makes it richer.
    if (state === "SHAPE" && !introActive() && calm > 0.35 && d < headR && millis() - lastGatherAt > 650) {
      lastGatherAt = millis();
      floatPetals.splice(i, 1);
      gathered++;
      flower.detail = min(1, 0.15 + gathered * 0.1);
      shapeActivity[4] = 1;
      if (!reduceMotion) {
        for (let k = 0; k < 6; k++) spawnParticle(p.x, p.y, PALETTES[p.palette], true);
      }
      playNote(scaleNote(7 + (gathered % 6)), 0.9, 0.08);
    }
  }
}

function drawFloatPetals() {
  for (const p of floatPetals) {
    const palette = PALETTES[p.palette];
    const s = p.size * min(width, height) / 620;
    push();
    translate(p.x, p.y);
    rotate(p.rot);
    scale(s);
    softPetal(window, 18, 32, palette.petal, 0);
    translate(0, -6);
    softPetal(window, 8, 18, palette.petal2, 0);
    pop();
  }
}

function getHandControl() {
  if (hands.length < 2) {
    return { valid: false, open: targetOpen };
  }

  // ml5 does not keep the two hands in a fixed order, so sort them left to right.
  // Otherwise the angle flips by about PI whenever the order changes.
  const [first, second] = [hands[0].middle_finger_mcp, hands[1].middle_finger_mcp].sort((a, b) => a.x - b.x);
  const handDistance = dist(first.x, first.y, second.x, second.y);
  const midpointX = (first.x + second.x) / 2;
  const midpointY = (first.y + second.y) / 2;
  const tilt = atan2(second.y - first.y, second.x - first.x);
  // Fully open at about half the camera width, so visitors don't need to stretch.
  const spread = constrain(map(handDistance, 60, 380, 0, 1), 0, 1);

  return {
    valid: true,
    open: spread,
    spread,
    fingers: (fingerOpenness(hands[0]) + fingerOpenness(hands[1])) / 2,
    midX: constrain(midpointX / 640, 0, 1),
    midY: constrain(midpointY / 480, 0, 1),
    tilt: constrain(tilt, -0.3, 0.3)
  };
}

// 0 = a curled fist, 1 = fingers stretched open.
// Compares how far the fingertips are from the wrist with the size of the palm.
function fingerOpenness(hand) {
  const palm = dist(hand.wrist.x, hand.wrist.y, hand.middle_finger_mcp.x, hand.middle_finger_mcp.y);
  if (palm < 1) return 0.5;
  const tips = [hand.index_finger_tip, hand.middle_finger_tip, hand.ring_finger_tip, hand.pinky_finger_tip];
  let reach = 0;
  for (const tip of tips) reach += dist(tip.x, tip.y, hand.wrist.x, hand.wrist.y) / palm;
  return map(reach / tips.length, 1.15, 1.85, 0, 1, true);
}

function drawWelcome() {
  const compact = width < 820;
  const left = compact ? width * 0.1 : width * 0.075;
  const titleY = compact ? height * 0.23 : height * 0.31;

  if (!compact) drawHeroGarden();

  textAlign(LEFT, TOP);
  textFont("DM Sans");
  textStyle(BOLD);
  textSize(12);
  fill(COLORS.pink);
  text("AN INTERACTIVE GARDEN · 2026", left, titleY - 92);

  textFont("Bricolage Grotesque");
  textStyle(BOLD);
  textLeading(constrain(width * 0.062, 54, 82));
  textSize(constrain(width * 0.065, 56, 88));
  fill(COLORS.ink);
  text(compact ? "Blooming Oracle" : "Blooming\nOracle", left, titleY, width * (compact ? 0.8 : 0.42), height * 0.25);

  textFont("DM Sans");
  textStyle(NORMAL);
  textSize(constrain(width * 0.016, 17, 23));
  textLeading(constrain(width * 0.021, 24, 31));
  fill(COLORS.muted);
  text("Shape a flower with your hands. Receive its message. Leave it in a shared garden.", left, titleY + (compact ? 92 : 174), min(440, width * 0.44), 80);

  const actionY = titleY + (compact ? 190 : 268);
  drawPill(left + 145, actionY, mouseMode ? "Click to begin" : "Raise both hands to begin");

  textAlign(LEFT, TOP);
  textSize(14);
  fill(COLORS.muted);
  const status = mouseMode
    ? "Mouse mode is on"
    : cameraReady
      ? "Stand in front of the camera with both palms facing it"
      : "Waiting for camera permission…";
  text(status, left, actionY + 45);

  // The host needs to press N once so the browser allows sound.
  if (!soundReady() && soundOn) {
    textSize(12);
    fill("#BEB4AF");
    text("Host: press N to turn on sound", left, actionY + 66);
  }

  if (cameraIssue && !mouseMode) {
    // Below the button if it fits, otherwise in the upper right.
    if (actionY + 96 + 150 < height) drawCameraHelp(left, actionY + 96);
    else drawCameraHelp(width - min(430, width * 0.44) - 10, 86);
  } else {
    // Show the camera on the welcome screen so visitors see themselves being tracked.
    drawCameraPreview(left, actionY + 100, min(200, width * 0.2));
  }

  if (!mouseMode && hands.length >= 2 && millis() - stateStarted > TIMING.welcomeDelay) {
    changeState("CHOOSE");
  }
}

// Shown on the welcome screen when the camera is blocked or doesn't start.
function drawCameraHelp(x, y) {
  const w = min(430, width * 0.44);
  fill(255, 253, 248, 240);
  rect(x - 14, y - 10, w, 150, 16);
  textAlign(LEFT, TOP);
  textFont("DM Sans");
  textStyle(BOLD);
  textSize(15);
  fill(COLORS.pink);
  text("Camera not available", x, y);
  textStyle(NORMAL);
  textSize(13);
  textLeading(19);
  fill(COLORS.ink);
  text(
    "1. Click the camera icon in the address bar and allow access.\n" +
      "2. Close other apps that use the camera (Zoom, FaceTime…).\n" +
      "3. Press R to try again.\n" +
      "No camera? Press M to play with the mouse.",
    x,
    y + 26,
    w - 24
  );
}

function drawHeroGarden() {
  const centerX = width * 0.75;
  const groundY = height * 0.88;

  fill("#238B57");
  beginShape();
  vertex(width * 0.58, height);
  vertex(width * 0.62, height * 0.76);
  vertex(width * 0.67, height * 0.69);
  vertex(width * 0.72, height * 0.82);
  vertex(width * 0.8, height * 0.7);
  vertex(width * 0.91, height * 0.78);
  vertex(width, height * 0.7);
  vertex(width, height);
  endShape(CLOSE);

  const heroFlowers = [
    { x: centerX - 145, y: groundY + 20, s: 0.85, species: 0, palette: 2, lean: -0.18 },
    { x: centerX, y: groundY + 35, s: 1.25, species: 4, palette: 0, lean: 0.05 },
    { x: centerX + 155, y: groundY + 18, s: 0.9, species: 1, palette: 1, lean: 0.16 }
  ];

  for (const item of heroFlowers) {
    drawFlower(window, item.x, item.y, item.s, {
      species: item.species,
      palette: item.palette,
      open: 0.92,
      lean: item.lean,
      seed: item.x * 0.01
    }, millis() / 1000);
  }

  // One visitor waves hello; the other holds a flower.
  drawTinyPerson(centerX - 55, groundY + 14, 0.72, "#2C69C9", "#FFF7E8", -0.12, { wave: millis() / 1000 });
  drawTinyPerson(centerX + 85, groundY + 22, 0.63, "#F28BC5", "#2C69C9", 0.1, { carry: "#F5D432", facing: -1 });
}

// Shared layout for the Bloom and Shape screens: a text column and a big flower.
function stageLayout() {
  const compact = width < 900;
  const colW = compact ? min(width * 0.84, 520) : min(width * 0.34, 460);
  return {
    compact,
    colX: compact ? (width - colW) / 2 : width * 0.08,
    colW,
    top: compact ? 76 : max(100, height * 0.2)
  };
}

// Where the big flower stands on Bloom and Shape. headY is roughly the flower's center.
// Default spot for the big flower when no hands are guiding it.
function defaultFlowerLayout() {
  const compact = width < 900;
  const s = compact ? min(width, height) / 760 : min(height * 0.62, width * 0.4) / 300;
  const x = compact ? width / 2 : width * 0.68;
  const y = compact ? height * 0.97 : height * 0.86;
  return { x, y, s };
}

// Where the flower stands on Bloom and Shape. With the camera on, its head sits
// between the visitor's hands. headY is roughly the center of the flower head.
function stageFlowerLayout() {
  const d = defaultFlowerLayout();
  const grow = flower.grow ?? 1;
  if (!flowerAnchor) return { x: d.x, y: d.y, s: d.s, headY: d.y - 205 * d.s * grow };
  const s = d.s * 0.85;
  const y = flowerAnchor.y + 205 * s;
  return { x: flowerAnchor.x, y, s, headY: y - 205 * s * grow };
}

function updateFlowerAnchor() {
  if (state !== "GROW" && state !== "SHAPE") {
    flowerAnchor = null;
    return;
  }
  const d = defaultFlowerLayout();
  let target = { x: d.x, y: d.y - 205 * d.s * 0.85 };
  if (mirrorAvailable() && hands.length >= 2) {
    const a = toCanvas(hands[0].middle_finger_mcp);
    const b = toCanvas(hands[1].middle_finger_mcp);
    target = {
      x: constrain((a.x + b.x) / 2, width * 0.1, width * 0.9),
      y: constrain((a.y + b.y) / 2 - 20, height * 0.18, height * 0.7)
    };
  }
  if (!flowerAnchor) {
    flowerAnchor = { ...target };
  } else {
    flowerAnchor.x = lerp(flowerAnchor.x, target.x, 0.12);
    flowerAnchor.y = lerp(flowerAnchor.y, target.y, 0.12);
  }
}

// ---------- Camera mirror ----------

function mirrorAvailable() {
  return !mouseMode && cameraReady && video && video.elt && video.elt.readyState >= 2;
}

// The video fills the canvas like CSS "cover". Hand points use the same mapping.
function videoCover() {
  const sc = max(width / 640, height / 480);
  return { sc, ox: (width - 640 * sc) / 2, oy: (height - 480 * sc) / 2 };
}

function toCanvas(pt) {
  const c = videoCover();
  return { x: c.ox + pt.x * c.sc, y: c.oy + pt.y * c.sc };
}

// The camera mirror stays a real video, but blurred and softened, with a fine
// layer of tiny pixel flowers on top, like looking through patterned frosted glass.
// Visitors see themselves move without a sharp, realistic image of their face.
const MIRROR_BLUR = 7; // pixels of blur at a 1280-pixel-wide screen
const PIXEL_FLOWER_GAP = 26; // spacing of the pixel flowers, in pixels
let pixelFlowerLayer = null;

function drawStageBackdrop(alpha) {
  if (!mirrorAvailable()) {
    fill(248, 241, 231, alpha);
    rect(0, 0, width, height);
    return;
  }

  const c = videoCover();
  const blurPx = max(3, (MIRROR_BLUR * width) / 1280);
  drawingContext.save();
  drawingContext.filter = `blur(${blurPx}px) grayscale(0.45) sepia(0.25) brightness(1.12)`;
  // Draw a little larger than the screen, so the blurred edges stay off screen.
  const pad = blurPx * 3;
  image(video, c.ox - pad, c.oy - pad, 640 * c.sc + pad * 2, 480 * c.sc + pad * 2);
  drawingContext.restore();

  // Warm paper wash, lighter than before so the visitor stays visible.
  fill(248, 241, 231, 140);
  rect(0, 0, width, height);

  image(getPixelFlowerLayer(), 0, 0);
}

// The pixel flowers never change, so draw them once and reuse the picture.
function getPixelFlowerLayer() {
  if (pixelFlowerLayer && pixelFlowerLayer.width === width && pixelFlowerLayer.height === height) {
    return pixelFlowerLayer;
  }
  if (pixelFlowerLayer) pixelFlowerLayer.remove();
  pixelFlowerLayer = createGraphics(width, height);
  const g = pixelFlowerLayer;
  g.noStroke();
  const petals = ["#F28BC5", "#C8B8F4", "#FFF7E8", "#F5D432"];
  const unit = 3; // one "pixel" of a flower
  let row = 0;
  for (let y = PIXEL_FLOWER_GAP / 2; y < height; y += PIXEL_FLOWER_GAP, row++) {
    // Every other row is shifted by half a gap.
    const shift = (row % 2) * (PIXEL_FLOWER_GAP / 2);
    for (let x = shift; x < width + PIXEL_FLOWER_GAP; x += PIXEL_FLOWER_GAP) {
      const petal = color(petals[(row + floor(x / PIXEL_FLOWER_GAP)) % petals.length]);
      petal.setAlpha(150);
      g.fill(petal);
      // A plus-shaped flower: four petal pixels around a center pixel.
      g.rect(x - unit / 2, y - unit * 1.5, unit, unit);
      g.rect(x - unit / 2, y + unit * 0.5, unit, unit);
      g.rect(x - unit * 1.5, y - unit / 2, unit, unit);
      g.rect(x + unit * 0.5, y - unit / 2, unit, unit);
      g.fill(255, 247, 232, 190);
      g.rect(x - unit / 2, y - unit / 2, unit, unit);
    }
  }
  return g;
}

// A paper panel behind the text column, so it stays readable over the camera.
function drawTextPanel(layout, top, bottom) {
  if (!mirrorAvailable()) return;
  const c = color(255, 253, 248, 228);
  drawPaperPanel(layout.colX + layout.colW / 2, (top + bottom) / 2, layout.colW + 70, bottom - top + 56, c);
}

// Points that can touch things on screen: index fingertips, or the mouse.
function touchPoints() {
  if (mouseMode) return [{ x: mouseX, y: mouseY }];
  const pts = [];
  for (const h of hands) {
    if (h.index_finger_tip) pts.push(toCanvas(h.index_finger_tip));
  }
  return pts;
}

function drawFingertipCursors() {
  if (mouseMode) return;
  if (!INTROS[state] && state !== "WELCOME") return;
  const pulse = sin(millis() / 250) * 3;
  for (const p of touchPoints()) {
    noFill();
    stroke(COLORS.pink);
    strokeWeight(3);
    circle(p.x, p.y, 30 + pulse);
    noStroke();
    fill(COLORS.pink);
    circle(p.x, p.y, 8);
  }
  // Fill a ring around the cursor while it rests on the ready button.
  if (introActive() && introDwell > 0) {
    const b = readyButtonRect();
    noFill();
    stroke(COLORS.pink);
    strokeWeight(5);
    arc(b.x, b.y, b.w + 26, b.h + 26, -HALF_PI, -HALF_PI + TWO_PI * min(1, introDwell / 1200));
    noStroke();
  }
}

// ---------- Pollen trails from the fingertips ----------

function updateHandTrails() {
  if (reduceMotion) return;
  const current = {};
  if (mouseMode) {
    current.mouse = { x: mouseX, y: mouseY };
  } else {
    hands.forEach((h, i) => {
      if (h.index_finger_tip) current[h.handedness || i] = toCanvas(h.index_finger_tip);
    });
  }
  for (const key in current) {
    const p = current[key];
    const prev = prevTips[key];
    if (prev) {
      const d = dist(prev.x, prev.y, p.x, p.y);
      if (d > 3 && d < 300 && particles.length < 450) {
        const n = min(3, ceil(d / 16));
        for (let j = 0; j < n; j++) {
          const t = (j + 1) / n;
          spawnPollen(lerp(prev.x, p.x, t), lerp(prev.y, p.y, t));
        }
      }
    }
  }
  prevTips = current;
}

const POLLEN_COLORS = ["#F0442F", "#F28BC5", "#F5D432", "#C8B8F4", "#2C69C9", "#FFF7E8"];

function spawnPollen(x, y) {
  particles.push({
    type: "pollen",
    x: x + random(-4, 4),
    y: y + random(-4, 4),
    vx: random(-0.5, 0.5),
    vy: random(-0.8, -0.1),
    rot: random(TWO_PI),
    vr: random(-0.05, 0.05),
    size: random(3, 7),
    flowerShape: random() < 0.3,
    col: random(POLLEN_COLORS),
    life: 1,
    decay: random(0.016, 0.03)
  });
}

function resultFlowerLayout() {
  const s = min(width, height) / 610;
  const y = height * 0.8;
  return { x: width * 0.31, y, s, headY: y - 205 * s };
}

function drawStageTitle(layout, title, y) {
  const size = constrain(width * 0.036, 30, 52);
  textAlign(layout.compact ? CENTER : LEFT, TOP);
  textFont("Bricolage Grotesque");
  textStyle(BOLD);
  textSize(size);
  textLeading(size * 1.0);
  fill(COLORS.ink);
  text(title, layout.colX, y, layout.colW, size * 2.2);
  return y + size * (title.includes("\n") ? 2.1 : 1.15);
}

function drawStageHint(layout, hint, y) {
  const size = constrain(width * 0.013, 15, 20);
  textAlign(layout.compact ? CENTER : LEFT, TOP);
  textFont("DM Sans");
  textStyle(NORMAL);
  textSize(size);
  textLeading(size * 1.4);
  fill(COLORS.muted);
  text(hint, layout.colX, y, layout.colW, size * 3);
  return y + size * 1.4 * 2 + 14;
}

// Progress flowers plus a short label underneath that says what to do right now.
function drawProgressWithLabel(layout, y, amount, label, urgent) {
  const x = layout.compact ? width / 2 : layout.colX + 92;
  drawProgress(x, y, amount);
  textFont("DM Sans");
  textStyle(BOLD);
  textSize(15);
  textAlign(layout.compact ? CENTER : LEFT, TOP);
  fill(urgent ? COLORS.pink : COLORS.muted);
  text(label, layout.compact ? width / 2 : layout.colX - 4, y + 18);
  textStyle(NORMAL);
}

function drawChooseScreen() {
  drawStageBackdrop(218);

  textAlign(CENTER, CENTER);
  textFont("Bricolage Grotesque");
  textStyle(BOLD);
  textSize(constrain(width * 0.036, 30, 56));
  fill(COLORS.ink);
  text("Choose a seed", width / 2, height * 0.15);

  textFont("DM Sans");
  textStyle(NORMAL);
  textSize(constrain(width * 0.014, 15, 19));
  fill(COLORS.muted);
  text(
    mouseMode ? "Move across the flowers and click to choose" : "Point both hands at a flower, then keep them still",
    width / 2,
    height * 0.215
  );

  const gap = min(width * 0.17, 220);
  const rowY = height * 0.46;
  const discR = min(gap * 0.42, height * 0.13, 90);
  for (let i = 0; i < FLOWERS.length; i++) {
    const x = width / 2 + (i - 2) * gap;
    const active = i === selectedSpecies && chooseMarkerX !== null;
    push();
    translate(x, rowY);
    scallopedDisc(window, active ? discR : discR * 0.86, 12, active ? COLORS.palePink : "#FFFDF8", 0.18);
    pop();

    // While a flower is pointed at, its preview slowly opens with the hold.
    const holdOpen = active ? map(chooseHold, 0, TIMING.chooseHold, 0.6, 1, true) : 0.55;
    const preview = { species: i, palette: i, open: holdOpen, lean: 0, seed: i };
    const previewScale = (discR / 90) * (active ? 0.44 : 0.34);
    drawFlower(window, x, rowY + discR * 0.62, previewScale, preview, millis() / 1000);

    const shortName = ["Daisy", "Tulip", "Lily\nof the Valley", "Baby's\nBreath", "Peony"][i];
    textAlign(CENTER, TOP);
    textFont("DM Sans");
    textStyle(active ? BOLD : NORMAL);
    textSize(active ? 17 : 14);
    textLeading(18);
    fill(active ? COLORS.ink : COLORS.muted);
    text(shortName, x, rowY + discR + 14);
  }

  // A track under the flowers shows where the hands are pointing.
  const trackY = rowY + discR + 66;
  const trackL = width / 2 - 2 * gap;
  const trackR = width / 2 + 2 * gap;
  stroke("#D7CEC8");
  strokeWeight(3);
  strokeCap(ROUND);
  line(trackL - gap * 0.3, trackY, trackR + gap * 0.3, trackY);
  noStroke();
  if (chooseMarkerX !== null) {
    const mx = map(chooseMarkerX, 0, 1, trackL - gap / 2, trackR + gap / 2);
    drawHandPair(mx, trackY - 2, 0.42, 22, 0, COLORS.pink);
  }

  const name = FLOWERS[selectedSpecies].name;
  const label = mouseMode
    ? "Click to choose " + name
    : chooseMarkerX === null
      ? "Show both hands to point at a flower"
      : "Keep still to choose " + name;
  const layout = { compact: true, colX: 0, colW: width };
  drawProgressWithLabel(layout, trackY + 44, chooseHold / TIMING.chooseHold, label, chooseMarkerX === null && !mouseMode);
  drawCameraPreview();
}

function drawGrowScreen() {
  drawStageBackdrop(212);

  const layout = stageLayout();
  const titleSize = constrain(width * 0.036, 30, 52);
  const hintSize = constrain(width * 0.013, 15, 20);
  drawTextPanel(layout, layout.top, layout.top + titleSize * 2.1 + hintSize * 2.8 + 14 + 150);

  let y = drawStageTitle(layout, "Open your hands.\nLet it bloom.", layout.top);
  y = drawStageHint(
    layout,
    flowerAnchor && mirrorAvailable()
      ? "Your flower grows between your hands. The wider they are, the more it opens."
      : "The wider your hands, the more the petals open.",
    y
  );

  // Distance meter: two hands that follow the real hand distance.
  drawOpenMeter(layout, y + 34, openAmount);

  const control = getHandControl();
  let label;
  let urgent = false;
  if (!growDone()) {
    label = "Your seed is sprouting…";
  } else if (!mouseMode && !control.valid) {
    label = "Show both hands to the camera";
    urgent = true;
  } else if (openAmount > 0.8) {
    label = "Beautiful. Hold your hands wide…";
  } else if (openAmount > 0.45) {
    label = "Wider…";
  } else {
    label = mouseMode ? "Move the mouse up" : "Slowly pull your hands apart";
  }
  drawProgressWithLabel(layout, y + 110, bloomHold / TIMING.bloomHold, label, urgent);

  const fl = stageFlowerLayout();
  drawFlower(window, fl.x, fl.y, fl.s, flower, millis() / 1000);
  drawCameraPreview();
}

function drawOpenMeter(layout, y, amount) {
  const w = min(layout.colW, 340);
  const cx = layout.compact ? width / 2 : layout.colX + w / 2;
  const half = w / 2 - 22;

  // The track, with the "open" zone marked at the outer ends.
  stroke("#D7CEC8");
  strokeWeight(3);
  strokeCap(ROUND);
  line(cx - half, y, cx + half, y);
  stroke(COLORS.pink);
  const zone = 22 + 0.8 * (half - 22);
  line(cx - half, y, cx - zone, y);
  line(cx + zone, y, cx + half, y);
  noStroke();

  const sep = 22 + constrain(amount, 0, 1) * (half - 22);
  const handColor = amount > 0.8 ? COLORS.pink : COLORS.ink;
  drawHandIcon(cx - sep, y - 2, 0.42, 0, handColor, false);
  drawHandIcon(cx + sep, y - 2, 0.42, 0, handColor, true);
  // A small bud between the hands grows with the distance.
  push();
  translate(cx, y - 4);
  scallopedDisc(window, 5 + amount * 9, 6, paletteFor(flower).petal, 0.2);
  pop();

  textFont("DM Sans");
  textStyle(BOLD);
  textSize(11);
  fill(COLORS.muted);
  textAlign(CENTER, TOP);
  text("CLOSED", cx, y + 22);
  fill(COLORS.pink);
  text("OPEN", cx - (zone + half) / 2, y + 22);
  text("OPEN", cx + (zone + half) / 2, y + 22);
  textStyle(NORMAL);
}

function drawShapeScreen() {
  drawStageBackdrop(212);

  const layout = stageLayout();
  const titleSize = constrain(width * 0.036, 30, 52);
  const rowH = constrain(height * 0.055, 30, 44);
  drawTextPanel(layout, layout.top, layout.top + titleSize * 2.1 + 8 + 5 * rowH + 26 + 44);

  let y = drawStageTitle(layout, "Give it a\npersonality.", layout.top);

  // One row per control, highlighted while that control is changing.
  const rows = [
    { name: "Color", how: "left/right · " + COLOR_SWATCHES[flower.colorIndex ?? 0].name, hue: true },
    { name: "Bend", how: mouseMode ? "move up / down" : "tilt your hands", value: map(flower.lean, -0.3, 0.3, 0, 1, true), centered: true },
    { name: "Size", how: mouseMode ? "—" : "hands wider / closer", value: map(flower.size, 0.82, 1.22, 0, 1, true) },
    { name: "Shape", how: mouseMode ? "—" : "curl / open fingers", value: flower.petalShape },
    { name: "Petals", how: "stay calm to gather", value: flower.detail }
  ];
  for (let k = 0; k < rows.length; k++) {
    drawShapeRow(layout, y + 8 + k * rowH, rows[k], shapeActivity[k]);
  }
  y += 8 + rows.length * rowH + 26;

  const control = getHandControl();
  let label;
  let urgent = false;
  if (mouseMode) {
    label = "Move slowly to gather petals. Click when you like it";
  } else if (!control.valid) {
    label = "Show both hands to the camera";
    urgent = true;
  } else if (activeAge() < TIMING.shapeMin) {
    label = "Shape it slowly…";
  } else if (calm < 0.7) {
    label = "Slow down… calm hands draw petals in";
  } else {
    label = "Stay still… the petals are gathering";
    urgent = true;
  }
  drawProgressWithLabel(layout, y, stillHold / TIMING.shapeStill, label, urgent);

  const fl = stageFlowerLayout();
  // A warm glow around the flower grows with calm.
  if (calm > 0.05) {
    fill(255, 228, 160, 120 * calm);
    circle(fl.x, fl.headY, 190 * fl.s * (flower.size || 1) * (0.8 + calm * 0.3));
  }
  drawFloatPetals();
  drawFlower(window, fl.x, fl.y, fl.s, flower, millis() / 1000);
  drawCameraPreview();
}

function drawShapeRow(layout, y, row, activity) {
  const x0 = layout.compact ? width / 2 - min(layout.colW, 360) / 2 : layout.colX;
  const active = activity > 0.15;

  textAlign(LEFT, CENTER);
  textFont("DM Sans");
  textStyle(BOLD);
  textSize(16);
  fill(active ? COLORS.pink : COLORS.ink);
  text(row.name, x0, y);
  textStyle(NORMAL);
  textSize(13);
  fill(COLORS.muted);
  text(row.how, x0 + 78, y);

  // Value indicator on the right.
  const bx = x0 + 210;
  const bw = 130;
  if (row.hue) {
    // A row of color swatches, like the flower row in Select.
    // The chosen one is big with a white ring; a small caret shows where the hands are now.
    const n = COLOR_SWATCHES.length;
    const chosen = flower.colorIndex ?? 0;
    noStroke();
    for (let i = 0; i < n; i++) {
      const sx = bx + ((i + 0.5) / n) * bw;
      if (i === chosen) {
        fill(255);
        circle(sx, y, 22);
        fill(hslHex(COLOR_SWATCHES[i].hue, 80, 60));
        circle(sx, y, 16);
      } else {
        fill(hslHex(COLOR_SWATCHES[i].hue, 80, 60));
        circle(sx, y, 10);
      }
    }
    if (colorPointer !== null) {
      const px = bx + constrain(colorPointer, 0, 1) * bw;
      fill(COLORS.ink);
      triangle(px - 4, y + 18, px + 4, y + 18, px, y + 13);
    }
    return;
  }
  stroke("#E2D9D3");
  strokeWeight(6);
  strokeCap(ROUND);
  line(bx, y, bx + bw, y);
  stroke(active ? COLORS.pink : COLORS.muted);
  if (row.centered) {
    line(bx + bw / 2, y, bx + row.value * bw, y);
  } else {
    line(bx, y, bx + max(0.02, row.value) * bw, y);
  }
  noStroke();
  fill(active ? COLORS.pink : COLORS.muted);
  circle(bx + row.value * bw, y, 13);
}

// ---------- Gesture card ----------

function drawIntroCard() {
  const intro = INTROS[state];
  if (!intro) return;

  // Fade in when the step starts, fade out after "I'm ready".
  const now = millis();
  let fade = min(1, (now - stateStarted) / 250);
  if (introDismissedAt !== null) {
    fade = 1 - (now - introDismissedAt) / 300;
    if (fade <= 0) return;
  }

  const c = introCardRect();
  const { cx, cy, cw, ch, top } = c;

  push();
  drawingContext.globalAlpha = fade;
  fill(248, 241, 231, 215);
  rect(0, 0, width, height);

  drawPaperPanel(cx + 8, cy + 10, cw, ch, "#D8CFF0");
  drawPaperPanel(cx, cy, cw, ch, "#FFFDF8");

  textAlign(CENTER, TOP);
  textFont("DM Sans");
  textStyle(BOLD);
  textSize(13);
  fill(COLORS.pink);
  const kicker = state === "GROW" ? intro.step + "  ·  " + FLOWERS[flower.species].name.toUpperCase() + " CHOSEN" : intro.step;
  text(kicker, cx, top + ch * 0.07);

  textFont("Bricolage Grotesque");
  const titleSize = constrain(width * 0.034, 28, 44);
  textSize(titleSize);
  textLeading(titleSize);
  fill(COLORS.ink);
  text(intro.title, cx, top + ch * 0.13);

  if (!mouseMode) drawGestureAnimation(state, cx, top + ch * 0.41, min(1, ch / 420));

  textFont("DM Sans");
  textStyle(NORMAL);
  const bodySize = constrain(width * 0.014, 15, 19);
  textSize(bodySize);
  textLeading(bodySize * 1.45);
  fill(COLORS.ink);
  text(mouseMode ? intro.mouse : intro.hands, cx - cw * 0.4, top + ch * (mouseMode ? 0.38 : 0.59), cw * 0.8, ch * 0.2);

  // "I'm ready" button: rest a fingertip on it (or click) to start this step.
  const b = readyButtonRect();
  const label = mouseMode ? "Click when ready" : "I'm ready";
  drawPill(b.x, b.y, label);
  textFont("DM Sans");
  textStyle(NORMAL);
  textSize(12);
  fill(COLORS.muted);
  textAlign(CENTER, TOP);
  if (!mouseMode) text("Touch the button with a fingertip and hold", cx, b.y + b.h / 2 + 4);
  pop();
}

// Looping hand animation that demonstrates each step's gesture.
function drawGestureAnimation(stage, cx, cy, s) {
  const t = millis() / 1000;
  const ink = COLORS.ink;
  if (stage === "CHOOSE") {
    const offset = sin(t * 2.2) * 70 * s;
    for (let i = 0; i < 5; i++) {
      push();
      translate(cx + (i - 2) * 56 * s, cy + 36 * s);
      scallopedDisc(window, 9 * s, 6, PALETTES[i].petal, 0.2);
      pop();
    }
    drawHandPair(cx + offset, cy, 0.9 * s, 44 * s, 0, ink);
    drawArrow(cx - 150 * s, cy, cx - 190 * s, cy, COLORS.pink);
    drawArrow(cx + 150 * s, cy, cx + 190 * s, cy, COLORS.pink);
  } else if (stage === "GROW") {
    const open = sin(t * 2) * 0.5 + 0.5;
    const sep = (34 + open * 100) * s;
    push();
    translate(cx, cy);
    scallopedDisc(window, (8 + open * 24) * s, 8, paletteFor(flower).petal, 0.2);
    pop();
    drawHandIcon(cx - sep, cy, 0.9 * s, 0, ink, false);
    drawHandIcon(cx + sep, cy, 0.9 * s, 0, ink, true);
    drawArrow(cx - sep - 34 * s, cy + 40 * s, cx - sep - 70 * s, cy + 40 * s, COLORS.pink);
    drawArrow(cx + sep + 34 * s, cy + 40 * s, cx + sep + 70 * s, cy + 40 * s, COLORS.pink);
  } else if (stage === "SHAPE") {
    const tilt = sin(t * 1.6) * 0.3;
    const lift = sin(t * 1.1) * 16 * s;
    push();
    translate(cx, cy + lift);
    rotate(tilt);
    drawHandPair(0, 0, 0.9 * s, 80 * s, 0, ink);
    pop();
    textFont("DM Sans");
    textStyle(BOLD);
    textSize(12);
    fill(COLORS.pink);
    textAlign(CENTER, TOP);
    text("LEFT/RIGHT · TILT · WIDEN · FINGERS · THEN STAY STILL", cx, cy + 52 * s);
    textStyle(NORMAL);
  }
}

function drawHandPair(x, y, s, gap, rot, col) {
  drawHandIcon(x - gap, y, s, rot, col, false);
  drawHandIcon(x + gap, y, s, rot, col, true);
}

// A simple flat open hand: palm, four fingers and a thumb.
function drawHandIcon(x, y, s, rot, col, mirrored) {
  push();
  translate(x, y);
  rotate(rot);
  scale(mirrored ? -s : s, s);
  noStroke();
  fill(col);
  rectMode(CENTER);
  rect(0, 10, 34, 32, 11);
  const fingerY = [-12, -16, -15, -10];
  for (let i = 0; i < 4; i++) {
    rect(-12 + i * 8, fingerY[i], 7, 26, 4);
  }
  push();
  translate(-18, 12);
  rotate(-0.75);
  rect(0, -8, 8, 20, 4);
  pop();
  rectMode(CORNER);
  pop();
}

function drawArrow(x1, y1, x2, y2, col) {
  const a = atan2(y2 - y1, x2 - x1);
  stroke(col);
  strokeWeight(3);
  strokeCap(ROUND);
  line(x1, y1, x2, y2);
  noStroke();
  fill(col);
  push();
  translate(x2, y2);
  rotate(a);
  triangle(4, 0, -7, -6, -7, 6);
  pop();
}

// ---------- Floating petals ----------

function spawnParticle(x, y, palette, gentle) {
  const colors = [palette.petal, palette.petal2, palette.center];
  particles.push({
    x,
    y,
    vx: gentle ? random(-0.4, 0.4) : random(-3.2, 3.2),
    vy: gentle ? random(-1.4, -0.6) : random(-4.5, -1.2),
    rot: random(TWO_PI),
    vr: random(-0.08, 0.08),
    size: random(0.5, 1.1),
    col: random(colors),
    life: 1,
    decay: random(0.006, 0.012)
  });
}

function burstAtFlower(layout, count) {
  if (reduceMotion) return;
  const palette = paletteFor(flower);
  for (let i = 0; i < count; i++) {
    spawnParticle(layout.x + random(-30, 30) * layout.s, layout.headY + random(-30, 30) * layout.s, palette, false);
  }
}

function updateAndDrawParticles(dt) {
  if (particles.length === 0) return;
  const step = dt / 16.7;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vy += (p.type === "pollen" ? 0.008 : 0.035) * step; // pollen floats, petals fall slowly
    p.vx *= 0.985;
    p.x += (p.vx + sin(p.life * 9 + p.rot) * 0.35) * step;
    p.y += p.vy * step;
    p.rot += p.vr * step;
    p.life -= p.decay * step;
    if (p.life <= 0 || p.y > height + 40) {
      particles.splice(i, 1);
      continue;
    }
    const c = color(p.col);
    c.setAlpha(255 * min(1, p.life * 2));
    if (p.type === "pollen") {
      fill(c);
      if (p.flowerShape) {
        // A tiny four-petal flower.
        push();
        translate(p.x, p.y);
        rotate(p.rot);
        for (let k = 0; k < 4; k++) {
          circle(cos(k * HALF_PI) * p.size * 0.6, sin(k * HALF_PI) * p.size * 0.6, p.size);
        }
        fill(255, 247, 232, 255 * p.life);
        circle(0, 0, p.size * 0.7);
        pop();
      } else {
        circle(p.x, p.y, p.size * p.life + 1);
      }
      continue;
    }
    push();
    translate(p.x, p.y);
    rotate(p.rot);
    scale(p.size);
    softPetal(window, 12, 22, c, 0);
    pop();
  }
}

function drawResultScreen() {
  fill(248, 241, 231, 218);
  rect(0, 0, width, height);

  const age = millis() - stateStarted;
  const t = millis() / 1000;
  const palette = paletteFor(flower);
  const rl = resultFlowerLayout();
  const appear = reduceMotion ? 1 : easeOutBack(constrain(age / 900, 0, 1));

  // ---- Flower stage: a paper sun, a ring of petals, and a hill ----
  const sunR = min(width * 0.16, height * 0.27);
  const sunY = rl.headY + 10 * rl.s;
  noStroke();
  fill(palette.backdrop || POSTCARD_BACKDROPS[flower.palette]);
  circle(rl.x, sunY, sunR * 2 * appear);

  // Cut-paper petals slowly circling the sun.
  const ringColors = [palette.petal, palette.petal2, palette.center];
  const spin = reduceMotion ? 0 : t * 0.12;
  for (let i = 0; i < 14; i++) {
    const a = (TWO_PI / 14) * i + spin;
    push();
    translate(rl.x + cos(a) * sunR * 1.1 * appear, sunY + sin(a) * sunR * 1.1 * appear);
    rotate(a + HALF_PI);
    scale(rl.s * (0.8 + 0.3 * sin(i * 1.7)) * appear);
    softPetal(window, 16, 30, ringColors[i % 3], 0);
    pop();
  }

  // Back hill, the flower, then a front hill that hides the stem's base.
  fill("#7FBF8E");
  beginShape();
  vertex(rl.x - sunR * 1.25, rl.y + 60 * rl.s);
  vertex(rl.x - sunR * 0.75, rl.y - 22 * rl.s);
  vertex(rl.x - sunR * 0.2, rl.y - 38 * rl.s);
  vertex(rl.x + sunR * 0.4, rl.y - 16 * rl.s);
  vertex(rl.x + sunR * 0.95, rl.y - 30 * rl.s);
  vertex(rl.x + sunR * 1.15, rl.y + 60 * rl.s);
  endShape(CLOSE);

  drawFlower(window, rl.x, rl.y, rl.s, flower, t);

  fill("#238B57");
  beginShape();
  vertex(rl.x - sunR * 1.35, rl.y + 70 * rl.s);
  vertex(rl.x - sunR * 0.9, rl.y + 4 * rl.s);
  vertex(rl.x - sunR * 0.3, rl.y - 6 * rl.s);
  vertex(rl.x + sunR * 0.25, rl.y + 8 * rl.s);
  vertex(rl.x + sunR * 0.85, rl.y - 4 * rl.s);
  vertex(rl.x + sunR * 1.2, rl.y + 70 * rl.s);
  endShape(CLOSE);

  // ---- Oracle card: slides up into place ----
  const slide = reduceMotion ? 0 : (1 - easeOutCubic(constrain(age / 700, 0, 1))) * 40;
  const cardW = min(width * 0.4, 580);
  const cardH = constrain(height * 0.6, 390, 480);
  const cx = width * 0.7;
  const cy = height * 0.53 + slide;
  drawPaperPanel(cx + 12, cy + 14, cardW, cardH, color("#D8CFF0"));
  drawPaperPanel(cx, cy, cardW, cardH, color(255, 253, 248));

  const pad = cardW * 0.1;
  const left = cx - cardW / 2 + pad;
  const innerW = cardW - pad * 2;
  let y = cy - cardH / 2 + pad * 0.9;
  const info = FLOWERS[flower.species];

  textAlign(LEFT, TOP);
  textFont("DM Sans");
  textStyle(BOLD);
  textSize(constrain(width * 0.011, 12, 16));
  fill(COLORS.pink);
  text("YOUR ORACLE" + (flower.number ? "  ·  NO. " + nf(flower.number, 3) : ""), left, y);
  y += constrain(width * 0.022, 24, 34);

  // Flower name, shrunk to fit on one line.
  textFont("Bricolage Grotesque");
  let nameSize = constrain(width * 0.045, 38, 66);
  textSize(nameSize);
  while (textWidth(info.name) > innerW && nameSize > 26) {
    nameSize -= 2;
    textSize(nameSize);
  }
  fill(COLORS.ink);
  text(info.name, left, y);
  y += nameSize * 1.12;

  // Meaning on a soft colored label.
  textFont("DM Sans");
  textStyle(BOLD);
  const meaningSize = constrain(width * 0.014, 14, 20);
  textSize(meaningSize);
  const labelColor = color(palette.petal2);
  labelColor.setAlpha(130);
  fill(labelColor);
  rect(left - 4, y - 6, textWidth(info.meaning) + 28, meaningSize + 16, 20);
  fill(palette.deep || palette.stem);
  text(info.meaning, left + 10, y + 2);
  y += meaningSize + 36;

  // A thin line with a tiny flower in the middle.
  stroke("#E2D9D3");
  strokeWeight(2);
  line(left, y, left + innerW * 0.42, y);
  line(left + innerW * 0.58, y, left + innerW, y);
  noStroke();
  smallFlower(window, left + innerW / 2, y, 9, palette);
  y += 30;

  // The message appears one word at a time, like it is being spoken.
  const words = ("“" + flower.message + "”").split(" ");
  const shown = reduceMotion ? words.length : floor(constrain((age - 700) / 200, 0, words.length));
  textStyle(NORMAL);
  const messageSize = constrain(width * 0.02, 19, 30);
  textSize(messageSize);
  textLeading(messageSize * 1.4);
  fill(COLORS.ink);
  text(words.slice(0, shown).join(" "), left, y, innerW, messageSize * 1.4 * 3 + 4);

  // Footer: what happens next.
  const footY = cy + cardH / 2 - pad * 1.25;
  textSize(15);
  textStyle(NORMAL);
  fill(COLORS.muted);
  if (mouseMode) {
    drawPill(left + 145, footY + 4, "Create your postcard");
  } else {
    text("Your postcard is on its way…", left, footY - 22);
    drawProgress(left + 92, footY + 16, age / TIMING.result);
  }
}

// ---------- Postcard QR code and phone page ----------

// Where the QR code sends phones when the piece runs locally (online, it uses the same site).
// While running on localhost, phones can't open "localhost", so set this to the
// address phones can reach, e.g. "http://192.168.4.25:8000/postcard.html" on the same
// Wi-Fi, or the GitHub Pages address once the project is online.
const POSTCARD_BASE_URL = "http://192.168.4.25:8000/postcard.html";

function postcardBaseUrl() {
  const sameSite = new URL("postcard.html", location.href).href;
  // Online (https), phones can open this same site, so POSTCARD_BASE_URL is only for local runs.
  if (location.protocol === "https:" || !POSTCARD_BASE_URL) return sameSite;
  return POSTCARD_BASE_URL;
}

// Everything needed to redraw this postcard goes into the link itself,
// so no server has to store anything.
function postcardLink(data) {
  const params = new URLSearchParams();
  params.set("s", data.species);
  params.set("c", data.palette);
  if (typeof data.hue === "number") params.set("h", data.hue.toFixed(1));
  params.set("f", (data.petalShape ?? 0.55).toFixed(2));
  params.set("o", data.open.toFixed(2));
  params.set("l", data.lean.toFixed(3));
  params.set("z", (data.size || 1).toFixed(2));
  params.set("d", (data.detail ?? 0.5).toFixed(2));
  params.set("r", data.seed.toFixed(2));
  if (data.number) params.set("n", data.number);
  params.set("m", max(0, FLOWERS[data.species].messages.indexOf(data.message)));
  if (data.date) params.set("t", data.date);
  return postcardBaseUrl() + "?" + params.toString();
}

// The reverse of postcardLink: read a postcard back from the page address.
function postcardFromLink(search) {
  const q = new URLSearchParams(search);
  const num = (key, fallback) => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : fallback);
  const species = num("s", -1);
  if (!FLOWERS[species]) return null;
  const data = {
    species,
    palette: constrain(floor(num("c", 0)), 0, PALETTES.length - 1),
    petalShape: constrain(num("f", 0.55), 0, 1),
    open: constrain(num("o", 0.9), 0.05, 1),
    lean: constrain(num("l", 0), -0.3, 0.3),
    size: constrain(num("z", 1), 0.7, 1.3),
    detail: constrain(num("d", 0.5), 0, 1),
    seed: num("r", 1),
    number: q.has("n") ? floor(num("n", 0)) : null,
    message: FLOWERS[species].messages[floor(num("m", 0))] || FLOWERS[species].messages[0],
    date: /^\d{4}-\d{2}-\d{2}$/.test(q.get("t") || "") ? q.get("t") : null,
    grow: 1
  };
  if (q.has("h")) data.hue = ((num("h", 0) % 360) + 360) % 360;
  return data;
}

// Phones can't open a localhost address, so warn the host when that's what the QR holds.
function postcardLinkIsLocal() {
  const host = new URL(postcardBaseUrl()).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

// Build the QR code once per link (qrcode-generator library, loaded in index.html).
let qrCache = { link: null, qr: null };
function postcardQr(link) {
  if (qrCache.link !== link) {
    if (typeof qrcode !== "function") return null;
    const qr = qrcode(0, "M");
    qr.addData(link);
    qr.make();
    qrCache = { link, qr };
  }
  return qrCache.qr;
}

// A QR code on a white paper square; size = the full width of the square.
function drawQrCode(link, x, y, size) {
  noStroke();
  fill(255);
  rect(x, y, size, size, 14);
  const qr = postcardQr(link);
  if (!qr) {
    fill(COLORS.muted);
    textAlign(CENTER, CENTER);
    textSize(13);
    text("QR code unavailable\n(check the internet connection)", x + size / 2, y + size / 2);
    textAlign(LEFT, TOP);
    return;
  }
  const count = qr.getModuleCount();
  const margin = size * 0.08;
  const cell = (size - margin * 2) / count;
  fill(COLORS.ink);
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) rect(x + margin + c * cell, y + margin + r * cell, cell + 0.5, cell + 0.5);
    }
  }
}

// postcard.html: draw one postcard from the link and show it as an image
// the visitor can press and hold to save on a phone.
function setupPostcardView() {
  noCanvas();
  const data = postcardFromLink(location.search);
  const page = document.getElementById("postcard-page");
  if (!data) {
    page.querySelector(".note").textContent = "This postcard link is incomplete. Try scanning the QR code again.";
    return;
  }
  // Wait for the postcard fonts, or the text would be drawn in a fallback font.
  Promise.all([
    document.fonts.load('700 40px "Bricolage Grotesque"'),
    document.fonts.load('400 20px "DM Sans"'),
    document.fonts.load('700 20px "DM Sans"')
  ]).finally(() => {
    const card = createGraphics(800, 1120);
    card.pixelDensity(2);
    card.background("#F8F1E7");
    drawPostcardArtwork(card, 400, 560, 740, 1040, data);
    const url = card.elt.toDataURL("image/png");
    const name = "blooming-oracle-postcard" + (data.number ? "-" + nf(data.number, 3) : "") + ".png";

    const img = page.querySelector("img");
    img.src = url;
    img.alt = "Your Blooming Oracle postcard: " + FLOWERS[data.species].name;
    const save = page.querySelector("a.save");
    save.href = url;
    save.download = name;
    page.classList.add("ready");
  });
}

function drawPostcardScreen() {
  fill(248, 241, 231, 215);
  rect(0, 0, width, height);

  // As large as the screen allows, keeping the 800 x 1120 postcard ratio.
  const cardW = min(width * 0.38, (height * 0.84) / 1.4);
  const cardH = cardW * 1.4;
  const cardX = width * 0.33;
  const cardY = height * 0.53;

  push();
  translate(cardX, cardY);
  rotate(-0.035);
  drawPostcardArtwork(window, 0, 0, cardW, cardH, flower);
  pop();

  const textX = width * 0.59;
  textAlign(LEFT, TOP);
  textFont("Bricolage Grotesque");
  textStyle(BOLD);
  const postcardTitleSize = constrain(width * 0.036, 34, 56);
  textSize(postcardTitleSize);
  // p5 keeps textLeading between frames, so always set it before multi-line text.
  textLeading(postcardTitleSize * 0.98);
  fill(COLORS.ink);
  const titleY = height * 0.16;
  text("Your postcard\nis ready", textX, titleY);

  // QR code: scan to open this postcard on a phone and save it.
  const qrSize = constrain(min(height * 0.26, width * 0.15), 130, 230);
  const qrY = titleY + postcardTitleSize * 2.3;
  drawQrCode(postcardLink(flower), textX, qrY, qrSize);

  const noteX = textX + qrSize + 24;
  const noteW = max(140, width - noteX - width * 0.04);
  textFont("Bricolage Grotesque");
  textStyle(BOLD);
  textSize(constrain(width * 0.017, 19, 26));
  textLeading(constrain(width * 0.021, 24, 32));
  fill(COLORS.ink);
  text("Scan to keep\nyour postcard", noteX, qrY + 6, noteW);
  textFont("DM Sans");
  textStyle(NORMAL);
  textSize(15);
  textLeading(21);
  fill(COLORS.muted);
  text("Open it on your phone, then press and hold the picture to save it.", noteX, qrY + 76, noteW);
  if (postcardLinkIsLocal()) {
    textSize(12);
    textLeading(16);
    fill(COLORS.pink);
    text("Host: phones can't open localhost. Set POSTCARD_BASE_URL in sketch.js (see README).", textX, qrY + qrSize + 10, width - textX - width * 0.04);
  }

  const nextY = qrY + qrSize + 58;
  textSize(16);
  textLeading(22);
  fill(COLORS.muted);
  if (mouseMode) {
    text("Press S to save a copy on this computer.", textX, nextY);
    drawPill(textX + 145, nextY + 64, "Add flower to the garden");
  } else {
    text("Your flower will join the garden next.", textX, nextY);
    drawProgress(textX + 92, nextY + 52, (millis() - stateStarted) / TIMING.postcard);
  }
}

// Art-window background per palette: a bright color that contrasts with the petals.
const POSTCARD_BACKDROPS = ["#BFE3CF", "#FFD9A8", "#FFEFA0", "#C8B8F4", "#FFD3E2"];

// Small repeatable random generator, so each postcard's confetti stays the same
// between the preview and the saved PNG without disturbing p5's random().
function seededRandom(seed) {
  let s = (floor(abs(seed) * 1000) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// The day the flower was made; today for older flowers without a date.
function postcardDate(data) {
  const day = data && data.date ? new Date(data.date + "T12:00:00") : new Date();
  return day
    .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    .toUpperCase();
}

// The postcard is designed on an 800-unit-wide grid; u converts units to pixels.
function drawPostcardArtwork(g, cx, cy, cardW, cardH, data) {
  const u = cardW / 800;
  const info = FLOWERS[data.species];
  const palette = paletteFor(data);
  const rng = seededRandom(data.seed);
  const flowerNumber = data.number ? nf(data.number, 3) : "---";

  g.push();
  g.translate(cx, cy);
  g.noStroke();
  g.rectMode(CORNER);
  const L = -cardW / 2;
  const T = -cardH / 2;

  // Card with an offset paper shadow.
  g.fill("#D8CFF0");
  g.rect(L + 14 * u, T + 16 * u, cardW, cardH, 18 * u);
  g.fill("#FFFDF8");
  g.rect(L, T, cardW, cardH, 18 * u);

  // ---- Art window ----
  const m = 40 * u;
  const ax = L + m;
  const ay = T + m;
  const aw = cardW - 2 * m;
  const ah = cardH * 0.58;
  const groundY = ay + ah + 10 * u;
  const fs = (ah * 0.9) / 290; // the main flower is about 290 units tall

  const ctx = g.drawingContext;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ax, ay, aw, ah, 12 * u);
  ctx.clip();

  g.fill((palette.backdrop || POSTCARD_BACKDROPS[data.palette]));
  g.rect(ax, ay, aw, ah);

  // A big paper sun behind the flower head.
  g.fill(255, 247, 232, 235);
  g.circle(0, groundY - 225 * fs, aw * 0.6);

  // Cut-paper confetti petals.
  const confettiColors = [palette.petal, palette.petal2, palette.center, "#FFFDF8"];
  for (let i = 0; i < 16; i++) {
    const px = ax + rng() * aw;
    const py = ay + rng() * ah * 0.72;
    g.push();
    g.translate(px, py);
    g.rotate(rng() * TWO_PI);
    g.scale((0.7 + rng() * 0.8) * u);
    softPetal(g, 16, 30, confettiColors[floor(rng() * confettiColors.length)], 0);
    g.pop();
  }

  // Two torn-paper hills.
  g.fill("#7FBF8E");
  g.beginShape();
  g.vertex(ax - 10 * u, ay + ah * 0.78);
  g.vertex(ax + aw * 0.22, ay + ah * 0.7);
  g.vertex(ax + aw * 0.45, ay + ah * 0.8);
  g.vertex(ax + aw * 0.72, ay + ah * 0.68);
  g.vertex(ax + aw + 10 * u, ay + ah * 0.76);
  g.vertex(ax + aw + 10 * u, ay + ah + 10 * u);
  g.vertex(ax - 10 * u, ay + ah + 10 * u);
  g.endShape(CLOSE);

  const companionA = {
    species: (data.species + 1) % FLOWERS.length,
    palette: (data.palette + 2) % PALETTES.length,
    open: 0.9,
    lean: -0.16,
    seed: data.seed + 2.4
  };
  const companionB = {
    species: (data.species + 3) % FLOWERS.length,
    palette: (data.palette + 4) % PALETTES.length,
    open: 0.85,
    lean: 0.18,
    seed: data.seed + 5.1
  };
  drawFlower(g, ax + aw * 0.16, groundY, fs * 0.5, companionA, 0.8);
  drawFlower(g, ax + aw * 0.84, groundY, fs * 0.56, companionB, 0.8);

  g.fill("#238B57");
  g.beginShape();
  g.vertex(ax - 10 * u, ay + ah * 0.9);
  g.vertex(ax + aw * 0.3, ay + ah * 0.84);
  g.vertex(ax + aw * 0.58, ay + ah * 0.92);
  g.vertex(ax + aw * 0.85, ay + ah * 0.86);
  g.vertex(ax + aw + 10 * u, ay + ah * 0.9);
  g.vertex(ax + aw + 10 * u, ay + ah + 10 * u);
  g.vertex(ax - 10 * u, ay + ah + 10 * u);
  g.endShape(CLOSE);

  // The visitor's flower, large and centered.
  drawFlower(g, 0, groundY, fs, { ...data, grow: 1 }, 0.8);

  // Postage stamp in the top-right corner.
  const sw = 96 * u;
  const sh = 116 * u;
  const sx = ax + aw - sw - 22 * u;
  const sy = ay + 22 * u;
  g.push();
  g.translate(sx + sw / 2, sy + sh / 2);
  g.rotate(0.06);
  g.fill("#FFFDF8");
  g.rect(-sw / 2, -sh / 2, sw, sh);
  // Perforated edge: small bites in the backdrop color.
  g.fill((palette.backdrop || POSTCARD_BACKDROPS[data.palette]));
  for (let x = -sw / 2; x <= sw / 2; x += 14 * u) {
    g.circle(x, -sh / 2, 9 * u);
    g.circle(x, sh / 2, 9 * u);
  }
  for (let y = -sh / 2; y <= sh / 2; y += 14 * u) {
    g.circle(-sw / 2, y, 9 * u);
    g.circle(sw / 2, y, 9 * u);
  }
  g.fill(palette.petal);
  g.rect(-sw / 2 + 11 * u, -sh / 2 + 11 * u, sw - 22 * u, sh - 22 * u);
  g.fill("#FFFDF8");
  g.textAlign(CENTER, CENTER);
  g.textFont("DM Sans");
  g.textStyle(BOLD);
  g.textSize(13 * u);
  g.text("NO.", 0, -24 * u);
  g.textFont("Bricolage Grotesque");
  g.textSize(34 * u);
  g.text(flowerNumber, 0, 10 * u);
  g.pop();

  ctx.restore();

  // ---- Text ----
  const tx = ax;
  const fy = T + cardH - m - 14 * u; // footer line

  // Flower name, shrunk to fit on one line.
  g.textFont("Bricolage Grotesque");
  g.textStyle(BOLD);
  let nameSize = 78 * u;
  g.textSize(nameSize);
  while (g.textWidth(info.name) > aw && nameSize > 30 * u) {
    nameSize -= 2 * u;
    g.textSize(nameSize);
  }

  // Center the text block between the art window and the footer.
  g.textFont("DM Sans");
  g.textStyle(NORMAL);
  g.textSize(32 * u);
  const quote = "“" + data.message + "”";
  const msgLines = ceil(g.textWidth(quote) / (aw * 0.94));
  const blockH = 34 * u + nameSize * 1.06 + 46 * u + msgLines * 43 * u;
  const areaTop = ay + ah + 30 * u;
  const areaH = fy - 30 * u - areaTop;
  let ty = areaTop + max(0, (areaH - blockH) / 2);

  g.textAlign(LEFT, TOP);
  g.textStyle(BOLD);
  g.textSize(18 * u);
  g.fill(COLORS.pink);
  g.text("BLOOMING ORACLE", tx, ty);
  ty += 34 * u;

  g.textFont("Bricolage Grotesque");
  g.textSize(nameSize);
  g.fill(COLORS.ink);
  g.text(info.name, tx, ty);
  ty += nameSize * 1.06;

  g.textFont("DM Sans");
  g.textStyle(BOLD);
  g.textSize(22 * u);
  g.fill(palette.deep || (palette.stem === "#F0442F" ? "#C8362A" : palette.stem));
  g.text(info.meaning.toUpperCase(), tx, ty);
  ty += 46 * u;

  g.textStyle(NORMAL);
  g.textSize(32 * u);
  g.textLeading(43 * u);
  g.fill(COLORS.ink);
  g.text(quote, tx, ty, aw, 100 * u);

  // Footer.
  g.stroke("#E2D9D3");
  g.strokeWeight(2 * u);
  g.line(tx, fy - 16 * u, tx + aw, fy - 16 * u);
  g.noStroke();
  g.textStyle(BOLD);
  g.textSize(15 * u);
  g.fill(COLORS.muted);
  g.textAlign(LEFT, TOP);
  g.text("GROWN BY HAND  ·  KEPT AS A SMALL MOMENT", tx, fy);
  g.textAlign(RIGHT, TOP);
  g.text(postcardDate(data), tx + aw, fy);

  g.pop();
}

function drawCollectiveGarden() {
  fill(248, 241, 231, 205);
  rect(0, 0, width, height);
  drawGardenGrid(garden, 1);
  drawGardenVisitors();

  fill(255, 246);
  rectMode(CENTER);
  rect(width / 2, height * 0.16, min(700, width * 0.72), 120, 28);
  rectMode(CORNER);

  textAlign(CENTER, CENTER);
  textFont("Bricolage Grotesque");
  textStyle(BOLD);
  textSize(constrain(width * 0.035, 32, 54));
  fill(COLORS.ink);
  text("Your flower joined the garden", width / 2, height * 0.135);

  textFont("DM Sans");
  textStyle(NORMAL);
  textSize(16);
  fill(COLORS.muted);
  text(
    mouseMode ? "Click anywhere to grow another one" : "Stay a moment. A new seed will be ready soon.",
    width / 2,
    height * 0.195
  );
}

function drawHeader() {
  if (state === "WELCOME") return;

  textAlign(LEFT, TOP);
  textFont("Bricolage Grotesque");
  textStyle(BOLD);
  textSize(24);
  fill(COLORS.ink);
  text("Blooming Oracle", 32, 25);

  textFont("DM Sans");
  textStyle(NORMAL);
  drawStageNavigation();
}

function drawStageNavigation() {
  const stages = [
    { key: "CHOOSE", label: "SELECT" },
    { key: "GROW", label: "BLOOM" },
    { key: "SHAPE", label: "SHAPE" },
    { key: "RESULT", label: "ORACLE" },
    { key: "POSTCARD", label: "KEEP" },
    { key: "GARDEN", label: "GARDEN" }
  ];

  const activeIndex = stages.findIndex((item) => item.key === state);
  textAlign(CENTER, TOP);
  textFont("DM Sans");
  textSize(11);

  if (width < 900) {
    textAlign(RIGHT, TOP);
    textStyle(BOLD);
    fill(COLORS.pink);
    text(stages[max(0, activeIndex)].label, width - 26, 32);
    textStyle(NORMAL);
    return;
  }

  const startX = width - 486;

  for (let i = 0; i < stages.length; i++) {
    const x = startX + i * 80;
    fill(i === activeIndex ? COLORS.pink : i < activeIndex ? COLORS.muted : "#BEB4AF");
    textStyle(i === activeIndex ? BOLD : NORMAL);
    text(stages[i].label, x, 31);
    if (i === activeIndex) {
      fill(COLORS.pink);
      rectMode(CENTER);
      rect(x, 51, 34, 3, 3);
      rectMode(CORNER);
    }
  }

  textStyle(NORMAL);
}

// Little visitors stroll along a strip of grass in front of the garden.
const GARDEN_WALKERS = [
  { start: 0.1, speed: 34, s: 0.62, shirt: "#F28BC5", pants: "#2C69C9", carry: "#F5D432" },
  { start: 0.55, speed: -26, s: 0.56, shirt: "#2C69C9", pants: "#FFF7E8", carry: null },
  { start: 0.8, speed: 42, s: 0.68, shirt: "#F0442F", pants: "#C8B8F4", carry: "#C8B8F4" }
];

function drawGardenVisitors() {
  if (garden.length === 0) return;

  const t = millis() / 1000;
  const ground = height - 18;
  const k = constrain(height / 700, 0.9, 1.5); // bigger visitors on bigger screens

  // Torn grass strip the visitors walk on.
  noStroke();
  fill("#7FBF8E");
  beginShape();
  vertex(0, height);
  for (let i = 0; i <= 12; i++) {
    vertex((width / 12) * i, ground - 26 + sin(i * 2.3) * 6);
  }
  vertex(width, height);
  endShape(CLOSE);

  const loop = width + 160;
  for (const walker of GARDEN_WALKERS) {
    // Walk across, then come back in from the other side.
    const travel = reduceMotion ? 0 : walker.speed * t;
    const x = (((walker.start * loop + travel) % loop) + loop) % loop - 80;
    const step = reduceMotion ? 0 : t * abs(walker.speed) * 0.16;
    drawTinyPerson(x, ground, walker.s * 1.35 * k, walker.shirt, walker.pants, 0, {
      step,
      facing: walker.speed < 0 ? -1 : 1,
      carry: walker.carry
    });
  }
}

// pose.step animates walking, pose.wave raises one arm to wave,
// pose.facing flips the person, pose.carry holds a small flower of that color.
function drawTinyPerson(x, y, s, shirt, pants, lean, pose = {}) {
  const step = pose.step ?? 0;
  const swing = sin(step) * 0.5;
  const bob = pose.step ? abs(sin(step)) * 3 * s : 0;

  push();
  translate(x, y - bob);
  scale(pose.facing ?? 1, 1);
  rotate(lean);
  noStroke();

  fill(COLORS.ink);
  circle(0, -76 * s, 18 * s);

  strokeCap(ROUND);
  // Legs swing from the hip.
  stroke(pants);
  strokeWeight(11 * s);
  const hipY = -26 * s;
  const legL = 30 * s;
  line(0, hipY, sin(-0.35 + swing) * legL, hipY + cos(-0.35 + swing) * legL);
  line(0, hipY, sin(0.4 - swing) * legL, hipY + cos(0.4 - swing) * legL);

  stroke(shirt);
  strokeWeight(13 * s);
  line(0, -62 * s, 0, -25 * s);

  // Arms swing opposite the legs, or one arm waves.
  const shoulderY = -54 * s;
  const armL = 26 * s;
  const backArm = -0.9 - swing;
  line(0, shoulderY, sin(backArm) * armL, shoulderY + cos(backArm) * armL);
  let frontArm = 0.9 + swing;
  if (pose.wave !== undefined) frontArm = 2.5 + sin(pose.wave * 6) * 0.35;
  const handX = sin(frontArm) * armL;
  const handY = shoulderY + cos(frontArm) * armL;
  line(0, shoulderY, handX, handY);
  noStroke();

  if (pose.carry) {
    // A little flower on a stick, held up in front.
    stroke("#238B57");
    strokeWeight(3 * s);
    line(handX, handY, handX + 4 * s, handY - 28 * s);
    noStroke();
    fill(pose.carry);
    for (let i = 0; i < 5; i++) {
      const a = (TWO_PI / 5) * i + step * 0.2;
      circle(handX + 4 * s + cos(a) * 6 * s, handY - 28 * s + sin(a) * 6 * s, 8 * s);
    }
    fill(COLORS.ink);
    circle(handX + 4 * s, handY - 28 * s, 5 * s);
  }
  pop();
}

function drawGardenBackground() {
  if (state === "WELCOME" || state === "GARDEN") return;
  drawGardenGrid(garden, 0.25);
}

function drawGardenGrid(items, alphaAmount) {
  if (items.length === 0) {
    decorativeFlowers(alphaAmount);
    return;
  }

  const gardenView = state === "GARDEN";
  const columns = max(4, floor(width / (gardenView ? 205 : 180)));
  const cellW = width / columns;
  const cellH = min(gardenView ? 215 : 190, height * (gardenView ? 0.28 : 0.24));
  const maxRows = height < 700 ? 2 : 3; // fewer rows on short screens
  const rows = ceil(min(items.length, columns * maxRows) / columns);
  const startY = height * 0.98 - cellH * max(0, rows - 1);
  const recent = items.slice(-columns * maxRows);

  push();
  drawingContext.globalAlpha = alphaAmount;
  for (let i = 0; i < recent.length; i++) {
    const col = i % columns;
    const row = floor(i / columns);
    const x = col * cellW + cellW / 2 + (row % 2 ? cellW * 0.08 : 0);
    // In the garden view, shrink flowers on short screens so rows don't overlap.
    const scale = gardenView ? (0.66 + (i % 3) * 0.05) * min(1, height / 760) : 0.38;
    let item = recent[i];
    // The newest flower grows into the garden.
    if (gardenView && i === recent.length - 1 && !reduceMotion) {
      item = { ...item, grow: constrain((millis() - stateStarted - 300) / 1800, 0, 1) };
    }
    drawFlower(window, x, startY + row * cellH, scale, item, millis() / 1000);
  }
  pop();
}

function decorativeFlowers(alphaAmount) {
  push();
  drawingContext.globalAlpha = alphaAmount;
  for (let i = 0; i < 9; i++) {
    const demo = {
      species: i % FLOWERS.length,
      palette: i % PALETTES.length,
      open: 0.65 + (i % 3) * 0.14,
      lean: map(i, 0, 8, -0.15, 0.15),
      seed: i * 1.7
    };
    drawFlower(window, width * (0.07 + i * 0.11), height * (0.93 - (i % 2) * 0.05), 0.34, demo, millis() / 1000);
  }
  pop();
}

function drawFlower(g, x, groundY, s, data, t) {
  const palette = paletteFor(data);
  const bloom = constrain(data.open, 0.05, 1);
  const sway = sin(t * 1.4 + data.seed) * 0.035 * bloom;

  // Growth: the seed sprouts a stem, then leaves unfurl, then the bud pops up.
  const grow = constrain(data.grow ?? 1, 0, 1);
  const stemK = easeOutCubic(constrain(grow / 0.55, 0, 1));
  const leafK = easeOutBack(constrain((grow - 0.3) / 0.4, 0, 1));
  const headK = easeOutBack(constrain((grow - 0.55) / 0.45, 0, 1));
  // Each flower gets its own stem curve and leaves from its seed,
  // so two people with the same gestures still grow different flowers.
  const rng = seededRandom(data.seed + 0.37);
  const c1x = -8 + (rng() - 0.5) * 30;
  const c2x = 12 + (rng() - 0.5) * 30;
  const leafCount = 1 + floor(rng() * 3);
  const leaves = [];
  let side = rng() < 0.5 ? -1 : 1;
  for (let i = 0; i < leafCount; i++) {
    leaves.push({ t: 0.28 + (i + rng()) * (0.38 / leafCount), side, scale: 0.75 + rng() * 0.4 });
    side = -side;
  }
  const stemH = (195 + rng() * 20) * stemK;

  g.push();
  g.translate(x, groundY);
  g.scale(s);
  g.rotate((data.lean || 0) + sway * stemK);

  // The seed shrinks away as the sprout comes up.
  const seedK = 1 - constrain(grow / 0.35, 0, 1);
  if (seedK > 0) {
    g.noStroke();
    g.fill("#8A5A44");
    g.ellipse(0, -5, 22 * seedK, 15 * seedK);
  }

  if (stemK > 0.01) {
    g.stroke(palette.stem);
    g.strokeWeight(lerp(5, 12, stemK));
    g.strokeCap(ROUND);
    g.noFill();
    g.bezier(0, 0, c1x, -70 * stemK, c2x, -135 * stemK, 0, -stemH);
    g.noStroke();
  }
  if (leafK > 0.01) {
    for (const leaf of leaves) {
      const lx = bezierPoint(0, c1x, c2x, 0, leaf.t);
      const ly = bezierPoint(0, -70 * stemK, -135 * stemK, -stemH, leaf.t);
      drawLeaf(g, lx, ly, leaf.side, palette.stem, bloom, leafK * leaf.scale);
    }
  }
  if (headK <= 0.01) {
    g.pop();
    return;
  }

  // Older saved flowers have no size or detail, so fall back to the defaults.
  const detail = constrain(data.detail ?? 0.5, 0, 1);
  g.push();
  g.translate(0, -stemH);
  g.scale((data.size || 1) * headK);
  petalShapeNow = data.petalShape ?? 0.55;
  if (data.species === 0) drawDaisy(g, bloom, palette, detail);
  if (data.species === 1) drawTulip(g, bloom, palette, detail);
  if (data.species === 2) drawLily(g, bloom, palette, detail);
  if (data.species === 3) drawBabyBreath(g, bloom, palette, detail);
  if (data.species === 4) drawPeony(g, bloom, palette, t, detail);
  petalShapeNow = 0.55;
  g.pop();
  g.pop();
}

function easeOutCubic(t) {
  return 1 - pow(1 - t, 3);
}

// Overshoots a little before settling, for a springy "pop".
function easeOutBack(t) {
  const c = 1.70158;
  return 1 + (c + 1) * pow(t - 1, 3) + c * pow(t - 1, 2);
}

// Petals unfold one after another: early petals open first, later ones follow.
function petalUnfold(bloom, i, count) {
  return constrain(bloom * 1.35 - (i / count) * 0.35, 0.12, 1);
}

function drawLeaf(g, x, y, direction, colorValue, bloom, leafScale = 1) {
  g.push();
  g.translate(x, y);
  g.scale(leafScale);
  g.rotate(direction * (0.7 - bloom * 0.18));
  g.fill(colorValue);
  g.beginShape();
  g.vertex(0, 0);
  g.bezierVertex(direction * 15, -20, direction * 52 * bloom, -19, direction * 65 * bloom, 2);
  g.bezierVertex(direction * 44 * bloom, 22, direction * 15, 16, 0, 0);
  g.endShape(CLOSE);
  g.pop();
}

// Petal shape for the flower being drawn: 0 = thin and pointed, 1 = wide and round.
// drawFlower sets it while it draws a head, then puts it back.
let petalShapeNow = 0.55;

function softPetal(g, w, h, colorValue, skew = 0) {
  const ww = w * lerp(0.62, 1.38, petalShapeNow);
  const tip = lerp(0.12, 0.75, petalShapeNow);
  g.fill(colorValue);
  g.beginShape();
  g.vertex(0, 0);
  g.bezierVertex(-ww * 0.62, -h * 0.28, -ww * tip + skew, -h * 0.93, 0, -h);
  g.bezierVertex(ww * tip + skew, -h * 0.93, ww * 0.64, -h * 0.25, 0, 0);
  g.endShape(CLOSE);
}

function scallopedDisc(g, radius, lobes, colorValue, wobble = 0.1) {
  const lobeDepth = lerp(0.24, 0.06, petalShapeNow); // pointier flowers have deeper lobes
  g.fill(colorValue);
  g.beginShape();
  const points = lobes * 8;
  for (let i = 0; i < points; i++) {
    const a = (TWO_PI / points) * i;
    const scallop = 1 - lobeDepth + lobeDepth * cos(a * lobes);
    const uneven = 1 + wobble * 0.18 * sin(a * 3 + lobes);
    const r = radius * scallop * uneven;
    g.curveVertex(cos(a) * r, sin(a) * r);
  }
  for (let i = 0; i < 3; i++) {
    const a = (TWO_PI / points) * i;
    const scallop = 1 - lobeDepth + lobeDepth * cos(a * lobes);
    const r = radius * scallop;
    g.curveVertex(cos(a) * r, sin(a) * r);
  }
  g.endShape(CLOSE);
}

function drawDaisy(g, bloom, palette, detail) {
  const petals = round(lerp(8, 16, detail));
  const radius = 28 + bloom * 36;
  for (let i = 0; i < petals; i++) {
    g.push();
    g.rotate((TWO_PI / petals) * i);
    softPetal(g, 20 + bloom * 8, radius * 0.9 * petalUnfold(bloom, i, petals), i % 3 === 0 ? palette.petal2 : palette.petal, sin(i) * 3);
    g.pop();
  }
  g.fill(palette.center);
  g.circle(0, 0, 31 + bloom * 13);
  g.fill(255, 115);
  for (let i = 0; i < 9; i++) {
    const a = (TWO_PI / 9) * i;
    g.circle(cos(a) * 12, sin(a) * 12, 5);
  }
}

function drawTulip(g, bloom, palette, detail) {
  const spread = 7 + bloom * 22;
  g.fill(palette.petal2);
  g.beginShape();
  g.vertex(-42 - bloom * 5, -22);
  g.bezierVertex(-39, 28, -25, 54, 0, 57);
  g.bezierVertex(27, 51, 42, 26, 45 + bloom * 5, -22);
  g.bezierVertex(22, -8, -20, -8, -42 - bloom * 5, -22);
  g.endShape(CLOSE);
  g.fill(palette.petal);
  g.push();
  g.rotate(-bloom * 0.22);
  g.translate(-spread, 23);
  softPetal(g, 36, 76, palette.petal, -3);
  g.pop();
  g.push();
  g.rotate(bloom * 0.22);
  g.translate(spread, 23);
  softPetal(g, 36, 76, palette.petal, 3);
  g.pop();
  g.push();
  g.translate(0, 21);
  softPetal(g, 40, 78, palette.petal2, 0);
  // Dotted pattern down the front petal: more dots when the hands spread wider.
  const dots = round(detail * 5);
  g.fill(palette.center);
  for (let i = 0; i < dots; i++) {
    g.circle(0, -18 - i * 11, 7 - i * 0.6);
  }
  g.pop();
}

function drawLily(g, bloom, palette, detail) {
  const petals = round(lerp(5, 8, detail));
  g.rotate(-0.16);
  g.stroke(palette.stem);
  g.strokeWeight(8);
  g.line(-12, 0, 38, -22);
  g.noStroke();
  g.translate(42, -15);
  for (let i = 0; i < petals; i++) {
    g.push();
    g.rotate((TWO_PI / petals) * i);
    softPetal(g, 19, (53 + bloom * 18) * petalUnfold(bloom, i, petals), i % 2 ? palette.petal : palette.petal2, i % 2 ? 3 : -2);
    g.pop();
  }
  g.fill(palette.center);
  g.circle(0, 0, 14);
  g.stroke(palette.center);
  g.strokeWeight(3);
  for (let i = 0; i < 5; i++) {
    const a = (TWO_PI / 5) * i;
    g.line(0, 0, cos(a) * 24, sin(a) * 24);
  }
  g.noStroke();
}

function drawBabyBreath(g, bloom, palette, detail) {
  // 5 to 9 florets across the same overall width.
  const n = round(lerp(2, 4, detail));
  const stepX = 57 / n;
  const stepY = 27 / n;
  g.stroke(palette.stem);
  g.strokeWeight(5);
  for (let i = -n; i <= n; i++) {
    g.line(0, 12, i * stepX * bloom, -27 - abs(i) * stepY);
  }
  g.noStroke();
  for (let i = -n; i <= n; i++) {
    const px = i * stepX * bloom;
    const py = -27 - abs(i) * stepY;
    smallFlower(g, px, py, 8 + bloom * 5, palette);
  }
}

function smallFlower(g, x, y, r, palette) {
  g.push();
  g.translate(x, y);
  scallopedDisc(g, r, 5, palette.petal2, 0.15);
  g.fill(palette.center);
  g.circle(0, 0, r * 0.65);
  g.pop();
}

function drawPeony(g, bloom, palette, t, detail) {
  // 2 to 4 alternating petal layers.
  const outer = 34 + bloom * 34;
  const layers = 2 + round(detail * 2);
  const lobes = [9, 7, 6, 5];
  for (let k = 0; k < layers; k++) {
    g.push();
    g.rotate((k % 2 ? -1 : 1) * t * (0.035 + k * 0.01) + k * 0.12);
    scallopedDisc(g, outer * pow(0.72, k), lobes[k], k % 2 ? palette.petal2 : palette.petal, 0.18 + k * 0.02);
    g.pop();
  }
  g.fill(palette.center);
  g.circle(0, 0, 18);
}

function drawPill(x, y, label) {
  textFont("DM Sans");
  textStyle(BOLD);
  textSize(constrain(width * 0.014, 15, 21));
  const pillW = textWidth(label) + 54;
  push();
  translate(x, y);
  fill(COLORS.pink);
  beginShape();
  vertex(-pillW * 0.48, -24);
  vertex(-pillW * 0.12, -27);
  vertex(pillW * 0.47, -23);
  vertex(pillW * 0.5, 4);
  vertex(pillW * 0.43, 25);
  vertex(-pillW * 0.18, 27);
  vertex(-pillW * 0.5, 21);
  vertex(-pillW * 0.47, -5);
  endShape(CLOSE);
  pop();
  fill(COLORS.ink);
  textAlign(CENTER, CENTER);
  text(label, x, y - 1);
}

function drawProgress(x, y, amount) {
  const count = 9;
  const completed = floor(constrain(amount, 0, 1) * count);
  for (let i = 0; i < count; i++) {
    push();
    translate(x + (i - (count - 1) / 2) * 23, y);
    scallopedDisc(window, i < completed ? 8 : 5.5, 6, i < completed ? COLORS.pink : "#D7CEC8", 0.18);
    pop();
  }
}

function drawCameraPreview(px, py, pw) {
  if (mouseMode || !video) return;

  const previewW = pw || min(210, width * 0.18, height * 0.22);
  const previewH = previewW * 0.75;
  let x = px === undefined ? width - previewW - 24 : px;
  let y = py === undefined ? height - previewH - 24 : py;
  if (y + previewH > height - 16) {
    x = width - previewW - 24;
    y = height - previewH - 24;
  }

  // Tell the visitor whether the camera can see both hands.
  const handLabel = hands.length >= 2
    ? "Both hands found"
    : hands.length === 1
      ? "Show your other hand"
      : "Show both hands to the camera";
  textFont("DM Sans");
  textStyle(BOLD);
  textSize(13);
  // Align the label to the side of the preview that faces into the screen.
  const alignLeft = x < width / 2;
  textAlign(alignLeft ? LEFT : RIGHT, BOTTOM);
  fill(hands.length >= 2 ? COLORS.muted : COLORS.pink);
  text(handLabel, alignLeft ? x + 4 : x + previewW - 4, y - 8);
  textStyle(NORMAL);

  // With the camera filling the background, the small preview is not needed.
  if (mirrorAvailable() && INTROS[state]) return;

  push();
  drawingContext.save();
  drawingContext.beginPath();
  drawingContext.roundRect(x, y, previewW, previewH, 16);
  drawingContext.clip();
  tint(255, 165);
  image(video, x, y, previewW, previewH);
  noTint();
  drawingContext.restore();

  for (let h = 0; h < hands.length; h++) {
    fill(h === 0 ? COLORS.pink : "#2563C4");
    for (const point of hands[h].keypoints) {
      const px = x + (point.x / 640) * previewW;
      const py = y + (point.y / 480) * previewH;
      circle(px, py, 5);
    }
  }
  pop();
}

function addFlowerToGarden() {
  garden.push({
    species: flower.species,
    palette: flower.palette,
    open: flower.open,
    lean: flower.lean,
    size: flower.size,
    detail: flower.detail,
    seed: flower.seed,
    hue: flower.hue,
    petalShape: flower.petalShape,
    number: flower.number,
    date: flower.date,
    message: flower.message
  });

  if (garden.length > 36) garden.shift();
  saveGarden();
}

function saveGarden() {
  try {
    localStorage.setItem("bloomingOracleGarden", JSON.stringify(garden));
  } catch (error) {
    console.log("The garden could not be saved.", error);
  }
}

function loadFlowerCount() {
  const saved = Number(localStorage.getItem("bloomingOracleCount"));
  // Older gardens have no counter yet, so continue from the number of flowers in them.
  flowerCount = Number.isFinite(saved) && saved > 0 ? saved : garden.length;
}

function saveFlowerCount() {
  try {
    localStorage.setItem("bloomingOracleCount", String(flowerCount));
  } catch (error) {
    console.log("The flower count could not be saved.", error);
  }
}

function loadGarden() {
  try {
    const saved = localStorage.getItem("bloomingOracleGarden");
    if (saved) garden = JSON.parse(saved);
  } catch (error) {
    garden = [];
  }
}

function savePostcard() {
  if (state !== "RESULT" && state !== "POSTCARD") return;

  const card = createGraphics(800, 1120);
  card.pixelDensity(1);
  card.background("#FFFDF8");
  drawPostcardArtwork(card, 400, 560, 740, 1040, flower);

  save(card, "blooming-oracle-postcard.png");
}

function mousePressed() {
  if (window.POSTCARD_VIEW) return;
  initAudio();

  // A click dismisses the gesture card.
  if (introActive()) {
    dismissIntro();
    return;
  }

  if (state === "WELCOME") {
    changeState("CHOOSE");
  } else if (state === "CHOOSE" && mouseMode) {
    flower.species = selectedSpecies;
    changeState("GROW");
  } else if (state === "SHAPE" && mouseMode) {
    changeState("RESULT");
  } else if (state === "RESULT") {
    changeState("POSTCARD");
  } else if (state === "POSTCARD") {
    addFlowerToGarden();
    changeState("GARDEN");
  } else if (state === "GARDEN") {
    startNewFlower();
    changeState("CHOOSE");
  }
}

function keyPressed() {
  if (window.POSTCARD_VIEW) return;
  if (key === "n" || key === "N") {
    // First press turns sound on (browsers need a key or click first); later presses toggle it.
    if (!audioCtx || audioCtx.state !== "running") {
      soundOn = true;
      initAudio();
    } else {
      soundOn = !soundOn;
    }
  } else {
    initAudio();
  }

  if (key === "m" || key === "M") {
    mouseMode = !mouseMode;
  }

  if (key === "s" || key === "S") {
    savePostcard();
  }

  if (key === "r" || key === "R") {
    // Without a camera, R reloads the page to ask for it again.
    if (!cameraReady && !mouseMode) {
      location.reload();
      return;
    }
    startNewFlower();
    changeState("WELCOME");
  }

  if (key === "c" || key === "C") {
    garden = [];
    saveGarden();
    flowerCount = 0;
    saveFlowerCount();
  }

  if (key === " ") {
    if (introActive()) {
      dismissIntro();
      return;
    }
    if (state === "WELCOME") changeState("CHOOSE");
    else if (state === "CHOOSE") changeState("GROW");
    else if (state === "GROW") changeState("SHAPE");
    else if (state === "SHAPE") changeState("RESULT");
    else if (state === "RESULT") changeState("POSTCARD");
    else if (state === "POSTCARD") {
      addFlowerToGarden();
      changeState("GARDEN");
    } else {
      startNewFlower();
      changeState("CHOOSE");
    }
  }
}

function windowResized() {
  if (window.POSTCARD_VIEW) return;
  resizeCanvas(windowWidth, windowHeight);
}

// ---------- Sound ----------
// Soft bell tones built with the Web Audio API: no extra library needed.
// Browsers only allow sound after a click or key press, so the host presses N once.

const PENTATONIC = [0, 2, 4, 7, 9];

// Notes on a C major pentatonic scale, so any combination sounds gentle.
function scaleNote(step) {
  const octave = floor(step / PENTATONIC.length);
  return 60 + 12 * octave + PENTATONIC[((step % PENTATONIC.length) + PENTATONIC.length) % PENTATONIC.length];
}

function initAudio() {
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.55;
      // A soft echo makes single notes feel like a garden chime.
      const delay = audioCtx.createDelay();
      delay.delayTime.value = 0.32;
      const feedback = audioCtx.createGain();
      feedback.gain.value = 0.28;
      const wet = audioCtx.createGain();
      wet.gain.value = 0.3;
      masterGain.connect(audioCtx.destination);
      masterGain.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(wet);
      wet.connect(audioCtx.destination);
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
  } catch (error) {
    audioCtx = null;
  }
}

function soundReady() {
  return soundOn && audioCtx && audioCtx.state === "running";
}

// One bell-like note: a triangle wave with a quiet sine an octave up, fading out.
function playNote(midi, duration = 0.7, volume = 0.1, type = "triangle", delaySeconds = 0) {
  if (!soundReady()) return;
  const t0 = audioCtx.currentTime + delaySeconds;
  const freq = 440 * pow(2, (midi - 69) / 12);
  const voices = [
    { f: freq, v: volume, type },
    { f: freq * 2, v: volume * 0.25, type: "sine" }
  ];
  for (const voice of voices) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = voice.type;
    osc.frequency.value = voice.f;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(voice.v, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }
}

// A rising arpeggio of scale steps.
function playChord(steps, gap = 0.1, duration = 1, volume = 0.09) {
  steps.forEach((step, i) => playNote(scaleNote(step), duration, volume, "triangle", i * gap));
}
