import * as THREE from "three";

const DEFAULT_MAP_SIZE = 1024;
const NORMAL_SAMPLE_RADIUS = 3;
const COAL_NORMAL_BLUR_RADIUS = 1;
const COAL_NORMAL_SLOPE = 4;
const STONE_NORMAL_BLUR_RADIUS = 1;
const STONE_NORMAL_SLOPE = 3.4;

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function smoothstep(edge0, edge1, value) {
  const amount = clamp01((value - edge0) / (edge1 - edge0));
  return amount * amount * (3 - 2 * amount);
}

function boxBlurWrapped(source, width, height, radius) {
  const horizontal = new Float32Array(source.length);
  const output = new Float32Array(source.length);
  const diameter = radius * 2 + 1;

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let offset = -radius; offset <= radius; offset += 1) {
      sum += source[row + ((offset + width) % width)];
    }

    for (let x = 0; x < width; x += 1) {
      horizontal[row + x] = sum / diameter;
      const removeX = (x - radius + width) % width;
      const addX = (x + radius + 1) % width;
      sum += source[row + addX] - source[row + removeX];
    }
  }

  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let offset = -radius; offset <= radius; offset += 1) {
      const y = (offset + height) % height;
      sum += horizontal[y * width + x];
    }

    for (let y = 0; y < height; y += 1) {
      output[y * width + x] = sum / diameter;
      const removeY = (y - radius + height) % height;
      const addY = (y + radius + 1) % height;
      sum +=
        horizontal[addY * width + x] -
        horizontal[removeY * width + x];
    }
  }

  return output;
}

function createPackedTexture(data, size, name) {
  const texture = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.name = name;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.flipY = true;
  texture.needsUpdate = true;
  return texture;
}

function createNormalData(heightField, size, slope) {
  const normalData = new Uint8Array(heightField.length * 4);

  for (let y = 0; y < size; y += 1) {
    const upY = (y - NORMAL_SAMPLE_RADIUS + size) % size;
    const downY = (y + NORMAL_SAMPLE_RADIUS) % size;

    for (let x = 0; x < size; x += 1) {
      const leftX = (x - NORMAL_SAMPLE_RADIUS + size) % size;
      const rightX = (x + NORMAL_SAMPLE_RADIUS) % size;
      const left = heightField[y * size + leftX];
      const right = heightField[y * size + rightX];
      const up = heightField[upY * size + x];
      const down = heightField[downY * size + x];
      let normalX = (left - right) * slope;
      let normalY = (down - up) * slope;
      let normalZ = 1;
      const inverseLength = 1 / Math.hypot(normalX, normalY, normalZ);
      normalX *= inverseLength;
      normalY *= inverseLength;
      normalZ *= inverseLength;

      const offset = (y * size + x) * 4;
      normalData[offset] = Math.round((normalX * 0.5 + 0.5) * 255);
      normalData[offset + 1] = Math.round((normalY * 0.5 + 0.5) * 255);
      normalData[offset + 2] = Math.round((normalZ * 0.5 + 0.5) * 255);
      normalData[offset + 3] = 255;
    }
  }

  return normalData;
}

function createCoalMaterialMaps(
  heightImage,
  { size = DEFAULT_MAP_SIZE } = {},
) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Coal material canvas could not be created.");

  const pixelCount = size * size;
  context.drawImage(heightImage, 0, 0, size, size);
  const heightSource = context.getImageData(0, 0, size, size).data;
  const heightField = new Float32Array(pixelCount);

  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    heightField[pixel] = heightSource[pixel * 4] / 255;
  }

  const normalHeight = boxBlurWrapped(
    heightField,
    size,
    size,
    COAL_NORMAL_BLUR_RADIUS,
  );
  const materialData = new Uint8Array(pixelCount * 4);
  let coalCoverage = 0;

  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const height = heightField[pixel];
    const shape = smoothstep(0.16, 0.62, height);
    const roughness = clamp01(0.94 - shape * 0.38);
    const specular = clamp01(0.12 + shape * 0.58);
    const offset = pixel * 4;

    materialData[offset] = Math.round(height * 255);
    materialData[offset + 1] = Math.round(roughness * 255);
    materialData[offset + 2] = Math.round(shape * 255);
    materialData[offset + 3] = Math.round(specular * 255);
    if (shape >= 0.5) coalCoverage += 1;
  }

  const normalData = createNormalData(
    normalHeight,
    size,
    COAL_NORMAL_SLOPE,
  );

  const materialMap = createPackedTexture(
    materialData,
    size,
    "coal-height-roughness-mask-specular",
  );
  const normalMap = createPackedTexture(
    normalData,
    size,
    "coal-normal",
  );
  materialMap.userData.coalCoverage = coalCoverage / pixelCount;
  materialMap.userData.mapSize = size;
  normalMap.userData.mapSize = size;
  return { materialMap, normalMap };
}

function createStoneMaterialMaps(
  heightImage,
  { size = DEFAULT_MAP_SIZE } = {},
) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Stone material canvas could not be created.");

  const pixelCount = size * size;
  context.drawImage(heightImage, 0, 0, size, size);
  const heightSource = context.getImageData(0, 0, size, size).data;
  const heightField = new Float32Array(pixelCount);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    heightField[pixel] = heightSource[pixel * 4] / 255;
  }

  const normalHeight = boxBlurWrapped(
    heightField,
    size,
    size,
    STONE_NORMAL_BLUR_RADIUS,
  );
  const materialData = new Uint8Array(pixelCount * 4);

  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const height = heightField[pixel];
    const shape = smoothstep(0.06, 0.72, height);
    const roughness = clamp01(0.96 - shape * 0.16);
    const specular = clamp01(0.1 + shape * 0.18);
    const offset = pixel * 4;

    materialData[offset] = Math.round(height * 255);
    materialData[offset + 1] = Math.round(roughness * 255);
    materialData[offset + 2] = Math.round(shape * 255);
    materialData[offset + 3] = Math.round(specular * 255);
  }

  const normalData = createNormalData(
    normalHeight,
    size,
    STONE_NORMAL_SLOPE,
  );
  const materialMap = createPackedTexture(
    materialData,
    size,
    "stone-height-roughness-mask-specular",
  );
  const normalMap = createPackedTexture(
    normalData,
    size,
    "stone-normal",
  );
  materialMap.userData.mapSize = size;
  normalMap.userData.mapSize = size;
  return { materialMap, normalMap };
}

export { createCoalMaterialMaps, createStoneMaterialMaps };
