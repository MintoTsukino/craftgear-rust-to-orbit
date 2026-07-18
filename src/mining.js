import * as THREE from "three";
import crackMaskUrl from "../assets/textures/effects/mining_crack_mask_v1.png?url";

const MINING_DURATION = 1.05;
const MINING_REACH = 5;

function createMiningSystem({ scene, camera, getTerrain, onBlockMined }) {
  const crackMask = new THREE.TextureLoader().load(crackMaskUrl);
  crackMask.colorSpace = THREE.NoColorSpace;
  crackMask.minFilter = THREE.LinearMipmapLinearFilter;
  crackMask.magFilter = THREE.LinearFilter;

  const crackMaterial = new THREE.ShaderMaterial({
    uniforms: {
      crackMask: { value: crackMask },
      reveal: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D crackMask;
      uniform float reveal;
      varying vec2 vUv;

      float grain(vec2 point) {
        return fract(sin(dot(point, vec2(12.9898, 78.233))) * 43758.5453);
      }

      void main() {
        float mask = texture2D(crackMask, vUv).r;
        float radius = distance(vUv, vec2(0.5));
        float irregularity = (grain(floor(vUv * 96.0)) - 0.5) * 0.045;
        // マスク内で実際にヒビが存在する範囲へ成長時間を合わせる。
        // ブロックの角までを基準にすると、ヒビだけ先に完成して待ち時間が生まれる。
        float revealRadius = reveal * 0.48;
        float growth = 1.0 - smoothstep(
          revealRadius - 0.028,
          revealRadius + 0.018,
          radius + irregularity
        );
        float alpha = smoothstep(0.025, 0.58, mask) * growth;

        if (alpha < 0.018) discard;

        vec3 warmEdge = vec3(0.96, 0.51, 0.24);
        vec3 darkCore = vec3(0.035, 0.006, 0.002);
        float core = smoothstep(0.38, 0.88, mask);
        vec3 crackColor = mix(warmEdge, darkCore, core);
        gl_FragColor = vec4(crackColor, alpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const crackMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.006, 1.006, 1.006),
    crackMaterial,
  );
  crackMesh.name = "mining-cracks";
  crackMesh.renderOrder = 10;
  crackMesh.visible = false;
  scene.add(crackMesh);

  const raycaster = new THREE.Raycaster();
  raycaster.far = MINING_REACH;
  const aim = new THREE.Vector2(0, 0);
  let isHeld = false;
  let target = null;
  let targetStartedAt = 0;

  function targetKey(block) {
    return `${block.x},${block.y},${block.z}`;
  }

  function findTarget() {
    const terrain = getTerrain();
    if (!terrain) return null;

    raycaster.setFromCamera(aim, camera);
    const intersections = raycaster.intersectObject(terrain.group, true);
    const hit = intersections.find(
      (intersection) => intersection.face && intersection.distance <= MINING_REACH,
    );
    if (!hit) return null;

    const normal = hit.face.normal
      .clone()
      .transformDirection(hit.object.matrixWorld);
    const pointInsideBlock = hit.point.clone().addScaledVector(normal, -0.01);
    const boundaryNudges = [-0.002, 0.002];

    for (const xNudge of boundaryNudges) {
      for (const yNudge of boundaryNudges) {
        for (const zNudge of boundaryNudges) {
          const block = {
            x: Math.floor(pointInsideBlock.x + xNudge),
            y: Math.floor(pointInsideBlock.y + yNudge),
            z: Math.floor(pointInsideBlock.z + zNudge),
          };

          if (terrain.hasBlock(block.x, block.y, block.z)) return block;
        }
      }
    }

    return null;
  }

  function showCracks(block, progress) {
    crackMesh.position.set(block.x + 0.5, block.y + 0.5, block.z + 0.5);
    crackMesh.visible = true;
    crackMaterial.uniforms.reveal.value = THREE.MathUtils.clamp(progress, 0, 1);
  }

  function resetTarget() {
    target = null;
    targetStartedAt = 0;
    crackMaterial.uniforms.reveal.value = 0;
    crackMesh.visible = false;
  }

  function start() {
    isHeld = true;
  }

  function stop() {
    isHeld = false;
    resetTarget();
  }

  function update(_delta, isEnabled) {
    if (!isEnabled || !isHeld) {
      if (target) resetTarget();
      return;
    }

    const nextTarget = findTarget();
    if (!nextTarget) {
      resetTarget();
      return;
    }

    if (!target || targetKey(nextTarget) !== targetKey(target)) {
      target = nextTarget;
      targetStartedAt = performance.now();
    }

    const progress = (performance.now() - targetStartedAt) / 1000;
    showCracks(target, progress / MINING_DURATION);

    if (progress < MINING_DURATION) return;

    const terrain = getTerrain();
    const removedBlock = terrain?.removeBlock(target.x, target.y, target.z);
    if (removedBlock) {
      onBlockMined?.({
        type: removedBlock.type,
        block: { x: target.x, y: target.y, z: target.z },
      });
    }
    resetTarget();
  }

  return { start, stop, update };
}

export { createMiningSystem };
