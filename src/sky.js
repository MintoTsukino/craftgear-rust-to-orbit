import * as THREE from "three";

const vertexShader = /* glsl */ `
  varying vec3 vSkyDirection;

  void main() {
    vSkyDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uZenithColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uDustColor;
  uniform vec3 uCloudColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDirection;

  varying vec3 vSkyDirection;

  float hash31(vec3 point) {
    point = fract(point * 0.1031);
    point += dot(point, point.yzx + 33.33);
    return fract((point.x + point.y) * point.z);
  }

  float noise3(vec3 point) {
    vec3 cell = floor(point);
    vec3 local = fract(point);
    local = local * local * (3.0 - 2.0 * local);

    return mix(
      mix(
        mix(hash31(cell + vec3(0.0, 0.0, 0.0)), hash31(cell + vec3(1.0, 0.0, 0.0)), local.x),
        mix(hash31(cell + vec3(0.0, 1.0, 0.0)), hash31(cell + vec3(1.0, 1.0, 0.0)), local.x),
        local.y
      ),
      mix(
        mix(hash31(cell + vec3(0.0, 0.0, 1.0)), hash31(cell + vec3(1.0, 0.0, 1.0)), local.x),
        mix(hash31(cell + vec3(0.0, 1.0, 1.0)), hash31(cell + vec3(1.0, 1.0, 1.0)), local.x),
        local.y
      ),
      local.z
    );
  }

  float fbm(vec3 point) {
    float value = 0.0;
    float amplitude = 0.55;

    for (int octave = 0; octave < 5; octave++) {
      value += noise3(point) * amplitude;
      point = point * 2.03 + vec3(7.1, 3.8, 5.4);
      amplitude *= 0.48;
    }

    return value;
  }

  void main() {
    vec3 direction = normalize(vSkyDirection);
    float altitude = clamp(direction.y, -0.08, 1.0);
    float upperSky = smoothstep(0.03, 0.78, altitude);
    float midSky = smoothstep(-0.03, 0.34, altitude);

    vec3 skyColor = mix(uHorizonColor, uMidColor, midSky);
    skyColor = mix(skyColor, uZenithColor, upperSky);

    float horizonDust = exp(-abs(direction.y + 0.015) * 12.0);
    skyColor = mix(skyColor, uDustColor, horizonDust * 0.68);

    float overcast = smoothstep(0.04, 0.7, direction.y) * 0.2;
    skyColor = mix(skyColor, uCloudColor * 0.78, overcast);

    vec3 cloudDrift = vec3(uTime * 0.008, 0.0, uTime * 0.003);
    float cloudShape = fbm(direction * vec3(3.2, 5.0, 3.2) + cloudDrift);
    float cloudDetail = fbm(direction * vec3(8.0, 11.0, 8.0) - cloudDrift * 1.7);
    float cloudCoverage = smoothstep(0.39, 0.63, cloudShape * 0.78 + cloudDetail * 0.22);
    float cloudAltitude = smoothstep(-0.06, 0.12, direction.y) * (1.0 - smoothstep(0.88, 1.0, direction.y));
    float cloudMask = cloudCoverage * cloudAltitude;
    vec3 litCloud = mix(uCloudColor * 0.72, uCloudColor, cloudDetail);
    skyColor = mix(skyColor, litCloud, cloudMask * 0.93);

    float sunFacing = max(dot(direction, normalize(uSunDirection)), 0.0);
    float sunGlow = pow(sunFacing, 18.0) * 0.12;
    float mutedSun = pow(sunFacing, 420.0) * (1.0 - cloudMask * 0.88);
    skyColor += uSunColor * sunGlow;
    skyColor = mix(skyColor, uSunColor, mutedSun * 0.46);

    float sootVeil = smoothstep(0.35, 0.75, fbm(direction * 2.1 - cloudDrift * 0.35));
    sootVeil *= smoothstep(0.05, 0.5, direction.y) * 0.13;
    skyColor *= 1.0 - sootVeil;

    gl_FragColor = vec4(skyColor, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createProceduralSky() {
  const sunDirection = new THREE.Vector3(-0.38, 0.28, -0.88).normalize();
  const uniforms = {
    uTime: { value: 0 },
    uZenithColor: { value: new THREE.Color(0x1d1d20) },
    uMidColor: { value: new THREE.Color(0x403633) },
    uHorizonColor: { value: new THREE.Color(0x765447) },
    uDustColor: { value: new THREE.Color(0x8b5b43) },
    uCloudColor: { value: new THREE.Color(0x3b3432) },
    uSunColor: { value: new THREE.Color(0xe2a277) },
    uSunDirection: { value: sunDirection },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(90, 48, 32),
    material,
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;

  return {
    mesh,
    sunDirection,
    update(delta, camera) {
      uniforms.uTime.value += delta;
      mesh.position.copy(camera.position);
    },
  };
}

export { createProceduralSky };
