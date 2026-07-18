import * as THREE from "three";
import groundTextureUrl from "../assets/textures/terrain/default_ground_albedo_v3.png?url";
import subsoilTextureUrl from "../assets/textures/terrain/subsoil_albedo_v1.png?url";
import stoneTextureUrl from "../assets/textures/terrain/stone_albedo_v1.png?url";
import stoneHeightTextureUrl from "../assets/textures/terrain/stone_height_v1.png?url";
import coalTextureUrl from "../assets/textures/terrain/coal_ore_albedo_v2.png?url";
import coalHeightTextureUrl from "../assets/textures/terrain/coal_height_v1.png?url";
import mobileGroundTextureUrl from "../assets/textures/mobile/ground_albedo_1k.png?url";
import mobileSubsoilTextureUrl from "../assets/textures/mobile/subsoil_albedo_1k.png?url";
import mobileStoneTextureUrl from "../assets/textures/mobile/stone_albedo_1k.png?url";
import mobileStoneHeightTextureUrl from "../assets/textures/mobile/stone_height_512.png?url";
import mobileCoalTextureUrl from "../assets/textures/mobile/coal_ore_albedo_1k.png?url";
import mobileCoalHeightTextureUrl from "../assets/textures/mobile/coal_height_512.png?url";
import {
  createCoalMaterialMaps,
  createStoneMaterialMaps,
} from "./coalMaterialMap.js";
import { createFpsMeter } from "./fpsMeter.js";
import { createFrameLimiter } from "./frameLimiter.js";
import { createGraphicsSettings } from "./graphicsSettings.js";
import { createInventory } from "./inventory.js";
import { createItemDropSystem } from "./itemDrops.js";
import { createMiningSystem } from "./mining.js";
import { createPlacementSystem } from "./placement.js";
import { createScreenshotCapture } from "./screenshot.js";
import { createProceduralSky } from "./sky.js";
import { createRuntimeProfile } from "./runtimeProfile.js";
import { BLOCK_TYPES, createTerrain } from "./terrain.js";
import "./style.css";

const runtimeProfile = createRuntimeProfile();
const TERRAIN_SIZE = runtimeProfile.terrainSize;
const CHUNK_SIZE = 24;
const TERRAIN_SEED = 1742;
const PLAYER_HEIGHT = 2;
const PLAYER_EYE_HEIGHT = PLAYER_HEIGHT - 0.35;
const PLAYER_RADIUS = 0.35;
const MAX_STEP_HEIGHT = 0.55;
const WALK_SPEED = 4.8;
const RUN_SPEED = 8;
const GRAVITY = 24;
const JUMP_SPEED = 8.4;

const app = document.querySelector("#app");
const loading = document.querySelector("[data-loading]");
const startPanel = document.querySelector("[data-start-panel]");
const pausePanel = document.querySelector("[data-pause-panel]");
const settingsPanel = document.querySelector("[data-settings-panel]");
const startButton = document.querySelector("[data-start]");
const resumeButton = document.querySelector("[data-resume]");
const openSettingsButtons = document.querySelectorAll(
  "[data-open-settings]",
);
const settingsBackButton = document.querySelector("[data-settings-back]");
const hotbar = document.querySelector("[data-hotbar]");
const screenshotToast = document.querySelector("[data-screenshot-toast]");
const fpsMeterRoot = document.querySelector("[data-fps-meter]");
const controlsDescription = document.querySelector("[data-controls]");
const runtimeProfileLabel = document.querySelector("[data-runtime-profile]");
const startDescription = document.querySelector("[data-start-description]");
const terrainTextureUrls = runtimeProfile.mobile
  ? {
      ground: mobileGroundTextureUrl,
      subsoil: mobileSubsoilTextureUrl,
      stone: mobileStoneTextureUrl,
      stoneHeight: mobileStoneHeightTextureUrl,
      coal: mobileCoalTextureUrl,
      coalHeight: mobileCoalHeightTextureUrl,
    }
  : {
      ground: groundTextureUrl,
      subsoil: subsoilTextureUrl,
      stone: stoneTextureUrl,
      stoneHeight: stoneHeightTextureUrl,
      coal: coalTextureUrl,
      coalHeight: coalHeightTextureUrl,
    };

document.documentElement.classList.toggle(
  "runtime-mobile",
  runtimeProfile.mobile,
);
runtimeProfileLabel.textContent = runtimeProfile.mobile
  ? `MOBILE PREVIEW / SEED ${TERRAIN_SEED}`
  : `PC FULL / SEED ${TERRAIN_SEED}`;
if (runtimeProfile.mobile) {
  startDescription.textContent =
    "スマホ軽量モード。左パッドで移動し、画面ドラッグで視点を変えられる。";
  controlsDescription.textContent =
    "左パッド：移動　画面ドラッグ：視点　JUMP：ジャンプ";
  settingsPanel.querySelectorAll("[data-relief-setting]").forEach((row) => {
    row.hidden = true;
  });
  loading.textContent = "スマホ用の赤い荒野を生成中...";
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x765143);
scene.fog = new THREE.Fog(0x765143, 24, 64);

const camera = new THREE.PerspectiveCamera(
  72,
  window.innerWidth / window.innerHeight,
  0.05,
  120,
);
camera.position.set(0, 12, 5);

const renderer = new THREE.WebGLRenderer({
  antialias: !runtimeProfile.mobile,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(
  Math.min(window.devicePixelRatio, runtimeProfile.maxPixelRatio),
);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
app.prepend(renderer.domElement);
const screenshots = createScreenshotCapture({
  renderer,
  toast: screenshotToast,
});
const fpsMeter = createFpsMeter({ root: fpsMeterRoot });
const frameLimiter = createFrameLimiter();

if (document.pointerLockElement && document.exitPointerLock) {
  document.exitPointerLock();
}

camera.rotation.order = "YXZ";

let isPlaying = false;
let isLooking = false;
let previousPointerX = 0;
let previousPointerY = 0;
let yaw = 0;
let pitch = -0.12;
let terrain = null;
let itemDrops = null;
let verticalVelocity = 0;
let isGrounded = false;
let jumpRequested = false;
let rightPointerDown = false;
let rightPointerTravel = 0;
let touchLookPointerId = null;
let hasStarted = false;
let settingsReturnPanel = startPanel;
const menuPanels = [startPanel, pausePanel, settingsPanel];

function applyGraphicsSettings(settings) {
  const effectiveSettings = runtimeProfile.mobile
    ? { ...settings, reliefEnabled: false }
    : settings;
  fpsMeter.setVisible(effectiveSettings.showFps);
  fpsMeter.setFrameLimit(effectiveSettings.frameLimit);
  frameLimiter.setLimit(effectiveSettings.frameLimit);
  terrain?.setReliefSettings({
    enabled: effectiveSettings.reliefEnabled,
    distance: effectiveSettings.reliefDistance,
  });
}

const graphicsSettings = createGraphicsSettings({
  root: settingsPanel,
  onChange: applyGraphicsSettings,
  defaults: runtimeProfile.graphicsDefaults,
  storageKey: runtimeProfile.graphicsStorageKey,
});
applyGraphicsSettings(graphicsSettings.getValues());

const inventory = createInventory({
  root: hotbar,
  definitions: [
    {
      type: BLOCK_TYPES.SURFACE,
      label: "ギアサンド",
      textureUrl: terrainTextureUrls.ground,
    },
    {
      type: BLOCK_TYPES.SUBSOIL,
      label: "土",
      textureUrl: terrainTextureUrls.subsoil,
    },
    {
      type: BLOCK_TYPES.STONE,
      label: "石",
      textureUrl: terrainTextureUrls.stone,
    },
    {
      type: BLOCK_TYPES.COAL,
      label: "石炭",
      textureUrl: terrainTextureUrls.coal,
    },
  ],
});
const mining = createMiningSystem({
  scene,
  camera,
  getTerrain: () => terrain,
  onBlockMined: (drop) => itemDrops?.spawn(drop),
});
const placement = createPlacementSystem({
  scene,
  camera,
  getTerrain: () => terrain,
  getSelectedBlockType: () => inventory.getSelectedType(),
  getBlockCount: (type) => inventory.count(type),
  consumeBlock: (type) => inventory.consume(type),
  getPlayerBounds,
});

function applyLook() {
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
}

function showMenu(panel) {
  menuPanels.forEach((menuPanel) => {
    menuPanel.hidden = menuPanel !== panel;
  });
}

function setPlaying(active) {
  isPlaying = active;
  isLooking = false;
  touchLookPointerId = null;
  rightPointerDown = false;
  rightPointerTravel = 0;
  resetMovement();
  if (!active) mining.stop();
  if (active) {
    hasStarted = true;
    showMenu(null);
  } else {
    showMenu(hasStarted ? pausePanel : startPanel);
  }
  app.classList.toggle("is-playing", active);

  if (active) renderer.domElement.focus();
}

function requestMouseCapture() {
  if (document.pointerLockElement === renderer.domElement) return;

  const request = renderer.domElement.requestPointerLock?.();
  request?.catch?.(() => {
    // Pointer Lockが使えない環境では、右ドラッグ視点を予備として残す。
  });
}

applyLook();

const sky = createProceduralSky();
scene.add(sky.mesh);

const movement = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  running: false,
};

const movementKeys = {
  KeyW: "forward",
  ArrowUp: "forward",
  KeyS: "backward",
  ArrowDown: "backward",
  KeyA: "left",
  ArrowLeft: "left",
  KeyD: "right",
  ArrowRight: "right",
  ShiftLeft: "running",
  ShiftRight: "running",
};

function setMovement(event, active) {
  if (event.code === "Escape" && active) {
    if (isPlaying) {
      setPlaying(false);
    } else if (!settingsPanel.hidden) {
      showMenu(settingsReturnPanel);
    }
    event.preventDefault();
    return;
  }

  if (event.code === "Space") {
    if (active && !event.repeat) jumpRequested = true;
    event.preventDefault();
    return;
  }

  if (event.code === "F2") {
    if (active && !event.repeat && isPlaying) screenshots.request();
    event.preventDefault();
    return;
  }

  if (event.code === "F3") {
    if (active && !event.repeat) graphicsSettings.toggleFps();
    event.preventDefault();
    return;
  }

  const hotbarIndex = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(
    event.code,
  );
  if (hotbarIndex >= 0) {
    if (active && !event.repeat) inventory.selectIndex(hotbarIndex);
    event.preventDefault();
    return;
  }

  const action = movementKeys[event.code];
  if (!action) return;

  movement[action] = active;
  event.preventDefault();
}

function resetMovement() {
  Object.keys(movement).forEach((action) => {
    movement[action] = false;
  });
  jumpRequested = false;
}

window.addEventListener("keydown", (event) => setMovement(event, true));
window.addEventListener("keyup", (event) => setMovement(event, false));
window.addEventListener("blur", () => {
  resetMovement();
  mining.stop();
  touchLookPointerId = null;
  rightPointerDown = false;
  rightPointerTravel = 0;
  isLooking = false;
});

startButton.addEventListener("click", () => {
  setPlaying(true);
  if (!runtimeProfile.mobile) requestMouseCapture();
});

resumeButton.addEventListener("click", () => {
  setPlaying(true);
  if (!runtimeProfile.mobile) requestMouseCapture();
});

document.querySelectorAll("[data-touch-move]").forEach((button) => {
  const action = button.dataset.touchMove;
  const stopMoving = () => {
    movement[action] = false;
  };
  button.addEventListener("pointerdown", (event) => {
    if (!isPlaying || event.pointerType !== "touch") return;
    movement[action] = true;
    button.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  });
  button.addEventListener("pointerup", stopMoving);
  button.addEventListener("pointercancel", stopMoving);
  button.addEventListener("lostpointercapture", stopMoving);
});

document.querySelector("[data-touch-jump]").addEventListener(
  "pointerdown",
  (event) => {
    if (!isPlaying || event.pointerType !== "touch") return;
    jumpRequested = true;
    event.preventDefault();
  },
);

document.querySelector("[data-touch-menu]").addEventListener("click", () => {
  if (isPlaying) setPlaying(false);
});

openSettingsButtons.forEach((button) => {
  button.addEventListener("click", () => {
    settingsReturnPanel = hasStarted ? pausePanel : startPanel;
    showMenu(settingsPanel);
  });
});

settingsBackButton.addEventListener("click", () => {
  showMenu(settingsReturnPanel);
});

renderer.domElement.addEventListener("pointerdown", (event) => {
  if (!isPlaying) return;

  if (runtimeProfile.mobile && event.pointerType === "touch") {
    touchLookPointerId = event.pointerId;
    isLooking = true;
    previousPointerX = event.clientX;
    previousPointerY = event.clientY;
    renderer.domElement.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    return;
  }

  if (event.button === 0) {
    mining.start();
    event.preventDefault();
  } else if (event.button === 2) {
    rightPointerDown = true;
    rightPointerTravel = 0;

    if (document.pointerLockElement !== renderer.domElement) {
      isLooking = true;
      previousPointerX = event.clientX;
      previousPointerY = event.clientY;
    }
    event.preventDefault();
  }
});

renderer.domElement.addEventListener("contextmenu", (event) => {
  if (isPlaying) event.preventDefault();
});

renderer.domElement.addEventListener("click", () => {
  if (isPlaying && !runtimeProfile.mobile) requestMouseCapture();
});

window.addEventListener("pointermove", (event) => {
  if (!isPlaying) return;

  if (
    runtimeProfile.mobile &&
    event.pointerType === "touch" &&
    event.pointerId !== touchLookPointerId
  ) {
    return;
  }

  const hasMouseCapture =
    document.pointerLockElement === renderer.domElement;
  if (!hasMouseCapture && !isLooking) return;

  const deltaX = hasMouseCapture
    ? event.movementX
    : event.clientX - previousPointerX;
  const deltaY = hasMouseCapture
    ? event.movementY
    : event.clientY - previousPointerY;

  if (rightPointerDown) {
    rightPointerTravel += Math.hypot(deltaX, deltaY);
  }

  if (!hasMouseCapture) {
    previousPointerX = event.clientX;
    previousPointerY = event.clientY;
  }

  yaw -= deltaX * 0.003;
  pitch -= deltaY * 0.003;
  pitch = THREE.MathUtils.clamp(
    pitch,
    -Math.PI * 0.48,
    Math.PI * 0.48,
  );
  applyLook();
});

window.addEventListener("pointerup", (event) => {
  if (
    runtimeProfile.mobile &&
    event.pointerType === "touch" &&
    event.pointerId === touchLookPointerId
  ) {
    touchLookPointerId = null;
    isLooking = false;
    return;
  }
  if (event.button === 0) mining.stop();
  if (event.button === 2) {
    const shouldPlace = rightPointerDown && rightPointerTravel < 6;
    rightPointerDown = false;
    rightPointerTravel = 0;
    isLooking = false;
    if (shouldPlace && isPlaying) placement.place();
  }
});

window.addEventListener("pointercancel", (event) => {
  if (event.pointerId !== touchLookPointerId) return;
  touchLookPointerId = null;
  isLooking = false;
});

renderer.domElement.addEventListener(
  "wheel",
  (event) => {
    if (!isPlaying) return;
    inventory.selectRelative(event.deltaY);
    event.preventDefault();
  },
  { passive: false },
);

document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement !== renderer.domElement && isPlaying) {
    setPlaying(false);
  }
});

const skyLight = new THREE.HemisphereLight(0xc3a995, 0x3a2117, 1.3);
scene.add(skyLight);

const sun = new THREE.DirectionalLight(0xffc49a, 2.25);
sun.position.copy(sky.sunDirection).multiplyScalar(30);
scene.add(sun);

const textureLoader = new THREE.TextureLoader();

function configureTerrainTexture(texture) {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

Promise.all([
  textureLoader.loadAsync(terrainTextureUrls.ground),
  textureLoader.loadAsync(terrainTextureUrls.subsoil),
  textureLoader.loadAsync(terrainTextureUrls.stone),
  textureLoader.loadAsync(terrainTextureUrls.stoneHeight),
  textureLoader.loadAsync(terrainTextureUrls.coal),
  textureLoader.loadAsync(terrainTextureUrls.coalHeight),
])
  .then(async ([
    groundTexture,
    subsoilTexture,
    stoneTexture,
    stoneHeightTexture,
    coalTexture,
    coalHeightTexture,
  ]) => {
    const graphics = graphicsSettings.getValues();
    const { materialMap: stoneMaterialMap, normalMap: stoneNormalMap } =
      createStoneMaterialMaps(stoneHeightTexture.image, {
        size: runtimeProfile.materialMapSize,
      });
    const { materialMap: coalMaterialMap, normalMap: coalNormalMap } =
      createCoalMaterialMaps(coalHeightTexture.image, {
        size: runtimeProfile.materialMapSize,
      });
    [
      stoneMaterialMap,
      stoneNormalMap,
      coalMaterialMap,
      coalNormalMap,
    ].forEach((texture) => {
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    });
    terrain = createTerrain({
      surfaceTexture: configureTerrainTexture(groundTexture),
      subsoilTexture: configureTerrainTexture(subsoilTexture),
      stoneTexture: configureTerrainTexture(stoneTexture),
      coalTexture: configureTerrainTexture(coalTexture),
      stoneMaterialMap,
      stoneNormalMap,
      coalMaterialMap,
      coalNormalMap,
      size: TERRAIN_SIZE,
      chunkSize: CHUNK_SIZE,
      seed: TERRAIN_SEED,
      reliefEnabled: runtimeProfile.mobile ? false : graphics.reliefEnabled,
      reliefDistance: graphics.reliefDistance,
    });
    scene.add(terrain.group);
    itemDrops = createItemDropSystem({
      scene,
      textures: [
        groundTexture,
        subsoilTexture,
        stoneTexture,
        coalTexture,
      ],
      getTerrain: () => terrain,
      getPickupPosition,
      onCollect: (type) => inventory.add(type),
    });

    const spawn = terrain.getSuggestedSpawn();
    const spawnHeight = terrain.getMaxHeightWithinRadius(
      spawn.x,
      spawn.z,
      PLAYER_RADIUS,
    );
    camera.position.set(
      spawn.x,
      spawnHeight + PLAYER_EYE_HEIGHT,
      spawn.z,
    );
    yaw = Math.atan2(
      -(spawn.lookAtX - spawn.x),
      -(spawn.lookAtZ - spawn.z),
    );
    pitch = -0.2;
    applyLook();
    verticalVelocity = 0;
    isGrounded = true;

    if (graphics.reliefEnabled && runtimeProfile.preloadRelief) {
      loading.textContent = "立体地形を準備中... 0%";
      await terrain.preloadRelief({
        keepResident: true,
        onProgress: ({ ratio }) => {
          loading.textContent =
            `立体地形を準備中... ${Math.round(ratio * 100)}%`;
        },
      });

      loading.textContent = "立体地形をGPUへ転送中... 0%";
      await terrain.warmReliefGpu({
        renderBatch: () => {
          renderer.render(scene, camera);
          renderer.getContext().finish();
        },
        onProgress: ({ ratio }) => {
          loading.textContent =
            `立体地形をGPUへ転送中... ${Math.round(ratio * 100)}%`;
        },
      });
    }

    fpsMeter.reset();
    loading.classList.add("is-hidden");
    showMenu(startPanel);
    startButton.disabled = false;
  })
  .catch((error) => {
    console.error("Terrain textures could not be loaded.", error);
    loading.textContent = "テクスチャを読み込めなかった";
  });

const timer = new THREE.Timer();
timer.connect(document);
const forwardVector = new THREE.Vector3();
const rightVector = new THREE.Vector3();
const moveVector = new THREE.Vector3();

function getPlayerBounds() {
  const feetY = camera.position.y - PLAYER_EYE_HEIGHT;
  return {
    minX: camera.position.x - PLAYER_RADIUS,
    maxX: camera.position.x + PLAYER_RADIUS,
    minY: feetY,
    maxY: feetY + PLAYER_HEIGHT,
    minZ: camera.position.z - PLAYER_RADIUS,
    maxZ: camera.position.z + PLAYER_RADIUS,
  };
}

function getPickupPosition() {
  return {
    x: camera.position.x,
    y:
      camera.position.y -
      PLAYER_EYE_HEIGHT +
      PLAYER_HEIGHT * 0.55,
    z: camera.position.z,
  };
}

function updatePlayer(delta) {
  if (!isPlaying || !terrain) return;

  const forward = Number(movement.forward) - Number(movement.backward);
  const sideways = Number(movement.right) - Number(movement.left);
  const playerFeet = camera.position.y - PLAYER_EYE_HEIGHT;

  if (forward !== 0 || sideways !== 0) {
    const diagonalScale = forward !== 0 && sideways !== 0 ? Math.SQRT1_2 : 1;
    const speed = movement.running ? RUN_SPEED : WALK_SPEED;
    camera.getWorldDirection(forwardVector);
    forwardVector.y = 0;
    forwardVector.normalize();
    rightVector.crossVectors(forwardVector, camera.up).normalize();

    moveVector
      .copy(forwardVector)
      .multiplyScalar(forward)
      .addScaledVector(rightVector, sideways)
      .multiplyScalar(speed * delta * diagonalScale);

    const proposedX = camera.position.x + moveVector.x;
    const xGround = terrain.getMaxHeightWithinRadius(
      proposedX,
      camera.position.z,
      PLAYER_RADIUS,
    );
    if (xGround !== null && xGround <= playerFeet + MAX_STEP_HEIGHT) {
      camera.position.x = proposedX;
    }

    const proposedZ = camera.position.z + moveVector.z;
    const zGround = terrain.getMaxHeightWithinRadius(
      camera.position.x,
      proposedZ,
      PLAYER_RADIUS,
    );
    if (zGround !== null && zGround <= playerFeet + MAX_STEP_HEIGHT) {
      camera.position.z = proposedZ;
    }
  }

  const groundHeight = terrain.getMaxHeightWithinRadius(
    camera.position.x,
    camera.position.z,
    PLAYER_RADIUS,
  );

  if (jumpRequested && isGrounded) {
    verticalVelocity = JUMP_SPEED;
    isGrounded = false;
  }
  jumpRequested = false;

  verticalVelocity -= GRAVITY * delta;
  camera.position.y += verticalVelocity * delta;

  if (camera.position.y - PLAYER_EYE_HEIGHT <= groundHeight) {
    camera.position.y = groundHeight + PLAYER_EYE_HEIGHT;
    verticalVelocity = 0;
    isGrounded = true;
  } else {
    isGrounded = false;
  }
}

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, runtimeProfile.maxPixelRatio),
  );
  renderer.setSize(window.innerWidth, window.innerHeight);
}

window.addEventListener("resize", resize);

renderer.setAnimationLoop((timestamp) => {
  if (!frameLimiter.shouldRender(timestamp)) return;

  timer.update();
  const delta = Math.min(timer.getDelta(), 0.05);
  sky.update(delta, camera);
  updatePlayer(delta);
  mining.update(delta, isPlaying);
  placement.update?.(isPlaying);
  itemDrops?.update(delta, isPlaying);
  terrain?.updateReliefVisibility(camera.position);
  renderer.render(scene, camera);
  fpsMeter.update(performance.now());
  screenshots.captureIfRequested();
});
