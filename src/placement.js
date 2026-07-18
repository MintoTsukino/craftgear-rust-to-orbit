import * as THREE from "three";

const PLACEMENT_REACH = 5;

function createPlacementSystem({
  scene,
  camera,
  getTerrain,
  getSelectedBlockType,
  getBlockCount,
  consumeBlock,
  getPlayerBounds,
}) {
  const raycaster = new THREE.Raycaster();
  raycaster.far = PLACEMENT_REACH;
  const aim = new THREE.Vector2(0, 0);
  const previewFill = new THREE.Mesh(
    new THREE.BoxGeometry(1.006, 1.006, 1.006),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
    }),
  );
  const previewOutline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.018, 1.018, 1.018)),
    new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    }),
  );
  const preview = new THREE.Group();
  preview.name = "block-placement-preview";
  preview.visible = false;
  preview.renderOrder = 20;
  previewFill.renderOrder = 20;
  previewOutline.renderOrder = 21;
  preview.add(previewFill, previewOutline);
  scene.add(preview);

  function findHitBlock(terrain, hit, normal) {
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

  function overlapsPlayer(block) {
    const bounds = getPlayerBounds();
    return (
      block.x < bounds.maxX &&
      block.x + 1 > bounds.minX &&
      block.y < bounds.maxY &&
      block.y + 1 > bounds.minY &&
      block.z < bounds.maxZ &&
      block.z + 1 > bounds.minZ
    );
  }

  function getPlacementCandidate() {
    const terrain = getTerrain();
    const blockType = getSelectedBlockType();
    if (!terrain || getBlockCount(blockType) <= 0) return null;

    raycaster.setFromCamera(aim, camera);
    const hit = raycaster
      .intersectObject(terrain.group, true)
      .find(
        (intersection) =>
          intersection.face && intersection.distance <= PLACEMENT_REACH,
      );
    if (!hit) return null;

    const normal = hit.face.normal
      .clone()
      .transformDirection(hit.object.matrixWorld);
    const hitBlock = findHitBlock(terrain, hit, normal);
    if (!hitBlock) return null;

    const placementBlock = {
      x: hitBlock.x + Math.round(normal.x),
      y: hitBlock.y + Math.round(normal.y),
      z: hitBlock.z + Math.round(normal.z),
    };
    if (
      terrain.hasBlock(
        placementBlock.x,
        placementBlock.y,
        placementBlock.z,
      ) ||
      overlapsPlayer(placementBlock)
    ) {
      return null;
    }

    return { terrain, blockType, block: placementBlock };
  }

  function update(isPlaying) {
    if (!isPlaying) {
      preview.visible = false;
      return;
    }

    const candidate = getPlacementCandidate();
    if (!candidate) {
      preview.visible = false;
      return;
    }

    preview.position.set(
      candidate.block.x + 0.5,
      candidate.block.y + 0.5,
      candidate.block.z + 0.5,
    );
    preview.visible = true;
  }

  function place() {
    const candidate = getPlacementCandidate();
    if (!candidate) return false;

    const { terrain, blockType, block: placementBlock } = candidate;

    if (
      !terrain.addBlock(
        placementBlock.x,
        placementBlock.y,
        placementBlock.z,
        blockType,
      )
    ) {
      return false;
    }

    consumeBlock(blockType);
    return true;
  }

  return { place, update };
}

export { createPlacementSystem };
