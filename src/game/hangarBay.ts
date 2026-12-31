import * as THREE from 'three';
import type { ResolvedGraphicsQuality } from './graphics';

export interface HangarBayRig {
  group: THREE.Group;
  turntableGroup: THREE.Group;
  accentRingMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
  wallStripMats: THREE.MeshBasicMaterial[];
  volumetricGroup: THREE.Group;
  dustPoints: THREE.Points | null;
  spotLightKey: THREE.SpotLight | null;
  rimLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight | null;
  update: (dt: number, elapsed: number, yaw: number) => void;
  setAccentColor: (hex: number) => void;
  setQuality: (quality: ResolvedGraphicsQuality) => void;
  dispose: () => void;
}

let cachedFloorCanvases: { color: HTMLCanvasElement; rough: HTMLCanvasElement } | null = null;
let cachedWallCanvas: HTMLCanvasElement | null = null;
let cachedTurntableCanvas: HTMLCanvasElement | null = null;
let cachedHaloCanvas: HTMLCanvasElement | null = null;
let cachedDustCanvas: HTMLCanvasElement | null = null;

function createFloorTextures(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  if (!cachedFloorCanvases) {
    const size = 512;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const ctx = colorCanvas.getContext('2d')!;

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rctx = roughCanvas.getContext('2d')!;

    ctx.fillStyle = '#0c131f';
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#606060';
    rctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 420; i++) {
      const y = (i * 19) % size;
      const x = (i * 137) % size;
      const w = 40 + ((i * 53) % 120);
      const alpha = 0.025 + ((i * 7) % 10) * 0.004;
      ctx.fillStyle = i % 2 === 0 ? `rgba(180,205,230,${alpha})` : `rgba(4,8,14,${alpha * 2})`;
      ctx.fillRect(x, y, w, 1.5);
      rctx.fillStyle = i % 2 === 0 ? 'rgba(90,90,90,0.16)' : 'rgba(135,135,135,0.14)';
      rctx.fillRect(x, y, w, 2);
    }

    const step = size / 4;
    ctx.strokeStyle = 'rgba(2, 6, 12, 0.85)';
    ctx.lineWidth = 3;
    rctx.strokeStyle = '#d0d0d0';
    rctx.lineWidth = 4;
    for (let i = 0; i <= 4; i++) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();

      rctx.beginPath();
      rctx.moveTo(p, 0);
      rctx.lineTo(p, size);
      rctx.moveTo(0, p);
      rctx.lineTo(size, p);
      rctx.stroke();
    }

    ctx.strokeStyle = 'rgba(120, 155, 195, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.fillStyle = 'rgba(140, 175, 215, 0.2)';
    for (let gx = 0; gx < 4; gx++) {
      for (let gy = 0; gy < 4; gy++) {
        const x = gx * step + 4;
        const y = gy * step + 4;
        ctx.strokeRect(x, y, step - 8, step - 8);
        for (const [rx, ry] of [
          [x + 8, y + 8],
          [x + step - 16, y + 8],
          [x + 8, y + step - 16],
          [x + step - 16, y + step - 16],
        ]) {
          ctx.beginPath();
          ctx.arc(rx, ry, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    cachedFloorCanvases = { color: colorCanvas, rough: roughCanvas };
  }

  const map = new THREE.CanvasTexture(cachedFloorCanvases.color);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 5);
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(cachedFloorCanvases.rough);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(5, 5);

  return { map, roughnessMap };
}

function createWallTexture(): THREE.CanvasTexture {
  if (!cachedWallCanvas) {
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#0a111c');
    grad.addColorStop(0.55, '#121d2d');
    grad.addColorStop(1, '#080e17');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const panelW = w / 8;
    for (let i = 0; i < 8; i++) {
      const x = i * panelW;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(x + 2, 0, panelW - 4, h);

      ctx.strokeStyle = 'rgba(2, 6, 12, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(130, 165, 205, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 4, 8);
      ctx.lineTo(x + 4, h - 8);
      ctx.stroke();
    }

    for (const sy of [64, 152, 212]) {
      ctx.fillStyle = 'rgba(2, 5, 10, 0.8)';
      ctx.fillRect(0, sy, w, 4);
      ctx.fillStyle = 'rgba(120, 160, 205, 0.12)';
      ctx.fillRect(0, sy + 4, w, 1.5);
    }
    cachedWallCanvas = canvas;
  }

  const tex = new THREE.CanvasTexture(cachedWallCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTurntableTexture(): THREE.CanvasTexture {
  if (!cachedTurntableCanvas) {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const c = size / 2;

    const rad = ctx.createRadialGradient(c, c, 24, c, c, c);
    rad.addColorStop(0, '#182436');
    rad.addColorStop(0.55, '#101a28');
    rad.addColorStop(0.92, '#0b121e');
    rad.addColorStop(1, '#070c14');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(148, 178, 212, 0.24)';
    ctx.lineWidth = 2;
    for (const r of [95, 155, 208, 238]) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(4, 8, 14, 0.72)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * 95, c + Math.sin(a) * 95);
      ctx.lineTo(c + Math.cos(a) * 245, c + Math.sin(a) * 245);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(245, 185, 66, 0.52)';
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillRect(-16, -234, 32, 8);
      ctx.fillRect(-10, -220, 20, 4);
      ctx.restore();
    }
    cachedTurntableCanvas = canvas;
  }

  const tex = new THREE.CanvasTexture(cachedTurntableCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHaloTexture(): THREE.CanvasTexture {
  if (!cachedHaloCanvas) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const c = size / 2;
    const g = ctx.createRadialGradient(c, c, c * 0.22, c, c, c);
    g.addColorStop(0, 'rgba(255,255,255,0.0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.42)');
    g.addColorStop(0.76, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    cachedHaloCanvas = canvas;
  }
  return new THREE.CanvasTexture(cachedHaloCanvas);
}

function createVolumetricConeMaterial(colorHex: number, maxOpacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: maxOpacity },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float vertical = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.08, 1.0 - vUv.y);
        float topFade = smoothstep(0.0, 0.92, vUv.y);
        float edge = abs(dot(normalize(vNormal), normalize(vViewPos)));
        float softEdge = pow(edge, 1.65);
        float alpha = uOpacity * topFade * vertical * softEdge;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createDustTexture(): THREE.CanvasTexture {
  if (!cachedDustCanvas) {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(235, 244, 255, 0.9)');
    g.addColorStop(0.4, 'rgba(180, 210, 240, 0.35)');
    g.addColorStop(1, 'rgba(120, 160, 200, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    cachedDustCanvas = canvas;
  }
  return new THREE.CanvasTexture(cachedDustCanvas);
}

export function createHangarBay(initialQuality: ResolvedGraphicsQuality): HangarBayRig {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];

  const floorTex = createFloorTextures();
  textures.push(floorTex.map, floorTex.roughnessMap);
  const wallTex = createWallTexture();
  textures.push(wallTex);
  const turntableTex = createTurntableTexture();
  textures.push(turntableTex);
  const haloTex = createHaloTexture();
  textures.push(haloTex);

  // Main hangar floor deck
  const floorY = -1.04;
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(42, 34),
    new THREE.MeshStandardMaterial({
      map: floorTex.map,
      roughnessMap: floorTex.roughnessMap,
      metalness: 0.72,
      roughness: 0.42,
    })
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = floorY;
  group.add(floorMesh);

  // Outer fixed steel apron collar around the turntable
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x162131,
    metalness: 0.82,
    roughness: 0.36,
  });
  const outerCollar = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.65, 0.16, 48), collarMat);
  outerCollar.position.y = floorY + 0.08;
  group.add(outerCollar);

  // Rotating lit turntable platform
  const turntableGroup = new THREE.Group();
  turntableGroup.position.y = floorY + 0.17;
  const padDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(2.72, 2.86, 0.12, 48),
    new THREE.MeshStandardMaterial({
      map: turntableTex,
      metalness: 0.78,
      roughness: 0.32,
    })
  );
  turntableGroup.add(padDisc);

  const accentRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
  });
  const padRing = new THREE.Mesh(new THREE.TorusGeometry(2.74, 0.042, 10, 64), accentRingMat);
  padRing.rotation.x = Math.PI / 2;
  padRing.position.y = 0.062;
  turntableGroup.add(padRing);

  const innerAccentRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.72, 0.018, 6, 48),
    new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.34,
    })
  );
  innerAccentRing.rotation.x = Math.PI / 2;
  innerAccentRing.position.y = 0.064;
  turntableGroup.add(innerAccentRing);
  group.add(turntableGroup);

  // Soft floor light halo cast by the turntable rim
  const haloMat = new THREE.MeshBasicMaterial({
    map: haloTex,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const haloPlane = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 8.8), haloMat);
  haloPlane.rotation.x = -Math.PI / 2;
  haloPlane.position.y = floorY + 0.02;
  group.add(haloPlane);

  // Curved 3-bay metal hangar walls behind and flanking the platform
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    metalness: 0.68,
    roughness: 0.56,
  });
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x0d1522,
    metalness: 0.84,
    roughness: 0.38,
  });
  const wallStripMats: THREE.MeshBasicMaterial[] = [];

  const wallSegments = [
    { x: 0, z: -9.8, ry: 0, w: 18 },
    { x: -12.6, z: -5.4, ry: Math.PI * 0.24, w: 14 },
    { x: 12.6, z: -5.4, ry: -Math.PI * 0.24, w: 14 },
  ];

  for (const seg of wallSegments) {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(seg.x, floorY + 4.4, seg.z);
    wallGroup.rotation.y = seg.ry;

    const panel = new THREE.Mesh(new THREE.PlaneGeometry(seg.w, 9.2), wallMat);
    wallGroup.add(panel);

    // Structural vertical steel ribs
    const ribCount = seg.w > 15 ? 5 : 3;
    for (let i = 0; i < ribCount; i++) {
      const rx = -seg.w * 0.42 + (i / (ribCount - 1)) * (seg.w * 0.84);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.42, 9.2, 0.55), pillarMat);
      rib.position.set(rx, 0, 0.26);
      wallGroup.add(rib);
    }

    // Recessed horizontal light bars along bulkhead
    const topStripMat = new THREE.MeshBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.55,
    });
    wallStripMats.push(topStripMat);
    const topStrip = new THREE.Mesh(new THREE.BoxGeometry(seg.w * 0.86, 0.1, 0.08), topStripMat);
    topStrip.position.set(0, 2.55, 0.08);
    wallGroup.add(topStrip);

    const lowStripMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.36,
    });
    wallStripMats.push(lowStripMat);
    const lowStrip = new THREE.Mesh(new THREE.BoxGeometry(seg.w * 0.86, 0.07, 0.08), lowStripMat);
    lowStrip.position.set(0, -3.5, 0.08);
    wallGroup.add(lowStrip);

    group.add(wallGroup);
  }

  // Overhead steel gantry trusses framing the hangar bay ceiling
  for (const tz of [-5.2, -0.6, 4.0]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(24, 0.38, 0.45), pillarMat);
    beam.position.set(0, 5.2, tz);
    group.add(beam);
  }

  // Overhead spotlight fixture housings
  const fixtureCoords: Array<[number, number, number]> = [
    [0, 5.0, -0.6],
    [-3.8, 5.0, -1.6],
    [3.8, 5.0, -1.6],
  ];
  for (const [fx, fy, fz] of fixtureCoords) {
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.28, 12), pillarMat);
    housing.position.set(fx, fy, fz);
    group.add(housing);
    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.24, 12),
      new THREE.MeshBasicMaterial({ color: 0xf0f7ff })
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.set(fx, fy - 0.145, fz);
    group.add(lens);
  }

  // Soft volumetric spotlight cones (hidden on Low quality)
  const volumetricGroup = new THREE.Group();
  const centerCone = new THREE.Mesh(
    new THREE.ConeGeometry(3.4, 6.2, 28, 1, true),
    createVolumetricConeMaterial(0xddeeff, 0.075)
  );
  centerCone.position.set(0, 1.9, -0.4);
  volumetricGroup.add(centerCone);

  const leftCone = new THREE.Mesh(
    new THREE.ConeGeometry(2.4, 6.5, 22, 1, true),
    createVolumetricConeMaterial(0x7dd3fc, 0.05)
  );
  leftCone.position.set(-2.5, 2.0, -0.9);
  leftCone.rotation.z = -0.36;
  volumetricGroup.add(leftCone);

  const rightCone = new THREE.Mesh(
    new THREE.ConeGeometry(2.4, 6.5, 22, 1, true),
    createVolumetricConeMaterial(0xffedd5, 0.048)
  );
  rightCone.position.set(2.5, 2.0, -0.9);
  rightCone.rotation.z = 0.36;
  volumetricGroup.add(rightCone);
  group.add(volumetricGroup);

  // Floating subtle dust motes (hidden on Low quality)
  const dustCount = 100;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustBaseY = new Float32Array(dustCount);
  const dustSpeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 11;
    const by = -0.6 + Math.random() * 5.2;
    dustPositions[i * 3 + 1] = by;
    dustBaseY[i] = by;
    dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 7.5 - 1.0;
    dustSpeed[i] = 0.25 + Math.random() * 0.65;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustTex = createDustTexture();
  textures.push(dustTex);
  const dustMat = new THREE.PointsMaterial({
    map: dustTex,
    size: 0.14,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  group.add(dustPoints);

  // Balanced hangar lighting
  const hemi = new THREE.HemisphereLight(0xa3c9f5, 0x0b1220, 0.92);
  group.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.1);
  keyLight.position.set(4.5, 7.2, 5.5);
  group.add(keyLight);

  const spotLightKey = new THREE.SpotLight(0xeef6ff, 18, 20, Math.PI / 4.2, 0.72, 1.35);
  spotLightKey.position.set(0, 5.6, 0.4);
  spotLightKey.target.position.set(0, -0.4, 0);
  group.add(spotLightKey);
  group.add(spotLightKey.target);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.55);
  rimLight.position.set(-5.2, 3.2, -5.0);
  group.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.62);
  fillLight.position.set(-4.5, 1.5, 4.5);
  group.add(fillLight);

  let currentQuality: ResolvedGraphicsQuality = initialQuality;

  const applyQuality = (q: ResolvedGraphicsQuality) => {
    currentQuality = q;
    const isLow = q === 'low';
    volumetricGroup.visible = !isLow;
    if (dustPoints) {
      dustPoints.visible = !isLow;
      dustGeo.setDrawRange(0, q === 'high' ? dustCount : Math.floor(dustCount * 0.45));
    }
    spotLightKey.visible = !isLow;
    fillLight.visible = !isLow;
    haloMat.opacity = isLow ? 0.18 : 0.34;
    keyLight.intensity = isLow ? 2.45 : 2.1;
  };
  applyQuality(initialQuality);

  return {
    group,
    turntableGroup,
    accentRingMat,
    haloMat,
    wallStripMats,
    volumetricGroup,
    dustPoints,
    spotLightKey,
    rimLight,
    fillLight,
    update: (_dt, elapsed, yaw) => {
      turntableGroup.rotation.y = yaw * 0.35;
      if (currentQuality !== 'low' && dustPoints.visible) {
        const attr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
        const limit = currentQuality === 'high' ? dustCount : Math.floor(dustCount * 0.45);
        for (let i = 0; i < limit; i++) {
          const y = dustBaseY[i] + Math.sin(elapsed * dustSpeed[i] + i) * 0.18;
          attr.setY(i, y);
        }
        attr.needsUpdate = true;
      }
      // Gentle subtle breathing glow on turntable rim
      accentRingMat.opacity = 0.78 + Math.sin(elapsed * 2.2) * 0.1;
    },
    setAccentColor: (hex: number) => {
      accentRingMat.color.setHex(hex);
      haloMat.color.setHex(hex);
      rimLight.color.setHex(hex);
      if (wallStripMats[1]) wallStripMats[1].color.setHex(hex);
      if (wallStripMats[3]) wallStripMats[3].color.setHex(hex);
      if (wallStripMats[5]) wallStripMats[5].color.setHex(hex);
      const coneL = volumetricGroup.children[1] as THREE.Mesh | undefined;
      if (coneL && coneL.material instanceof THREE.ShaderMaterial) {
        coneL.material.uniforms.uColor.value.setHex(hex);
      }
    },
    setQuality: applyQuality,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
    },
  };
}
