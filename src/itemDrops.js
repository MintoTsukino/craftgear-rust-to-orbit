import * as THREE from "three";

const DROP_SIZE = 0.3;
const DROP_HALF_SIZE = DROP_SIZE / 2;
const DROP_GRAVITY = 14;
const PICKUP_DELAY = 0.35;
const PICKUP_RADIUS = 1.55;
const COLLECT_DISTANCE = 0.2;
const DROP_LIFETIME = 120;

function createItemDropSystem({
  scene,
  textures,
  getTerrain,
  getPickupPosition,
  onCollect,
}) {
  const geometry = new THREE.BoxGeometry(DROP_SIZE, DROP_SIZE, DROP_SIZE);
  const materials = textures.map(
    (texture) =>
      new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.92,
        metalness: 0,
        emissive: 0xffffff,
        emissiveMap: texture,
        emissiveIntensity: 0.12,
      }),
  );
  const drops = [];
  const pickupTarget = new THREE.Vector3();
  const launchDirection = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  function spawn({ type, block }) {
    const material = materials[type];
    if (!material || !block) return false;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `item-drop-${type}`;
    mesh.position.set(block.x + 0.5, block.y + 0.62, block.z + 0.5);
    mesh.rotation.set(Math.random(), Math.random() * Math.PI, Math.random());

    const playerPosition = getPickupPosition();
    launchDirection
      .set(
        playerPosition.x - mesh.position.x,
        0,
        playerPosition.z - mesh.position.z,
      );
    if (launchDirection.lengthSq() < 0.0001) {
      launchDirection.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    }
    launchDirection
      .normalize()
      .applyAxisAngle(yAxis, (Math.random() - 0.5) * 0.75);

    drops.push({
      mesh,
      type,
      velocity: launchDirection
        .clone()
        .multiplyScalar(0.65 + Math.random() * 0.35)
        .setY(3 + Math.random() * 0.45),
      age: 0,
      phase: Math.random() * Math.PI * 2,
      grounded: false,
      collecting: false,
      collectTime: 0,
      spinX: 1.35 + Math.random() * 0.8,
      spinY: 2.1 + Math.random() * 1.1,
    });
    scene.add(mesh);
    return true;
  }

  function removeDrop(index, shouldCollect) {
    const [drop] = drops.splice(index, 1);
    scene.remove(drop.mesh);
    if (shouldCollect) onCollect?.(drop.type);
  }

  function update(delta, isEnabled = true) {
    if (!isEnabled || drops.length === 0) return;

    const terrain = getTerrain();
    if (!terrain) return;

    const playerPosition = getPickupPosition();
    pickupTarget.set(
      playerPosition.x,
      playerPosition.y,
      playerPosition.z,
    );

    for (let index = drops.length - 1; index >= 0; index -= 1) {
      const drop = drops[index];
      drop.age += delta;

      if (drop.age >= DROP_LIFETIME) {
        removeDrop(index, false);
        continue;
      }

      if (drop.collecting) {
        drop.collectTime += delta;
        const attraction = 1 - Math.exp(-15 * delta);
        drop.mesh.position.lerp(pickupTarget, attraction);
        const scale = Math.max(0.08, 1 - drop.collectTime * 3.5);
        drop.mesh.scale.setScalar(scale);
        drop.mesh.rotation.x += drop.spinX * delta * 2;
        drop.mesh.rotation.y += drop.spinY * delta * 2;

        if (
          drop.mesh.position.distanceTo(pickupTarget) <= COLLECT_DISTANCE ||
          drop.collectTime >= 0.4
        ) {
          removeDrop(index, true);
        }
        continue;
      }

      if (!drop.grounded) {
        drop.velocity.y -= DROP_GRAVITY * delta;
        drop.mesh.position.addScaledVector(drop.velocity, delta);
        const groundHeight = terrain.getHeightAt(
          drop.mesh.position.x,
          drop.mesh.position.z,
        );

        if (groundHeight !== null) {
          const restingY = groundHeight + DROP_HALF_SIZE;
          if (drop.mesh.position.y <= restingY && drop.velocity.y <= 0) {
            drop.mesh.position.y = restingY;

            if (Math.abs(drop.velocity.y) > 1) {
              drop.velocity.y *= -0.2;
              drop.velocity.x *= 0.72;
              drop.velocity.z *= 0.72;
            } else {
              drop.velocity.set(0, 0, 0);
              drop.grounded = true;
            }
          }
        }
      } else {
        const groundHeight = terrain.getHeightAt(
          drop.mesh.position.x,
          drop.mesh.position.z,
        );
        if (groundHeight !== null) {
          drop.mesh.position.y =
            groundHeight +
            DROP_HALF_SIZE +
            Math.sin(drop.age * 3.2 + drop.phase) * 0.035;
        }
      }

      drop.mesh.rotation.x += drop.spinX * delta;
      drop.mesh.rotation.y += drop.spinY * delta;

      if (
        drop.age >= PICKUP_DELAY &&
        drop.mesh.position.distanceTo(pickupTarget) <= PICKUP_RADIUS
      ) {
        drop.collecting = true;
      }
    }
  }

  function getActiveCount() {
    return drops.length;
  }

  return { getActiveCount, spawn, update };
}

export { createItemDropSystem };
