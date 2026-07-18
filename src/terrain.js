import * as THREE from "three";

const DEFAULT_SIZE = 288;
const DEFAULT_CHUNK_SIZE = 24;
const TERRAIN_BOTTOM = -10;
const SURFACE_CRUST_DEPTH = 3;
const SUBSOIL_DEPTH = 4;
const MATERIAL_SURFACE = 0;
const MATERIAL_SUBSOIL = 1;
const MATERIAL_STONE = 2;
const MATERIAL_COAL = 3;
const BLOCK_LEVEL_COUNT = 31;
const DEFAULT_RELIEF_DISTANCE = 8;
const MIN_RELIEF_DISTANCE = 4;
const MAX_RELIEF_DISTANCE = 16;
const RELIEF_TILE_SIZE = 8;
const RELIEF_VISIBILITY_HYSTERESIS = 2;
const RELIEF_PREWARM_MARGIN = RELIEF_TILE_SIZE;
const MAX_CACHED_RELIEF_TILES = 48;
const MIN_GENERATED_HEIGHT = 0;
const MAX_GENERATED_HEIGHT = 15;
const CRATER_ANCHORS = Object.freeze([
  Object.freeze({ x: 0.02, z: -0.12, radius: 0.105, primary: true }),
  Object.freeze({ x: -0.27, z: -0.27, radius: 0.068 }),
  Object.freeze({ x: 0.29, z: 0.2, radius: 0.078 }),
  Object.freeze({ x: -0.2, z: 0.29, radius: 0.06 }),
  Object.freeze({ x: 0.31, z: -0.3, radius: 0.064 }),
]);
const RELIEF_PROFILES = Object.freeze({
  [MATERIAL_STONE]: Object.freeze({
    name: "stone",
    subdivisions: 24,
    height: 0.07,
    baseOffset: 0.0015,
    edgeFade: 0.08,
    heightFloor: 0,
    heightRange: 0.91,
  }),
  [MATERIAL_COAL]: Object.freeze({
    name: "coal",
    subdivisions: 24,
    height: 0.085,
    baseOffset: 0.0015,
    edgeFade: 0.08,
    heightFloor: 0.04,
    heightRange: 0.96,
  }),
});
const RELIEF_MATERIAL_INDICES = Object.freeze([
  MATERIAL_STONE,
  MATERIAL_COAL,
]);
const BLOCK_TYPES = Object.freeze({
  SURFACE: MATERIAL_SURFACE,
  SUBSOIL: MATERIAL_SUBSOIL,
  STONE: MATERIAL_STONE,
  COAL: MATERIAL_COAL,
});

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function smooth(value) {
  return value * value * (3 - 2 * value);
}

function smoothstep(minimum, maximum, value) {
  return smooth(clamp((value - minimum) / (maximum - minimum), 0, 1));
}

function hash2(x, z, seed) {
  const value = Math.sin(
    x * 127.1 + z * 311.7 + seed * 74.31,
  ) * 43758.5453123;
  return value - Math.floor(value);
}

function hash3(x, y, z, seed) {
  const value = Math.sin(
    x * 127.1 + y * 269.5 + z * 311.7 + seed * 74.31,
  ) * 43758.5453123;
  return value - Math.floor(value);
}

function valueNoise(x, z, seed) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const xBlend = smooth(x - x0);
  const zBlend = smooth(z - z0);

  const north = THREE.MathUtils.lerp(
    hash2(x0, z0, seed),
    hash2(x0 + 1, z0, seed),
    xBlend,
  );
  const south = THREE.MathUtils.lerp(
    hash2(x0, z0 + 1, seed),
    hash2(x0 + 1, z0 + 1, seed),
    xBlend,
  );

  return THREE.MathUtils.lerp(north, south, zBlend);
}

function fbm(x, z, seed, octaves = 4) {
  let value = 0;
  let amplitude = 0.56;
  let frequency = 1;
  let amplitudeTotal = 0;

  for (let octave = 0; octave < octaves; octave += 1) {
    value += valueNoise(x * frequency, z * frequency, seed + octave * 19) * amplitude;
    amplitudeTotal += amplitude;
    amplitude *= 0.48;
    frequency *= 2.03;
  }

  return value / amplitudeTotal;
}

function valueNoise3(x, y, z, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const xBlend = smooth(x - x0);
  const yBlend = smooth(y - y0);
  const zBlend = smooth(z - z0);

  const sample = (sampleX, sampleY, sampleZ) =>
    hash3(sampleX, sampleY, sampleZ, seed);
  const northBottom = THREE.MathUtils.lerp(
    sample(x0, y0, z0),
    sample(x0 + 1, y0, z0),
    xBlend,
  );
  const southBottom = THREE.MathUtils.lerp(
    sample(x0, y0, z0 + 1),
    sample(x0 + 1, y0, z0 + 1),
    xBlend,
  );
  const northTop = THREE.MathUtils.lerp(
    sample(x0, y0 + 1, z0),
    sample(x0 + 1, y0 + 1, z0),
    xBlend,
  );
  const southTop = THREE.MathUtils.lerp(
    sample(x0, y0 + 1, z0 + 1),
    sample(x0 + 1, y0 + 1, z0 + 1),
    xBlend,
  );
  const bottom = THREE.MathUtils.lerp(
    northBottom,
    southBottom,
    zBlend,
  );
  const top = THREE.MathUtils.lerp(northTop, southTop, zBlend);
  return THREE.MathUtils.lerp(bottom, top, yBlend);
}

function fbm3(x, y, z, seed, octaves = 3) {
  let value = 0;
  let amplitude = 0.56;
  let frequency = 1;
  let amplitudeTotal = 0;

  for (let octave = 0; octave < octaves; octave += 1) {
    value += valueNoise3(
      x * frequency,
      y * frequency,
      z * frequency,
      seed + octave * 23,
    ) * amplitude;
    amplitudeTotal += amplitude;
    amplitude *= 0.48;
    frequency *= 2.03;
  }

  return value / amplitudeTotal;
}

function createTerrainLandmarks(seed, terrainSize) {
  return CRATER_ANCHORS.map((anchor, index) => {
    const jitterScale = anchor.primary ? 0.018 : 0.035;
    const radiusJitter = THREE.MathUtils.lerp(
      0.88,
      1.12,
      hash2(index, 37, seed + 1201),
    );

    return Object.freeze({
      x:
        (anchor.x +
          (hash2(index, 11, seed + 1217) - 0.5) * jitterScale) *
        terrainSize,
      z:
        (anchor.z +
          (hash2(index, 23, seed + 1231) - 0.5) * jitterScale) *
        terrainSize,
      radius: clamp(anchor.radius * terrainSize * radiusJitter, 14, 34),
      depth: anchor.primary
        ? THREE.MathUtils.lerp(4.8, 5.8, hash2(index, 41, seed + 1249))
        : THREE.MathUtils.lerp(2.8, 4.3, hash2(index, 41, seed + 1249)),
      rimHeight: anchor.primary
        ? THREE.MathUtils.lerp(2.8, 3.6, hash2(index, 53, seed + 1277))
        : THREE.MathUtils.lerp(1.7, 2.7, hash2(index, 53, seed + 1277)),
      phase: hash2(index, 67, seed + 1291) * Math.PI * 2,
      primary: Boolean(anchor.primary),
    });
  });
}

function sampleCraterField(x, z, landmarks) {
  let heightOffset = 0;
  let basin = 0;
  let wall = 0;
  let rim = 0;

  landmarks.forEach((crater) => {
    const deltaX = x - crater.x;
    const deltaZ = z - crater.z;
    const angle = Math.atan2(deltaZ, deltaX);
    const radiusWarp =
      1 +
      Math.sin(angle * 3 + crater.phase) * 0.07 +
      Math.sin(angle * 7 - crater.phase * 0.73) * 0.035;
    const normalizedDistance =
      Math.hypot(deltaX, deltaZ) / (crater.radius * radiusWarp);
    if (normalizedDistance >= 1.32) return;

    const basinStrength =
      1 - smoothstep(0.08, 0.79, normalizedDistance);
    const innerWallStrength =
      smoothstep(0.46, 0.8, normalizedDistance) *
      (1 - smoothstep(0.98, 1.18, normalizedDistance));
    const rimStrength =
      smoothstep(0.72, 0.97, normalizedDistance) *
      (1 - smoothstep(1.02, 1.3, normalizedDistance));

    heightOffset +=
      -basinStrength * crater.depth + rimStrength * crater.rimHeight;
    basin = Math.max(basin, basinStrength);
    wall = Math.max(wall, innerWallStrength);
    rim = Math.max(rim, rimStrength);
  });

  return {
    heightOffset: clamp(heightOffset, -6.5, 5),
    basin,
    wall,
    rim,
  };
}

function sampleTerrainFeatures(x, z, seed, landmarks) {
  const warpX = (fbm(x * 0.012, z * 0.012, seed + 1031, 3) - 0.5) * 20;
  const warpZ = (fbm(x * 0.012, z * 0.012, seed + 1063, 3) - 0.5) * 20;
  const continental = fbm(
    (x + warpX) * 0.0065,
    (z + warpZ) * 0.0065,
    seed + 1091,
    4,
  );
  const mesaSignal = fbm(
    (x - warpZ * 0.35) * 0.014,
    (z + warpX * 0.35) * 0.014,
    seed + 1153,
    3,
  );
  const mesaRise = smoothstep(0.55, 0.73, mesaSignal) * 2.8;
  const broadRise = (continental - 0.5) * 5.2;

  return {
    ...sampleCraterField(x, z, landmarks),
    macroHeight: broadRise + mesaRise,
  };
}

function terrainHeight(x, z, seed, features) {
  const broadShape = fbm(x * 0.018, z * 0.018, seed, 4);
  const erosion = fbm(x * 0.045, z * 0.045, seed + 101, 3);
  const fineShape = fbm(x * 0.085, z * 0.085, seed + 211, 2);
  const dryChannel = Math.abs(
    fbm(x * 0.026, z * 0.026, seed + 307, 3) - 0.5,
  );

  const channelCut = Math.max(0, 0.12 - dryChannel) * 10;
  const rawHeight =
    2.1 +
    broadShape * 4.5 +
    erosion * 1.25 +
    fineShape * 0.45 -
    channelCut +
    features.macroHeight +
    features.heightOffset;

  return clamp(
    Math.round(rawHeight),
    MIN_GENERATED_HEIGHT,
    MAX_GENERATED_HEIGHT,
  );
}

function getColumnProfile(x, z, baseHeight, seed, features) {
  const rockBroad = fbm(x * 0.034, z * 0.034, seed + 613, 4);
  const rockDetail = fbm(x * 0.092, z * 0.092, seed + 677, 2);
  const rockSignal = rockBroad * 0.8 + rockDetail * 0.2;
  const soilSignal = fbm(x * 0.029, z * 0.029, seed + 739, 4);
  const impactExposure = Math.max(
    features.rim * 0.95,
    features.wall * 0.7,
    features.basin * 0.24,
  );
  const exposedByImpact =
    impactExposure > 0.3 &&
    rockSignal + rockDetail * 0.22 + impactExposure * 0.3 > 0.73;

  if (rockSignal > 0.645 || exposedByImpact) {
    const outcropStrength = clamp((rockSignal - 0.675) / 0.13, 0, 1);
    const impactOutcrop = exposedByImpact
      ? Math.floor(clamp((rockDetail - 0.47) * 4, 0, 1.99))
      : 0;
    const outcropHeight = Math.max(
      impactOutcrop,
      outcropStrength > 0 ? 1 + Math.floor(outcropStrength * 3.99) : 0,
    );

    return {
      height: Math.min(baseHeight + outcropHeight, MAX_GENERATED_HEIGHT + 3),
      surfaceKind: MATERIAL_STONE,
    };
  }

  if (soilSignal > 0.585) {
    return { height: baseHeight, surfaceKind: MATERIAL_SUBSOIL };
  }

  return { height: baseHeight, surfaceKind: MATERIAL_SURFACE };
}

function generateTerrainColumn(x, z, seed, landmarks) {
  const features = sampleTerrainFeatures(x, z, seed, landmarks);
  const baseHeight = terrainHeight(x, z, seed, features);
  return {
    ...getColumnProfile(x, z, baseHeight, seed, features),
    features,
  };
}

function getBlockMaterialIndex(
  surfaceY,
  blockY,
  surfaceKind = MATERIAL_SURFACE,
) {
  if (surfaceKind === MATERIAL_STONE) return MATERIAL_STONE;

  const depth = surfaceY - blockY;
  if (depth >= SURFACE_CRUST_DEPTH + SUBSOIL_DEPTH) {
    return MATERIAL_STONE;
  }
  if (surfaceKind === MATERIAL_SUBSOIL || depth >= SURFACE_CRUST_DEPTH) {
    return MATERIAL_SUBSOIL;
  }
  return MATERIAL_SURFACE;
}

function getGeneratedBlockMaterialIndex({
  surfaceY,
  blockY,
  surfaceKind,
  x,
  z,
  seed,
}) {
  const baseMaterial = getBlockMaterialIndex(
    surfaceY,
    blockY,
    surfaceKind,
  );
  if (baseMaterial !== MATERIAL_STONE) return baseMaterial;

  const veinSignal = fbm3(
    x * 0.18,
    blockY * 0.23,
    z * 0.18,
    seed + 911,
    3,
  );
  const fractureSignal = valueNoise3(
    x * 0.37,
    blockY * 0.41,
    z * 0.37,
    seed + 977,
  );
  return veinSignal > 0.64 && fractureSignal > 0.58
    ? MATERIAL_COAL
    : MATERIAL_STONE;
}

function enableCoalColorLift(material, materialMap) {
  material.customProgramCacheKey = () => "coal-relief-pbr-v1";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.coalMaterialMap = { value: materialMap };
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_pars_fragment>",
      `#include <map_pars_fragment>
#ifdef USE_MAP
uniform sampler2D coalMaterialMap;
#endif`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
#ifdef USE_MAP
  float coalVisualMask = texture2D( coalMaterialMap, vMapUv ).b;
  diffuseColor.rgb +=
    vec3( 0.026, 0.031, 0.038 ) * coalVisualMask;
#endif`,
    );
  };
  return material;
}

function rotateUvs(rotation) {
  const variants = [
    [0, 0, 0, 1, 1, 1, 1, 0],
    [1, 0, 0, 0, 0, 1, 1, 1],
    [1, 1, 1, 0, 0, 0, 0, 1],
    [0, 1, 1, 1, 1, 0, 0, 0],
  ];
  return variants[rotation % variants.length];
}

function sampleReliefHeight(texture, u, v) {
  const { data, width, height } = texture.image;
  const wrappedU = u - Math.floor(u);
  const wrappedV = 1 - (v - Math.floor(v));
  const sampleX = wrappedU * width;
  const sampleY = (wrappedV - Math.floor(wrappedV)) * height;
  const x0 = Math.floor(sampleX) % width;
  const y0 = Math.floor(sampleY) % height;
  const x1 = (x0 + 1) % width;
  const y1 = (y0 + 1) % height;
  const xBlend = sampleX - Math.floor(sampleX);
  const yBlend = sampleY - Math.floor(sampleY);
  const sample = (x, y) => data[(y * width + x) * 4] / 255;
  const north = THREE.MathUtils.lerp(
    sample(x0, y0),
    sample(x1, y0),
    xBlend,
  );
  const south = THREE.MathUtils.lerp(
    sample(x0, y1),
    sample(x1, y1),
    xBlend,
  );
  return THREE.MathUtils.lerp(north, south, yBlend);
}

function createChunkGeometry({
  columns,
  heights,
  blockTypes,
  terrainSize,
  chunkStartX,
  chunkStartZ,
  chunkSize,
  halfSize,
  seed,
  reliefMaterialMaps,
  enabledReliefMaterials,
  includeTerrain = true,
  includeRelief = true,
}) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const materialIndices = Array.from({ length: 4 }, () => []);
  const reliefBuffers = includeRelief
    ? Object.fromEntries(
        RELIEF_MATERIAL_INDICES.map((materialIndex) => [
          materialIndex,
          { positions: [], uvs: [], colors: [], indices: [] },
        ]),
      )
    : {};

  const hasBlockAtIndex = (x, y, z) => {
    if (y < TERRAIN_BOTTOM) return true;
    if (x < 0 || z < 0 || x >= terrainSize || z >= terrainSize) return false;

    const bit = y - TERRAIN_BOTTOM;
    if (bit < 0 || bit >= 31) return false;
    return (columns[z * terrainSize + x] & (1 << bit)) !== 0;
  };

  const getBlockTypeAtIndex = (x, y, z) => {
    const bit = y - TERRAIN_BOTTOM;
    const columnIndex = z * terrainSize + x;
    return blockTypes[columnIndex * BLOCK_LEVEL_COUNT + bit];
  };

  const addRelief = (materialIndex, corners, normal, shade, faceUvs) => {
    const profile = RELIEF_PROFILES[materialIndex];
    const materialMap = reliefMaterialMaps[materialIndex];
    const buffers = reliefBuffers[materialIndex];
    if (!profile || !materialMap || !buffers) return;

    const vertexStart = buffers.positions.length / 3;
    const rowLength = profile.subdivisions + 1;
    const corner0 = corners[0];
    const alongS = [
      corners[3][0] - corner0[0],
      corners[3][1] - corner0[1],
      corners[3][2] - corner0[2],
    ];
    const alongT = [
      corners[1][0] - corner0[0],
      corners[1][1] - corner0[1],
      corners[1][2] - corner0[2],
    ];
    const uv0 = [faceUvs[0], faceUvs[1]];
    const uvAlongS = [
      faceUvs[6] - uv0[0],
      faceUvs[7] - uv0[1],
    ];
    const uvAlongT = [
      faceUvs[2] - uv0[0],
      faceUvs[3] - uv0[1],
    ];

    for (let row = 0; row <= profile.subdivisions; row += 1) {
      const t = row / profile.subdivisions;
      for (let column = 0; column <= profile.subdivisions; column += 1) {
        const s = column / profile.subdivisions;
        const u = uv0[0] + uvAlongS[0] * s + uvAlongT[0] * t;
        const v = uv0[1] + uvAlongS[1] * s + uvAlongT[1] * t;
        const edgeDistance = Math.min(s, t, 1 - s, 1 - t);
        const edgeFade = smooth(
          clamp(edgeDistance / profile.edgeFade, 0, 1),
        );
        const sampledHeight = sampleReliefHeight(materialMap, u, v);
        const reliefAmount = clamp(
          (sampledHeight - profile.heightFloor) / profile.heightRange,
          0,
          1,
        );
        const displacement =
          profile.baseOffset + reliefAmount * edgeFade * profile.height;

        buffers.positions.push(
          corner0[0] + alongS[0] * s + alongT[0] * t + normal[0] * displacement,
          corner0[1] + alongS[1] * s + alongT[1] * t + normal[1] * displacement,
          corner0[2] + alongS[2] * s + alongT[2] * t + normal[2] * displacement,
        );
        buffers.uvs.push(u, v);
        buffers.colors.push(shade, shade, shade);
      }
    }

    for (let row = 0; row < profile.subdivisions; row += 1) {
      for (let column = 0; column < profile.subdivisions; column += 1) {
        const corner = vertexStart + row * rowLength + column;
        const nextRow = corner + rowLength;
        buffers.indices.push(
          corner,
          nextRow,
          nextRow + 1,
          corner,
          nextRow + 1,
          corner + 1,
        );
      }
    }
  };

  const addQuad = (
    corners,
    normal,
    shade,
    uvRotation = 0,
    materialIndex = 0,
  ) => {
    const faceUvs = rotateUvs(uvRotation);
    if (includeTerrain) {
      const vertexStart = positions.length / 3;
      const targetIndices = materialIndices[materialIndex];

      corners.forEach((corner, cornerIndex) => {
        positions.push(corner[0], corner[1], corner[2]);
        normals.push(normal[0], normal[1], normal[2]);
        uvs.push(faceUvs[cornerIndex * 2], faceUvs[cornerIndex * 2 + 1]);
        colors.push(shade, shade, shade);
      });

      targetIndices.push(
        vertexStart,
        vertexStart + 1,
        vertexStart + 2,
        vertexStart,
        vertexStart + 2,
        vertexStart + 3,
      );
    }

    const isOuterBoundarySide =
      (normal[0] !== 0 && Math.abs(corners[0][0]) === halfSize) ||
      (normal[2] !== 0 && Math.abs(corners[0][2]) === halfSize);
    const profile = RELIEF_PROFILES[materialIndex];
    if (
      includeRelief &&
      profile &&
      enabledReliefMaterials[materialIndex] &&
      !isOuterBoundarySide
    ) {
      addRelief(materialIndex, corners, normal, shade, faceUvs);
    }
  };

  const chunkEndX = Math.min(chunkStartX + chunkSize, terrainSize);
  const chunkEndZ = Math.min(chunkStartZ + chunkSize, terrainSize);

  for (let z = chunkStartZ; z < chunkEndZ; z += 1) {
    for (let x = chunkStartX; x < chunkEndX; x += 1) {
      const surfaceY = heights[z * terrainSize + x] - 1;
      const x0 = x - halfSize;
      const x1 = x0 + 1;
      const z0 = z - halfSize;
      const z1 = z0 + 1;

      for (let y = TERRAIN_BOTTOM; y <= surfaceY; y += 1) {
        if (!hasBlockAtIndex(x, y, z)) continue;

        const y0 = y;
        const y1 = y + 1;
        const materialIndex = getBlockTypeAtIndex(x, y, z);
        const uvRotation = Math.floor(
          hash2(x + y * 0.37, z - y * 0.29, seed + 509) * 4,
        );

        if (!hasBlockAtIndex(x, y + 1, z)) {
          addQuad(
            [
              [x0, y1, z0],
              [x0, y1, z1],
              [x1, y1, z1],
              [x1, y1, z0],
            ],
            [0, 1, 0],
            1,
            uvRotation,
            materialIndex,
          );
        }

        if (!hasBlockAtIndex(x, y - 1, z)) {
          addQuad(
            [
              [x0, y0, z1],
              [x0, y0, z0],
              [x1, y0, z0],
              [x1, y0, z1],
            ],
            [0, -1, 0],
            0.86,
            uvRotation,
            materialIndex,
          );
        }

        if (!hasBlockAtIndex(x + 1, y, z)) {
          addQuad(
            [
              [x1, y0, z0],
              [x1, y1, z0],
              [x1, y1, z1],
              [x1, y0, z1],
            ],
            [1, 0, 0],
            1.05,
            uvRotation,
            materialIndex,
          );
        }

        if (!hasBlockAtIndex(x - 1, y, z)) {
          addQuad(
            [
              [x0, y0, z1],
              [x0, y1, z1],
              [x0, y1, z0],
              [x0, y0, z0],
            ],
            [-1, 0, 0],
            0.9,
            uvRotation,
            materialIndex,
          );
        }

        if (!hasBlockAtIndex(x, y, z + 1)) {
          addQuad(
            [
              [x1, y0, z1],
              [x1, y1, z1],
              [x0, y1, z1],
              [x0, y0, z1],
            ],
            [0, 0, 1],
            1,
            uvRotation,
            materialIndex,
          );
        }

        if (!hasBlockAtIndex(x, y, z - 1)) {
          addQuad(
            [
              [x0, y0, z0],
              [x0, y1, z0],
              [x1, y1, z0],
              [x1, y0, z0],
            ],
            [0, 0, -1],
            0.95,
            uvRotation,
            materialIndex,
          );
        }
      }
    }
  }

  let geometry = null;
  if (includeTerrain) {
    geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(normals, 3),
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(colors, 3),
    );
    const combinedIndices = [];
    materialIndices.forEach((indices, materialIndex) => {
      geometry.addGroup(combinedIndices.length, indices.length, materialIndex);
      combinedIndices.push(...indices);
    });
    geometry.setIndex(combinedIndices);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }

  const reliefGeometries = {};
  if (includeRelief) {
    RELIEF_MATERIAL_INDICES.forEach((materialIndex) => {
      const buffers = reliefBuffers[materialIndex];
      const reliefGeometry = new THREE.BufferGeometry();
      reliefGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(buffers.positions, 3),
      );
      reliefGeometry.setAttribute(
        "uv",
        new THREE.Float32BufferAttribute(buffers.uvs, 2),
      );
      reliefGeometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(buffers.colors, 3),
      );
      reliefGeometry.setIndex(buffers.indices);
      if (buffers.positions.length > 0) {
        reliefGeometry.computeVertexNormals();
        reliefGeometry.computeBoundingBox();
        reliefGeometry.computeBoundingSphere();
      }
      reliefGeometries[materialIndex] = reliefGeometry;
    });
  }

  return { geometry, reliefGeometries };
}

function createTerrain({
  surfaceTexture,
  subsoilTexture,
  stoneTexture,
  coalTexture,
  stoneMaterialMap,
  stoneNormalMap,
  coalMaterialMap,
  coalNormalMap,
  size = DEFAULT_SIZE,
  chunkSize = DEFAULT_CHUNK_SIZE,
  seed = 1742,
  reliefEnabled: initialReliefEnabled = true,
  reliefDistance: initialReliefDistance = DEFAULT_RELIEF_DISTANCE,
} = {}) {
  const terrainSize = Math.ceil(size / chunkSize) * chunkSize;
  const halfSize = terrainSize / 2;
  const heights = new Int16Array(terrainSize * terrainSize);
  const columns = new Uint32Array(terrainSize * terrainSize);
  const blockTypes = new Uint8Array(
    terrainSize * terrainSize * BLOCK_LEVEL_COUNT,
  );
  const landmarks = createTerrainLandmarks(seed, terrainSize);

  for (let z = 0; z < terrainSize; z += 1) {
    for (let x = 0; x < terrainSize; x += 1) {
      const worldX = x - halfSize;
      const worldZ = z - halfSize;
      const index = z * terrainSize + x;
      const profile = generateTerrainColumn(
        worldX,
        worldZ,
        seed,
        landmarks,
      );
      const height = profile.height;
      const blockCount = height - TERRAIN_BOTTOM;
      heights[index] = height;
      columns[index] = (1 << blockCount) - 1;

      for (let y = TERRAIN_BOTTOM; y < height; y += 1) {
        const bit = y - TERRAIN_BOTTOM;
        blockTypes[index * BLOCK_LEVEL_COUNT + bit] =
          getGeneratedBlockMaterialIndex({
            surfaceY: height - 1,
            blockY: y,
            surfaceKind: profile.surfaceKind,
            x: x - halfSize,
            z: z - halfSize,
            seed,
          });
      }
    }
  }

  const surfaceMaterial = new THREE.MeshStandardMaterial({
    map: surfaceTexture,
    roughness: 0.96,
    metalness: 0,
    vertexColors: true,
  });
  const subsoilMaterial = new THREE.MeshStandardMaterial({
    map: subsoilTexture,
    roughness: 0.98,
    metalness: 0,
    vertexColors: true,
    emissive: 0xffffff,
    emissiveMap: subsoilTexture,
    emissiveIntensity: 0.24,
  });
  const stoneMaterial = new THREE.MeshPhysicalMaterial({
    map: stoneTexture,
    roughness: 1,
    roughnessMap: stoneMaterialMap,
    metalness: 0,
    vertexColors: true,
    normalMap: stoneNormalMap,
    normalScale: new THREE.Vector2(0.46, 0.46),
    ior: 1.5,
    specularIntensity: 1,
    specularIntensityMap: stoneMaterialMap,
    emissive: 0xffffff,
    emissiveMap: stoneTexture,
    emissiveIntensity: 0.08,
  });
  const stoneReliefMaterial = new THREE.MeshPhysicalMaterial({
    map: stoneTexture,
    roughness: 1,
    roughnessMap: stoneMaterialMap,
    metalness: 0,
    vertexColors: true,
    normalMap: stoneNormalMap,
    normalScale: new THREE.Vector2(0.46, 0.46),
    ior: 1.5,
    specularIntensity: 1,
    specularIntensityMap: stoneMaterialMap,
    emissive: 0xffffff,
    emissiveMap: stoneTexture,
    emissiveIntensity: 0.08,
  });
  const coalMaterial = enableCoalColorLift(
    new THREE.MeshPhysicalMaterial({
      map: coalTexture,
      roughness: 1,
      roughnessMap: coalMaterialMap,
      metalness: 0,
      vertexColors: true,
      normalMap: coalNormalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      ior: 1.75,
      specularIntensity: 1,
      specularIntensityMap: coalMaterialMap,
      emissive: 0xffffff,
      emissiveMap: coalTexture,
      emissiveIntensity: 0.04,
    }),
    coalMaterialMap,
  );
  const coalReliefMaterial = enableCoalColorLift(
    new THREE.MeshPhysicalMaterial({
      map: coalTexture,
      roughness: 1,
      roughnessMap: coalMaterialMap,
      metalness: 0,
      vertexColors: true,
      normalMap: coalNormalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      ior: 1.75,
      specularIntensity: 1,
      specularIntensityMap: coalMaterialMap,
      emissive: 0xffffff,
      emissiveMap: coalTexture,
      emissiveIntensity: 0.04,
    }),
    coalMaterialMap,
  );
  const materials = [
    surfaceMaterial,
    subsoilMaterial,
    stoneMaterial,
    coalMaterial,
  ];
  const reliefMaterials = {
    [MATERIAL_STONE]: stoneReliefMaterial,
    [MATERIAL_COAL]: coalReliefMaterial,
  };
  const reliefMaterialMaps = {
    [MATERIAL_STONE]: stoneMaterialMap,
    [MATERIAL_COAL]: coalMaterialMap,
  };
  const group = new THREE.Group();
  const reliefGroup = new THREE.Group();
  const chunkMeshes = new Map();
  const reliefTiles = new Map();
  const reliefBuildQueue = [];
  const queuedReliefTiles = new Set();
  let reliefFocusX = 0;
  let reliefFocusZ = 5;
  let reliefCacheClock = 0;
  let reliefCachePinned = false;
  let reliefPreloading = false;
  let reliefEnabled = Boolean(initialReliefEnabled);
  let reliefDistance = clamp(
    Math.round(initialReliefDistance),
    MIN_RELIEF_DISTANCE,
    MAX_RELIEF_DISTANCE,
  );
  group.name = "wasteland-terrain";
  reliefGroup.name = "wasteland-relief-tiles";
  group.add(reliefGroup);

  function getChunkBounds(chunkX, chunkZ) {
    const minX = chunkX * chunkSize - halfSize;
    const minZ = chunkZ * chunkSize - halfSize;
    return {
      minX,
      maxX: Math.min(minX + chunkSize, halfSize),
      minZ,
      maxZ: Math.min(minZ + chunkSize, halfSize),
    };
  }

  function getDistanceSquaredToBounds(bounds, x, z) {
    const distanceX = Math.max(bounds.minX - x, 0, x - bounds.maxX);
    const distanceZ = Math.max(bounds.minZ - z, 0, z - bounds.maxZ);
    return distanceX * distanceX + distanceZ * distanceZ;
  }

  function getReliefTileBounds(tileX, tileZ) {
    const minX = tileX * RELIEF_TILE_SIZE - halfSize;
    const minZ = tileZ * RELIEF_TILE_SIZE - halfSize;
    return {
      minX,
      maxX: Math.min(minX + RELIEF_TILE_SIZE, halfSize),
      minZ,
      maxZ: Math.min(minZ + RELIEF_TILE_SIZE, halfSize),
    };
  }

  function rebuildChunk(chunkX, chunkZ) {
    if (
      chunkX < 0 ||
      chunkZ < 0 ||
      chunkX * chunkSize >= terrainSize ||
      chunkZ * chunkSize >= terrainSize
    ) {
      return;
    }

    const chunkStartX = chunkX * chunkSize;
    const chunkStartZ = chunkZ * chunkSize;
    const key = `${chunkX},${chunkZ}`;
    const existingChunk = chunkMeshes.get(key);
    const bounds = existingChunk ?? getChunkBounds(chunkX, chunkZ);
    const { geometry } = createChunkGeometry({
      columns,
      heights,
      blockTypes,
      terrainSize,
      chunkStartX,
      chunkStartZ,
      chunkSize,
      halfSize,
      seed,
      reliefMaterialMaps,
      enabledReliefMaterials: {},
      includeTerrain: true,
      includeRelief: false,
    });

    if (existingChunk) {
      existingChunk.terrain.geometry.dispose();
      existingChunk.terrain.geometry = geometry;
    } else {
      const terrainMesh = new THREE.Mesh(geometry, materials);
      terrainMesh.name = `terrain-chunk-${chunkX}-${chunkZ}`;
      terrainMesh.userData.isTerrainChunk = true;

      chunkMeshes.set(key, {
        terrain: terrainMesh,
        chunkX,
        chunkZ,
        ...bounds,
      });
      group.add(terrainMesh);
    }
  }

  function disposeReliefTile(tile) {
    if (!tile.meshes) return;
    Object.values(tile.meshes).forEach((mesh) => {
      mesh.geometry.dispose();
      reliefGroup.remove(mesh);
    });
    tile.meshes = null;
    tile.built = false;
  }

  function setReliefTileMeshVisibility(tile) {
    if (!tile.meshes) return;
    Object.values(tile.meshes).forEach((mesh) => {
      mesh.visible = reliefEnabled && tile.visible;
    });
  }

  function buildReliefTile(tile) {
    disposeReliefTile(tile);
    const { reliefGeometries } = createChunkGeometry({
      columns,
      heights,
      blockTypes,
      terrainSize,
      chunkStartX: tile.tileX * RELIEF_TILE_SIZE,
      chunkStartZ: tile.tileZ * RELIEF_TILE_SIZE,
      chunkSize: RELIEF_TILE_SIZE,
      halfSize,
      seed,
      reliefMaterialMaps,
      enabledReliefMaterials: Object.fromEntries(
        RELIEF_MATERIAL_INDICES.map((materialIndex) => [materialIndex, true]),
      ),
      includeTerrain: false,
      includeRelief: true,
    });

    const meshes = {};
    RELIEF_MATERIAL_INDICES.forEach((materialIndex) => {
      const profile = RELIEF_PROFILES[materialIndex];
      const reliefMesh = new THREE.Mesh(
        reliefGeometries[materialIndex],
        reliefMaterials[materialIndex],
      );
      reliefMesh.name =
        `${profile.name}-relief-tile-${tile.tileX}-${tile.tileZ}`;
      reliefMesh.userData.isTerrainRelief = true;
      reliefMesh.userData.materialIndex = materialIndex;
      reliefMesh.userData.isCoalRelief = materialIndex === MATERIAL_COAL;
      reliefMesh.userData.isStoneRelief = materialIndex === MATERIAL_STONE;
      reliefMesh.renderOrder = 1;
      reliefMesh.raycast = () => {};
      meshes[materialIndex] = reliefMesh;
    });

    tile.meshes = meshes;
    tile.built = true;
    tile.lastUsed = ++reliefCacheClock;
    setReliefTileMeshVisibility(tile);
    reliefGroup.add(...Object.values(meshes));
  }

  function trimReliefCache() {
    if (reliefCachePinned) return;
    const builtTiles = [...reliefTiles.values()].filter((tile) => tile.built);
    if (builtTiles.length <= MAX_CACHED_RELIEF_TILES) return;

    const evictionCandidates = builtTiles
      .filter((tile) => !tile.visible && !tile.prewarmed)
      .sort((left, right) => left.lastUsed - right.lastUsed);
    while (
      builtTiles.length > MAX_CACHED_RELIEF_TILES &&
      evictionCandidates.length > 0
    ) {
      disposeReliefTile(evictionCandidates.shift());
      builtTiles.pop();
    }
  }

  function refreshReliefTiles() {
    reliefBuildQueue.length = 0;
    queuedReliefTiles.clear();

    const buildCandidates = [];
    reliefTiles.forEach((tile) => {
      const distanceSquared = getDistanceSquaredToBounds(
        tile,
        reliefFocusX,
        reliefFocusZ,
      );
      const visibilityDistance =
        reliefDistance + (tile.visible ? RELIEF_VISIBILITY_HYSTERESIS : 0);
      tile.visible =
        reliefEnabled && distanceSquared <= visibilityDistance ** 2;
      tile.prewarmed =
        reliefEnabled &&
        distanceSquared <= (reliefDistance + RELIEF_PREWARM_MARGIN) ** 2;

      if (tile.prewarmed) tile.lastUsed = ++reliefCacheClock;
      setReliefTileMeshVisibility(tile);
      if (tile.prewarmed && !tile.built) {
        buildCandidates.push({ tile, distanceSquared });
      }
    });

    buildCandidates
      .sort((left, right) => left.distanceSquared - right.distanceSquared)
      .forEach(({ tile }) => {
        reliefBuildQueue.push(tile);
        queuedReliefTiles.add(tile.key);
      });
  }

  function buildNextReliefTile() {
    if (!reliefEnabled || reliefPreloading) return;
    while (reliefBuildQueue.length > 0) {
      const tile = reliefBuildQueue.shift();
      queuedReliefTiles.delete(tile.key);
      if (tile.built || !tile.prewarmed) continue;
      buildReliefTile(tile);
      trimReliefCache();
      break;
    }
  }

  function waitForReliefPreloadFrame() {
    return new Promise((resolve) => {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });
  }

  async function preloadRelief({
    tileFilter = () => true,
    onProgress,
    batchSize = 6,
    keepResident = true,
  } = {}) {
    const tilesToLoad = [...reliefTiles.values()].filter(tileFilter);
    const safeBatchSize = Math.max(1, Math.round(batchSize));
    let completed = 0;

    reliefPreloading = true;
    reliefCachePinned ||= keepResident;
    reliefBuildQueue.length = 0;
    queuedReliefTiles.clear();
    onProgress?.({ completed, total: tilesToLoad.length, ratio: 0 });

    try {
      for (const tile of tilesToLoad) {
        if (!tile.built) buildReliefTile(tile);
        completed += 1;

        const shouldYield =
          completed % safeBatchSize === 0 || completed === tilesToLoad.length;
        if (shouldYield) {
          onProgress?.({
            completed,
            total: tilesToLoad.length,
            ratio: tilesToLoad.length > 0 ? completed / tilesToLoad.length : 1,
          });
          await waitForReliefPreloadFrame();
        }
      }
    } finally {
      reliefPreloading = false;
      reliefBuildQueue.length = 0;
      queuedReliefTiles.clear();
      refreshReliefTiles();
    }

    return { completed, total: tilesToLoad.length };
  }

  async function warmReliefGpu({
    renderBatch,
    onProgress,
    batchSize = 12,
  } = {}) {
    if (typeof renderBatch !== "function") {
      throw new TypeError("renderBatch must be a function");
    }

    const meshesToWarm = reliefGroup.children.filter(
      (mesh) => (mesh.geometry.getAttribute("position")?.count ?? 0) > 0,
    );
    const safeBatchSize = Math.max(1, Math.round(batchSize));
    let completed = 0;

    reliefGroup.children.forEach((mesh) => {
      mesh.visible = false;
      mesh.frustumCulled = true;
    });
    onProgress?.({ completed, total: meshesToWarm.length, ratio: 0 });

    if (meshesToWarm.length === 0) {
      onProgress?.({ completed: 0, total: 0, ratio: 1 });
      reliefTiles.forEach((tile) => setReliefTileMeshVisibility(tile));
      return { completed: 0, total: 0 };
    }

    try {
      for (let start = 0; start < meshesToWarm.length; start += safeBatchSize) {
        const batch = meshesToWarm.slice(start, start + safeBatchSize);
        batch.forEach((mesh) => {
          mesh.visible = true;
          mesh.frustumCulled = false;
        });
        renderBatch();
        batch.forEach((mesh) => {
          mesh.visible = false;
          mesh.frustumCulled = true;
        });

        completed += batch.length;
        onProgress?.({
          completed,
          total: meshesToWarm.length,
          ratio: meshesToWarm.length > 0 ? completed / meshesToWarm.length : 1,
        });
        await waitForReliefPreloadFrame();
      }
    } finally {
      reliefGroup.children.forEach((mesh) => {
        mesh.frustumCulled = true;
      });
      reliefTiles.forEach((tile) => setReliefTileMeshVisibility(tile));
    }

    return { completed, total: meshesToWarm.length };
  }

  const chunksPerAxis = terrainSize / chunkSize;
  for (let chunkZ = 0; chunkZ < chunksPerAxis; chunkZ += 1) {
    for (let chunkX = 0; chunkX < chunksPerAxis; chunkX += 1) {
      rebuildChunk(chunkX, chunkZ);
    }
  }

  const reliefTilesPerAxis = Math.ceil(terrainSize / RELIEF_TILE_SIZE);
  for (let tileZ = 0; tileZ < reliefTilesPerAxis; tileZ += 1) {
    for (let tileX = 0; tileX < reliefTilesPerAxis; tileX += 1) {
      const key = `${tileX},${tileZ}`;
      reliefTiles.set(key, {
        key,
        tileX,
        tileZ,
        built: false,
        meshes: null,
        visible: false,
        prewarmed: false,
        lastUsed: 0,
        ...getReliefTileBounds(tileX, tileZ),
      });
    }
  }
  refreshReliefTiles();

  function worldToIndex(worldX, worldZ) {
    const x = Math.floor(worldX + halfSize);
    const z = Math.floor(worldZ + halfSize);
    if (x < 0 || z < 0 || x >= terrainSize || z >= terrainSize) return null;
    return { x, z, index: z * terrainSize + x };
  }

  function hasBlock(worldX, y, worldZ) {
    const location = worldToIndex(worldX, worldZ);
    const bit = y - TERRAIN_BOTTOM;
    if (!location || bit < 0 || bit >= 31) return false;
    return (columns[location.index] & (1 << bit)) !== 0;
  }

  function getBlockType(worldX, y, worldZ) {
    const location = worldToIndex(worldX, worldZ);
    const bit = y - TERRAIN_BOTTOM;
    if (
      !location ||
      bit < 0 ||
      bit >= BLOCK_LEVEL_COUNT ||
      (columns[location.index] & (1 << bit)) === 0
    ) {
      return null;
    }

    return blockTypes[location.index * BLOCK_LEVEL_COUNT + bit];
  }

  function getHeightAt(worldX, worldZ) {
    const location = worldToIndex(worldX, worldZ);
    if (!location) return null;

    for (let y = heights[location.index] - 1; y >= TERRAIN_BOTTOM; y -= 1) {
      const bit = y - TERRAIN_BOTTOM;
      if ((columns[location.index] & (1 << bit)) !== 0) return y + 1;
    }
    return TERRAIN_BOTTOM;
  }

  function getMaxHeightWithinRadius(worldX, worldZ, radius) {
    const sampleOffset = radius * 0.72;
    const samples = [
      [worldX, worldZ],
      [worldX - radius, worldZ],
      [worldX + radius, worldZ],
      [worldX, worldZ - radius],
      [worldX, worldZ + radius],
      [worldX - sampleOffset, worldZ - sampleOffset],
      [worldX + sampleOffset, worldZ - sampleOffset],
      [worldX - sampleOffset, worldZ + sampleOffset],
      [worldX + sampleOffset, worldZ + sampleOffset],
    ];

    let highest = TERRAIN_BOTTOM;
    for (const [sampleX, sampleZ] of samples) {
      const height = getHeightAt(sampleX, sampleZ);
      if (height === null) return null;
      highest = Math.max(highest, height);
    }
    return highest;
  }

  function getSuggestedSpawn() {
    const primaryCrater = landmarks.find((landmark) => landmark.primary);
    if (!primaryCrater) {
      return { x: 0, z: 5, lookAtX: 0, lookAtZ: 0 };
    }

    const x = Math.floor(primaryCrater.x) + 0.5;
    const z =
      Math.floor(primaryCrater.z + primaryCrater.radius * 0.94) + 0.5;
    return {
      x,
      z,
      lookAtX: primaryCrater.x,
      lookAtZ: primaryCrater.z,
    };
  }

  function rebuildAround(location) {
    const chunkX = Math.floor(location.x / chunkSize);
    const chunkZ = Math.floor(location.z / chunkSize);
    rebuildChunk(chunkX, chunkZ);

    const localX = location.x % chunkSize;
    const localZ = location.z % chunkSize;
    if (localX === 0) rebuildChunk(chunkX - 1, chunkZ);
    if (localX === chunkSize - 1) rebuildChunk(chunkX + 1, chunkZ);
    if (localZ === 0) rebuildChunk(chunkX, chunkZ - 1);
    if (localZ === chunkSize - 1) rebuildChunk(chunkX, chunkZ + 1);
    invalidateReliefAround(location);
  }

  function invalidateReliefTile(tileX, tileZ) {
    const key = `${tileX},${tileZ}`;
    const tile = reliefTiles.get(key);
    if (!tile) return;

    disposeReliefTile(tile);
    if (
      reliefEnabled &&
      tile.prewarmed &&
      !queuedReliefTiles.has(key)
    ) {
      reliefBuildQueue.unshift(tile);
      queuedReliefTiles.add(key);
    }
  }

  function invalidateReliefAround(location) {
    const tileX = Math.floor(location.x / RELIEF_TILE_SIZE);
    const tileZ = Math.floor(location.z / RELIEF_TILE_SIZE);
    const localX = location.x % RELIEF_TILE_SIZE;
    const localZ = location.z % RELIEF_TILE_SIZE;
    invalidateReliefTile(tileX, tileZ);
    if (localX === 0) invalidateReliefTile(tileX - 1, tileZ);
    if (localX === RELIEF_TILE_SIZE - 1) {
      invalidateReliefTile(tileX + 1, tileZ);
    }
    if (localZ === 0) invalidateReliefTile(tileX, tileZ - 1);
    if (localZ === RELIEF_TILE_SIZE - 1) {
      invalidateReliefTile(tileX, tileZ + 1);
    }
  }

  function removeBlock(worldX, y, worldZ) {
    const location = worldToIndex(worldX, worldZ);
    const bit = y - TERRAIN_BOTTOM;
    if (
      !location ||
      y <= TERRAIN_BOTTOM ||
      bit < 0 ||
      bit >= BLOCK_LEVEL_COUNT
    ) {
      return null;
    }

    const mask = 1 << bit;
    if ((columns[location.index] & mask) === 0) return null;
    const typeIndex = location.index * BLOCK_LEVEL_COUNT + bit;
    const type = blockTypes[typeIndex];
    columns[location.index] &= ~mask;
    blockTypes[typeIndex] = MATERIAL_SURFACE;

    if (heights[location.index] === y + 1) {
      let nextHeight = y;
      while (
        nextHeight > TERRAIN_BOTTOM &&
        (columns[location.index] & (1 << (nextHeight - 1 - TERRAIN_BOTTOM))) === 0
      ) {
        nextHeight -= 1;
      }
      heights[location.index] = nextHeight;
    }

    rebuildAround(location);
    return { type };
  }

  function addBlock(worldX, y, worldZ, type) {
    const location = worldToIndex(worldX, worldZ);
    const bit = y - TERRAIN_BOTTOM;
    if (
      !location ||
      bit < 0 ||
      bit >= BLOCK_LEVEL_COUNT ||
      !Number.isInteger(type) ||
      type < MATERIAL_SURFACE ||
      type > MATERIAL_COAL
    ) {
      return false;
    }

    const mask = 1 << bit;
    if ((columns[location.index] & mask) !== 0) return false;

    columns[location.index] |= mask;
    blockTypes[location.index * BLOCK_LEVEL_COUNT + bit] = type;
    heights[location.index] = Math.max(heights[location.index], y + 1);
    rebuildAround(location);
    return true;
  }

  function updateReliefVisibility(position) {
    const focusTravelSquared =
      (position.x - reliefFocusX) ** 2 + (position.z - reliefFocusZ) ** 2;
    if (focusTravelSquared >= 1) {
      reliefFocusX = position.x;
      reliefFocusZ = position.z;
      refreshReliefTiles();
    }
    buildNextReliefTile();
  }

  function setReliefSettings({ enabled, distance } = {}) {
    const nextEnabled =
      typeof enabled === "boolean" ? enabled : reliefEnabled;
    const nextDistance = clamp(
      Math.round(distance ?? reliefDistance),
      MIN_RELIEF_DISTANCE,
      MAX_RELIEF_DISTANCE,
    );
    if (
      nextEnabled === reliefEnabled &&
      nextDistance === reliefDistance
    ) {
      return false;
    }

    reliefEnabled = nextEnabled;
    reliefDistance = nextDistance;
    refreshReliefTiles();
    return true;
  }

  return {
    group,
    size: terrainSize,
    seed,
    landmarks,
    hasBlock,
    getBlockType,
    addBlock,
    removeBlock,
    getHeightAt,
    getMaxHeightWithinRadius,
    getSuggestedSpawn,
    preloadRelief,
    updateReliefVisibility,
    setReliefSettings,
    warmReliefGpu,
  };
}

export {
  BLOCK_TYPES,
  createTerrain,
  createTerrainLandmarks,
  generateTerrainColumn,
  getBlockMaterialIndex,
};
