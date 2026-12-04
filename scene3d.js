/**
 * LumaPatch 3D Scene Controller (Three.js)
 * Phone-proportioned portrait framing, non-interpenetrating transitions,
 * fixed patch marker depth-sorting, fixed UV optical lens & clip geometry,
 * and live 3D-to-2D anchor projection for callout arrows.
 */
(function (global) {
  'use strict';

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  }

  function createRoundedRectShape(width, height, radius) {
    const shape = new THREE.Shape();
    const x = -width / 2;
    const y = -height / 2;
    const r = Math.min(radius, width / 2, height / 2);

    shape.moveTo(x + r, y);
    shape.lineTo(x + width - r, y);
    shape.quadraticCurveTo(x + width, y, x + width, y + r);
    shape.lineTo(x + width, y + height - r);
    shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    shape.lineTo(x + r, y + height);
    shape.quadraticCurveTo(x, y + height, x, y + height - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    return shape;
  }

  function createRoundedRectPathShape(width, height, radius) {
    const path = new THREE.Path();
    const x = -width / 2;
    const y = -height / 2;
    const r = Math.min(radius, width / 2, height / 2);

    path.moveTo(x + r, y);
    path.lineTo(x + width - r, y);
    path.quadraticCurveTo(x + width, y, x + width, y + r);
    path.lineTo(x + width, y + height - r);
    path.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    path.lineTo(x + r, y + height);
    path.quadraticCurveTo(x, y + height, x, y + height - r);
    path.lineTo(x, y + r);
    path.quadraticCurveTo(x, y, x + r, y);
    return path;
  }

  function createRoundedRectBorderGeometry(outerW, outerH, outerR, innerW, innerH, innerR, depth, bevelSize) {
    const shape = createRoundedRectShape(outerW, outerH, outerR);
    const hole = createRoundedRectPathShape(innerW, innerH, innerR);
    shape.holes.push(hole);
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: bevelSize > 0,
      bevelSegments: 4,
      steps: 1,
      bevelSize: bevelSize,
      bevelThickness: bevelSize
    });
    geom.center();
    return geom;
  }

  function createExtrudedRoundedBox(width, height, depth, radius, bevelSize) {
    const shape = createRoundedRectShape(width, height, radius);
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: bevelSize > 0,
      bevelSegments: 4,
      steps: 1,
      bevelSize: bevelSize,
      bevelThickness: bevelSize
    });
    geom.center();
    return geom;
  }

  function drawSkinBackground(ctx, x, y, w, h, uvGlow) {
    const baseGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    if (uvGlow > 0.05) {
      const r1 = Math.round(lerp(233, 24, uvGlow));
      const g1 = Math.round(lerp(195, 178, uvGlow));
      const b1 = Math.round(lerp(174, 224, uvGlow));
      const r2 = Math.round(lerp(214, 12, uvGlow));
      const g2 = Math.round(lerp(168, 134, uvGlow));
      const b2 = Math.round(lerp(144, 192, uvGlow));
      baseGrad.addColorStop(0, `rgb(${r1},${g1},${b1})`);
      baseGrad.addColorStop(1, `rgb(${r2},${g2},${b2})`);
    } else {
      baseGrad.addColorStop(0, '#ECC5AE');
      baseGrad.addColorStop(0.5, '#E2B49A');
      baseGrad.addColorStop(1, '#D7A388');
    }
    ctx.fillStyle = baseGrad;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = uvGlow > 0.3 ? 'rgba(56, 225, 255, 0.07)' : 'rgba(155, 95, 70, 0.06)';
    for (let i = 0; i < 140; i++) {
      const px = x + ((i * 73) % w);
      const py = y + ((i * 137) % h);
      ctx.fillRect(px, py, 2, 2);
    }

    if (uvGlow > 0.02) {
      const rad = ctx.createRadialGradient(
        x + w * 0.5, y + h * 0.48, w * 0.05,
        x + w * 0.5, y + h * 0.48, w * 0.72
      );
      rad.addColorStop(0, `rgba(0, 238, 255, ${0.56 * uvGlow})`);
      rad.addColorStop(0.55, `rgba(56, 189, 248, ${0.34 * uvGlow})`);
      rad.addColorStop(1, `rgba(14, 116, 180, ${0.18 * uvGlow})`);
      ctx.fillStyle = rad;
      ctx.fillRect(x, y, w, h);
    }
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  class LumaScene3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.ready = typeof THREE !== 'undefined';
      this.progress = 0;
      this.time = 0;
      this.lastScreenKey = '';
      this.viewW = 390;
      this.viewH = 844;

      if (!this.ready) {
        this.initFallback();
        return;
      }

      this.initThree();
      this.buildPatch();
      this.buildUVDevice();
      this.buildPhone();
      this.resize();
    }

    initFallback() {
      this.ctx2d = this.canvas.getContext('2d');
      this.resize();
    }

    initThree() {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance'
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;

      this.scene = new THREE.Scene();

      this.camera = new THREE.PerspectiveCamera(36, 0.5, 0.1, 100);
      this.camera.position.set(0, 0, 9.0);

      const hemi = new THREE.HemisphereLight(0xffffff, 0xd8e8f8, 1.1);
      this.scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
      keyLight.position.set(4.5, 5.5, 6.5);
      this.scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.78);
      rimLight.position.set(-5.0, 2.5, -4.0);
      this.scene.add(rimLight);

      const fillLight = new THREE.DirectionalLight(0xffffff, 0.48);
      fillLight.position.set(0, -4, 3);
      this.scene.add(fillLight);

      this.uvLight = new THREE.PointLight(0x00e5ff, 0, 8, 1.6);
      this.uvLight.position.set(0.3, 1.8, 1.5);
      this.scene.add(this.uvLight);

      this.rootGroup = new THREE.Group();
      this.scene.add(this.rootGroup);
    }

    buildPatch() {
      this.patchGroup = new THREE.Group();

      // 1. Strato centrale sensibile: Idrogel quadrato arrotondato TA/QCMCS/OSA@CQD-Zn2+
      const gelCoreGeom = createExtrudedRoundedBox(1.38, 1.38, 0.09, 0.22, 0.02);
      this.patchRecessMat = new THREE.MeshPhysicalMaterial({
        color: 0x8fd6fb,
        roughness: 0.14,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        emissive: 0x18bfff,
        emissiveIntensity: 0.12
      });
      const gelCore = new THREE.Mesh(gelCoreGeom, this.patchRecessMat);
      gelCore.position.z = -0.01;
      gelCore.renderOrder = 3;
      this.patchGroup.add(gelCore);

      // Micro-particelle CQD luminescenti sospese nella matrice quadrata
      this.cqdMat = new THREE.MeshStandardMaterial({
        color: 0xe8f8ff,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        transparent: false,
        opacity: 1
      });
      const cqdCoords = [
        [-0.42, 0.32, -0.01], [-0.14, 0.44, 0.01], [0.28, 0.38, -0.01],
        [0.44, 0.10, 0.01], [0.36, -0.34, -0.01], [-0.04, -0.44, 0.01],
        [-0.42, -0.26, -0.01], [0.06, 0.05, 0.0], [-0.22, -0.06, 0.02],
        [0.20, -0.14, -0.02]
      ];
      cqdCoords.forEach(([cx, cy, cz]) => {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 14), this.cqdMat);
        dot.position.set(cx, cy, cz);
        dot.renderOrder = 1;
        this.patchGroup.add(dot);
      });

      // Anello sensore bio-ottico centrale
      this.patchSensorRingMat = new THREE.MeshStandardMaterial({
        color: 0x24466b,
        roughness: 0.3,
        metalness: 0.15,
        transparent: false,
        opacity: 1
      });
      const sensorRing = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.016, 14, 48), this.patchSensorRingMat);
      sensorRing.position.z = 0.032;
      sensorRing.renderOrder = 2;
      this.patchGroup.add(sensorRing);

      // 2. Strato assorbente periferico: cornice quadrata in cotone non tessuto e alginato
      // Lascia scoperta la finestra ottica quadrata centrale
      const cottonFrameGeom = createRoundedRectBorderGeometry(2.04, 2.04, 0.30, 1.36, 1.36, 0.20, 0.09, 0.022);
      this.patchBaseMat = new THREE.MeshStandardMaterial({
        color: 0xe6dac6,
        roughness: 0.88,
        metalness: 0.02,
        transparent: false,
        opacity: 1
      });
      const cottonFrameMesh = new THREE.Mesh(cottonFrameGeom, this.patchBaseMat);
      cottonFrameMesh.position.z = 0.04;
      cottonFrameMesh.renderOrder = 1;
      this.patchGroup.add(cottonFrameMesh);

      // Sottile bordino interno della cornice assorbente
      const innerRimGeom = createRoundedRectBorderGeometry(1.42, 1.42, 0.21, 1.34, 1.34, 0.19, 0.016, 0.005);
      this.patchRingTrimMat = new THREE.MeshStandardMaterial({
        color: 0xd2c2aa,
        roughness: 0.75,
        transparent: false,
        opacity: 1
      });
      const innerRim = new THREE.Mesh(innerRimGeom, this.patchRingTrimMat);
      innerRim.position.z = 0.092;
      innerRim.renderOrder = 2;
      this.patchGroup.add(innerRim);

      // 3. Strato esterno protettivo: Film quadrato trasparente flessibile in Poliuretano (PU)
      const filmGeom = createExtrudedRoundedBox(2.38, 2.38, 0.022, 0.35, 0.006);
      this.patchGelMat = new THREE.MeshPhysicalMaterial({
        color: 0xeaf6ff,
        roughness: 0.06,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        reflectivity: 0.95,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      });
      const filmMesh = new THREE.Mesh(filmGeom, this.patchGelMat);
      filmMesh.position.z = 0.145;
      filmMesh.renderOrder = 6;
      this.patchGroup.add(filmMesh);

      // Bordo visibile del film quadrato trasparente in poliuretano
      const filmRimGeom = createRoundedRectBorderGeometry(2.40, 2.40, 0.36, 2.34, 2.34, 0.34, 0.018, 0.004);
      this.patchFilmRimMat = new THREE.MeshStandardMaterial({
        color: 0xb7dcf7,
        roughness: 0.25,
        metalness: 0.05,
        transparent: true,
        opacity: 0.72,
        depthWrite: false
      });
      const filmRim = new THREE.Mesh(filmRimGeom, this.patchFilmRimMat);
      filmRim.position.z = 0.148;
      filmRim.renderOrder = 6;
      this.patchGroup.add(filmRim);

      // 4. 4 Marker grafici di precisione ai 4 angoli del cerotto quadrato
      // Renderizzati prima del film trasparente (renderOrder=2, depthWrite on) così non spariscono mai
      this.patchMarkerMat = new THREE.MeshStandardMaterial({
        color: 0x24466b,
        roughness: 0.3,
        metalness: 0.15,
        transparent: false,
        opacity: 1,
        emissive: 0x00d9ff,
        emissiveIntensity: 0
      });

      const mOff = 0.82;
      const markerPositions = [
        [-mOff, mOff],
        [mOff, mOff],
        [-mOff, -mOff],
        [mOff, -mOff]
      ];
      markerPositions.forEach(([mx, my]) => {
        const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.022, 24), this.patchMarkerMat);
        dot.rotation.x = Math.PI / 2;
        dot.position.set(mx, my, 0.105);
        dot.renderOrder = 2;
        this.patchGroup.add(dot);
      });

      // 3D Target Anchors for Callout Arrows
      this.patchAnchorBacking = new THREE.Object3D();
      this.patchAnchorBacking.position.set(-0.92, 0.92, 0.14); // Film trasparente PU + marker angolo
      this.patchGroup.add(this.patchAnchorBacking);

      this.patchAnchorGel = new THREE.Object3D();
      this.patchAnchorGel.position.set(-0.14, -0.14, 0.02); // Idrogel centrale CQD
      this.patchGroup.add(this.patchAnchorGel);

      this.patchAnchorMarker = new THREE.Object3D();
      this.patchAnchorMarker.position.set(0.76, -0.78, 0.08); // Anello assorbente in cotone-alginato
      this.patchGroup.add(this.patchAnchorMarker);

      this.rootGroup.add(this.patchGroup);
    }

    buildUVDevice() {
      this.uvDeviceGroup = new THREE.Group();

      // Solid matte dark-slate housing (opaque when visible so zero sorting artifacts)
      this.devBodyMat = new THREE.MeshStandardMaterial({
        color: 0x1f2b3a,
        roughness: 0.34,
        metalness: 0.42,
        transparent: false,
        opacity: 1
      });
      const accentMetalMat = new THREE.MeshStandardMaterial({
        color: 0xa9d2f2,
        roughness: 0.24,
        metalness: 0.72
      });
      const chamberDarkMat = new THREE.MeshStandardMaterial({
        color: 0x0a1018,
        roughness: 0.8,
        metalness: 0.1
      });
      const lensGlassMat = new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        roughness: 0.04,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.56,
        depthWrite: false
      });

      // Main housing block (width 1.18, height 0.74, depth 0.22 -> z spans -0.13..+0.13)
      const bodyGeom = createExtrudedRoundedBox(1.18, 0.74, 0.22, 0.14, 0.02);
      const bodyMesh = new THREE.Mesh(bodyGeom, this.devBodyMat);
      this.uvDeviceGroup.add(bodyMesh);

      // Seamless top clip bridge connecting body top (y=0.36) over to front jaw (z=+0.525)
      const clipTopGeom = createExtrudedRoundedBox(1.02, 0.18, 0.70, 0.08, 0.015);
      const clipTop = new THREE.Mesh(clipTopGeom, this.devBodyMat);
      clipTop.position.set(-0.04, 0.44, 0.22);
      this.uvDeviceGroup.add(clipTop);

      // Front clip jaw dropping cleanly down from clipTop (z=+0.475..+0.575)
      const clipFrontGeom = createExtrudedRoundedBox(0.94, 0.30, 0.08, 0.05, 0.01);
      const clipFront = new THREE.Mesh(clipFrontGeom, this.devBodyMat);
      clipFront.position.set(-0.04, 0.33, 0.525);
      this.uvDeviceGroup.add(clipFront);

      // === FIXED OPTICAL LENS BARREL (hollow open cylinder + recessed dark chamber + convex dome) ===
      const lx = 0.24;
      const ly = -0.10;

      // Open-ended outer barrel shell (no coplanar end-cap Z-fighting!)
      const barrelWall = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.26, 0.18, 40, 1, true),
        this.devBodyMat
      );
      barrelWall.rotation.x = Math.PI / 2;
      barrelWall.position.set(lx, ly, -0.17);
      this.uvDeviceGroup.add(barrelWall);

      // Recessed dark optical chamber backplate facing -Z
      const chamberFloor = new THREE.Mesh(
        new THREE.CircleGeometry(0.225, 36),
        chamberDarkMat
      );
      chamberFloor.rotation.y = Math.PI;
      chamberFloor.position.set(lx, ly, -0.135);
      this.uvDeviceGroup.add(chamberFloor);

      // Inner optical aperture ring
      const innerAperture = new THREE.Mesh(
        new THREE.RingGeometry(0.11, 0.16, 36),
        new THREE.MeshStandardMaterial({ color: 0x162230, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide })
      );
      innerAperture.position.set(lx, ly, -0.16);
      this.uvDeviceGroup.add(innerAperture);

      // Outer brushed blue-silver bezel ring at barrel rim (z=-0.26)
      const bezelRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.024, 16, 44),
        accentMetalMat
      );
      bezelRing.position.set(lx, ly, -0.26);
      this.uvDeviceGroup.add(bezelRing);

      // Convex multi-coated optical glass dome bulging gently toward -Z (apex at -0.275)
      const lensDomeGeom = new THREE.SphereGeometry(0.26, 32, 20, 0, Math.PI * 2, 0, 0.76);
      const lensGlass = new THREE.Mesh(lensDomeGeom, lensGlassMat);
      lensGlass.rotation.x = -Math.PI / 2;
      lensGlass.position.set(lx, ly, -0.015);
      lensGlass.renderOrder = 3;
      this.uvDeviceGroup.add(lensGlass);

      // Subtle lens reflection highlight dot
      const glint = new THREE.Mesh(
        new THREE.SphereGeometry(0.025, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xeff7ff, transparent: true, opacity: 0.72, depthWrite: false })
      );
      glint.position.set(lx - 0.07, ly + 0.07, -0.258);
      glint.renderOrder = 4;
      this.uvDeviceGroup.add(glint);

      // === UV LED DIFFUSER WINDOW ===
      const ux = -0.25;
      const uy = -0.04;

      // Internal UV diode dots
      this.uvDiodeMat = new THREE.MeshBasicMaterial({ color: 0x355c7d });
      [
        [ux - 0.08, uy + 0.09],
        [ux + 0.08, uy + 0.09],
        [ux - 0.08, uy - 0.09],
        [ux + 0.08, uy - 0.09]
      ].forEach(([dx, dy]) => {
        const diode = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 12), this.uvDiodeMat);
        diode.position.set(dx, dy, -0.145);
        diode.renderOrder = 1;
        this.uvDeviceGroup.add(diode);
      });

      this.uvWindowMat = new THREE.MeshPhysicalMaterial({
        color: 0xdceeff,
        roughness: 0.14,
        metalness: 0.0,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        emissive: 0x00e5ff,
        emissiveIntensity: 0.0
      });
      const uvWindowGeom = createExtrudedRoundedBox(0.42, 0.48, 0.08, 0.06, 0.012);
      const uvWindow = new THREE.Mesh(uvWindowGeom, this.uvWindowMat);
      uvWindow.position.set(ux, uy, -0.16);
      uvWindow.renderOrder = 3;
      this.uvDeviceGroup.add(uvWindow);

      // Side tactile UV button
      this.uvButtonMat = new THREE.MeshStandardMaterial({
        color: 0xa9d2f2,
        roughness: 0.28,
        metalness: 0.35,
        emissive: 0x00e5ff,
        emissiveIntensity: 0
      });
      this.uvButtonMesh = new THREE.Mesh(
        createExtrudedRoundedBox(0.11, 0.24, 0.14, 0.03, 0.008),
        this.uvButtonMat
      );
      this.uvButtonMesh.position.set(0.62, 0.12, 0.02);
      this.uvDeviceGroup.add(this.uvButtonMesh);

      // Volumetric UV Light Cone expanding outward along -Z
      const coneGeom = new THREE.ConeGeometry(1.30, 2.7, 36, 1, true);
      this.uvConeMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      this.uvConeMesh = new THREE.Mesh(coneGeom, this.uvConeMat);
      this.uvConeMesh.rotation.x = Math.PI / 2;
      this.uvConeMesh.position.set(ux, uy, -1.56);
      this.uvDeviceGroup.add(this.uvConeMesh);

      // Target Anchors for Callout Arrows & UV Button Pointer
      this.devAnchorClip = new THREE.Object3D();
      this.devAnchorClip.position.set(-0.04, 0.44, 0.22);
      this.uvDeviceGroup.add(this.devAnchorClip);

      this.devAnchorLens = new THREE.Object3D();
      this.devAnchorLens.position.set(-0.04, -0.06, -0.20); // Centro tra lente e diffusore UV-A
      this.uvDeviceGroup.add(this.devAnchorLens);

      this.devAnchorButton = new THREE.Object3D();
      this.devAnchorButton.position.set(0.66, 0.12, 0.02);
      this.uvDeviceGroup.add(this.devAnchorButton);

      this.rootGroup.add(this.uvDeviceGroup);
    }

    buildPhone() {
      this.phoneGroup = new THREE.Group();

      const frameGeom = createExtrudedRoundedBox(1.88, 3.82, 0.17, 0.28, 0.02);
      const frameMat = new THREE.MeshStandardMaterial({
        color: 0xd4dae2,
        roughness: 0.26,
        metalness: 0.82
      });
      const frameMesh = new THREE.Mesh(frameGeom, frameMat);
      this.phoneGroup.add(frameMesh);

      // Rear Frosted Glass (-Z)
      const backGlassGeom = createExtrudedRoundedBox(1.78, 3.72, 0.02, 0.24, 0.005);
      const backGlassMat = new THREE.MeshPhysicalMaterial({
        color: 0xf4f8fc,
        roughness: 0.28,
        metalness: 0.04,
        clearcoat: 0.7
      });
      const backGlass = new THREE.Mesh(backGlassGeom, backGlassMat);
      backGlass.position.z = -0.098;
      this.phoneGroup.add(backGlass);

      const backLogo = new THREE.Mesh(
        new THREE.RingGeometry(0.14, 0.18, 36),
        new THREE.MeshStandardMaterial({ color: 0xa9d2f2, roughness: 0.25, metalness: 0.5, side: THREE.DoubleSide })
      );
      backLogo.position.set(0, 0.08, -0.114);
      backLogo.rotation.y = Math.PI;
      this.phoneGroup.add(backLogo);

      // Rear Camera Island
      const islandGeom = createExtrudedRoundedBox(0.76, 0.82, 0.05, 0.16, 0.015);
      const islandMat = new THREE.MeshPhysicalMaterial({
        color: 0xeaf2fa,
        roughness: 0.18,
        metalness: 0.08,
        clearcoat: 0.9
      });
      const island = new THREE.Mesh(islandGeom, islandMat);
      island.position.set(0.42, 1.32, -0.115);
      this.phoneGroup.add(island);

      const camRingMat = new THREE.MeshStandardMaterial({ color: 0xb6bec8, roughness: 0.2, metalness: 0.9 });
      const camGlassMat = new THREE.MeshPhysicalMaterial({ color: 0x0e1828, roughness: 0.05, metalness: 0.2, clearcoat: 1.0 });

      [
        [0.54, 1.50],
        [0.54, 1.14]
      ].forEach(([cx, cy]) => {
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 28), camRingMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(cx, cy, -0.145);
        this.phoneGroup.add(ring);

        const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.055, 28), camGlassMat);
        glass.rotation.x = Math.PI / 2;
        glass.position.set(cx, cy, -0.148);
        this.phoneGroup.add(glass);
      });

      const flash = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.03, 20),
        new THREE.MeshStandardMaterial({ color: 0xfff5db, roughness: 0.3 })
      );
      flash.rotation.x = Math.PI / 2;
      flash.position.set(0.24, 1.44, -0.138);
      this.phoneGroup.add(flash);

      // Front Black Bezel (+Z)
      const bezelGeom = createExtrudedRoundedBox(1.80, 3.74, 0.02, 0.25, 0.004);
      const bezelMat = new THREE.MeshStandardMaterial({ color: 0x10141a, roughness: 0.18, metalness: 0.2 });
      const bezel = new THREE.Mesh(bezelGeom, bezelMat);
      bezel.position.z = 0.095;
      this.phoneGroup.add(bezel);

      // Dynamic OLED Screen CanvasTexture (+Z) - 2x supersampled for razor-sharp text
      this.screenScale = 2;
      this.screenW = 540;
      this.screenH = 1140;
      this.screenCanvas = document.createElement('canvas');
      this.screenCanvas.width = this.screenW * this.screenScale;
      this.screenCanvas.height = this.screenH * this.screenScale;
      this.screenCtx = this.screenCanvas.getContext('2d');

      this.screenTexture = new THREE.CanvasTexture(this.screenCanvas);
      this.screenTexture.encoding = THREE.sRGBEncoding;
      this.screenTexture.minFilter = THREE.LinearMipmapLinearFilter;
      this.screenTexture.magFilter = THREE.LinearFilter;
      if (this.renderer && this.renderer.capabilities) {
        this.screenTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      }

      const screenGeom = new THREE.PlaneGeometry(1.66, 3.58);
      this.screenMat = new THREE.MeshBasicMaterial({
        map: this.screenTexture,
        toneMapped: false
      });
      const screenMesh = new THREE.Mesh(screenGeom, this.screenMat);
      screenMesh.position.z = 0.112;
      this.phoneGroup.add(screenMesh);

      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
          this.lastScreenKey = '';
        });
      }

      const sideBtnMat = new THREE.MeshStandardMaterial({ color: 0xc2c8d2, roughness: 0.28, metalness: 0.85 });
      const powerBtn = new THREE.Mesh(createExtrudedRoundedBox(0.03, 0.36, 0.06, 0.01, 0.004), sideBtnMat);
      powerBtn.position.set(0.96, 0.45, 0);
      this.phoneGroup.add(powerBtn);

      const volUp = new THREE.Mesh(createExtrudedRoundedBox(0.03, 0.24, 0.06, 0.01, 0.004), sideBtnMat);
      volUp.position.set(-0.96, 0.65, 0);
      this.phoneGroup.add(volUp);

      const volDown = new THREE.Mesh(createExtrudedRoundedBox(0.03, 0.24, 0.06, 0.01, 0.004), sideBtnMat);
      volDown.position.set(-0.96, 0.32, 0);
      this.phoneGroup.add(volDown);

      this.rootGroup.add(this.phoneGroup);
      this.drawPhoneScreen(0, 0, 0, 0, 0);
    }

    drawPhoneScreen(power, guideStep, tiltDeg, zoomScale, uvGlow, shutterFlash = 0, checkAlpha = 0) {
      const ctx = this.screenCtx;
      const W = this.screenW || 540;
      const H = this.screenH || 1140;
      const S = this.screenScale || 1;
      const fontFamily = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

      const key = `${power.toFixed(2)}_${guideStep.toFixed(2)}_${tiltDeg.toFixed(1)}_${zoomScale.toFixed(2)}_${uvGlow.toFixed(2)}_${shutterFlash.toFixed(2)}_${checkAlpha.toFixed(2)}`;
      if (key === this.lastScreenKey) return;
      this.lastScreenKey = key;

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.screenCanvas.width, this.screenCanvas.height);
      ctx.scale(S, S);

      ctx.fillStyle = '#090b0e';
      ctx.fillRect(0, 0, W, H);

      if (power < 0.03) {
        const offGrad = ctx.createLinearGradient(0, 0, W, H);
        offGrad.addColorStop(0, '#141c26');
        offGrad.addColorStop(0.5, '#090d14');
        offGrad.addColorStop(1, '#101822');
        ctx.fillStyle = offGrad;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
        this.screenTexture.needsUpdate = true;
        return;
      }

      ctx.save();
      ctx.globalAlpha = power;

      ctx.fillStyle = '#0c1017';
      ctx.fillRect(0, 0, W, 178);

      drawRoundedRectPath(ctx, W / 2 - 74, 24, 148, 40, 20);
      ctx.fillStyle = '#000000';
      ctx.fill();

      // Top-left HEIC 24 badge (larger, high-contrast for 3D legibility)
      ctx.fillStyle = 'rgba(255,255,255,0.20)';
      drawRoundedRectPath(ctx, 22, 98, 138, 48, 24);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.34)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 24px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('HEIC 24', 91, 123);

      // Top-right UV status badge
      ctx.fillStyle = uvGlow > 0.2 ? 'rgba(14, 165, 233, 0.48)' : 'rgba(255,255,255,0.20)';
      drawRoundedRectPath(ctx, W - 170, 98, 148, 48, 24);
      ctx.fill();
      ctx.strokeStyle = uvGlow > 0.2 ? 'rgba(125, 211, 252, 0.85)' : 'rgba(255,255,255,0.34)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = uvGlow > 0.2 ? '#E0F2FE' : '#FFFFFF';
      ctx.fillText(uvGlow > 0.2 ? 'UV ON' : 'UV AUTO', W - 96, 123);
      ctx.textBaseline = 'alphabetic';

      const vfY = 178;
      const vfH = 740;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, vfY, W, vfH);
      ctx.clip();

      drawSkinBackground(ctx, 0, vfY, W, vfH, uvGlow);

      ctx.strokeStyle = uvGlow > 0.2 ? 'rgba(125, 211, 252, 0.28)' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.2;
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo((W / 3) * i, vfY);
        ctx.lineTo((W / 3) * i, vfY + vfH);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, vfY + (vfH / 3) * i);
        ctx.lineTo(W, vfY + (vfH / 3) * i);
        ctx.stroke();
      }

      // Centered Square Multilayer Patch inside Viewfinder (PU film + absorbent frame + CQD hydrogel)
      ctx.save();
      ctx.translate(W / 2, vfY + vfH / 2);
      ctx.rotate((tiltDeg * Math.PI) / 180);
      ctx.scale(zoomScale, zoomScale);

      const puSize = 278;
      // Subtle shadow
      drawRoundedRectPath(ctx, -puSize / 2 + 4, -puSize / 2 + 7, puSize, puSize, 40);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fill();

      // Transparent polyurethane outer square film
      drawRoundedRectPath(ctx, -puSize / 2, -puSize / 2, puSize, puSize, 40);
      ctx.fillStyle = uvGlow > 0.15 ? 'rgba(130, 226, 255, 0.25)' : 'rgba(235, 246, 255, 0.34)';
      ctx.fill();
      ctx.strokeStyle = uvGlow > 0.2 ? 'rgba(56, 225, 255, 0.78)' : 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Peripheral absorbent cotton-alginate square frame
      const absSize = 232;
      drawRoundedRectPath(ctx, -absSize / 2, -absSize / 2, absSize, absSize, 32);
      ctx.fillStyle = uvGlow > 0.15
        ? `rgb(${Math.round(lerp(232, 115, uvGlow))}, ${Math.round(lerp(220, 200, uvGlow))}, ${Math.round(lerp(200, 232, uvGlow))})`
        : '#E8DCC8';
      ctx.fill();

      // Central CQD Hydrogel square (fluoresces blue under UV-A 365 nm)
      const gelSize = 152;
      const gelGrad = ctx.createLinearGradient(-gelSize / 2, -gelSize / 2, gelSize / 2, gelSize / 2);
      if (uvGlow > 0.1) {
        gelGrad.addColorStop(0, `rgba(90, 245, 255, ${0.72 + 0.26 * uvGlow})`);
        gelGrad.addColorStop(1, `rgba(14, 165, 233, ${0.68 + 0.28 * uvGlow})`);
      } else {
        gelGrad.addColorStop(0, 'rgba(186, 230, 253, 0.88)');
        gelGrad.addColorStop(1, 'rgba(125, 211, 252, 0.90)');
      }
      drawRoundedRectPath(ctx, -gelSize / 2, -gelSize / 2, gelSize, gelSize, 22);
      ctx.fillStyle = gelGrad;
      ctx.fill();

      // Tiny glowing CQD dots inside hydrogel
      [[-32, -24], [28, -30], [-24, 32], [32, 22], [0, -42], [-42, 4]].forEach(([dx, dy]) => {
        ctx.beginPath();
        ctx.arc(dx, dy, 4, 0, Math.PI * 2);
        ctx.fillStyle = uvGlow > 0.15 ? '#E0FFFF' : 'rgba(255, 255, 255, 0.82)';
        ctx.fill();
      });

      // 4 Optical Markers on absorbent square corners
      const mOff = 92;
      [[-mOff, -mOff], [mOff, -mOff], [-mOff, mOff], [mOff, mOff]].forEach(([mx, my]) => {
        ctx.beginPath();
        ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = uvGlow > 0.2 ? '#E0FFFF' : (checkAlpha > 0.5 ? '#55B978' : '#24466B');
        ctx.fill();
      });

      if (Math.abs(tiltDeg) > 1.2 && checkAlpha < 0.2) {
        ctx.save();
        ctx.strokeStyle = '#F29B50';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 56, -Math.PI * 0.85, Math.PI * 0.15);
        ctx.stroke();
        ctx.fillStyle = '#F29B50';
        ctx.beginPath();
        ctx.moveTo(52, 28);
        ctx.lineTo(69, 10);
        ctx.lineTo(42, 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (checkAlpha > 0.05) {
        ctx.save();
        ctx.globalAlpha = checkAlpha;
        drawRoundedRectPath(ctx, -44, -44, 88, 88, 22);
        ctx.fillStyle = '#55B978';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-20, 2);
        ctx.lineTo(-4, 19);
        ctx.lineTo(24, -17);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();

      const brSize = 310;
      const bx = W / 2 - brSize / 2;
      const by = vfY + vfH / 2 - brSize / 2;
      const cornerLen = 36;
      ctx.strokeStyle = checkAlpha > 0.4 ? '#55B978' : (uvGlow > 0.2 ? '#38BDF8' : '#E5B94F');
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';

      const corners = [
        [bx, by, 1, 1],
        [bx + brSize, by, -1, 1],
        [bx, by + brSize, 1, -1],
        [bx + brSize, by + brSize, -1, -1]
      ];
      corners.forEach(([cx, cy, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(cx + sx * cornerLen, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + sy * cornerLen);
        ctx.stroke();
      });

      let hudText = 'Inquadra il cerotto';
      let hudBg = 'rgba(22, 48, 78, 0.95)';
      let hudKind = 'frame';
      if (guideStep >= 0.08 && guideStep < 0.36) {
        hudText = 'Ruota di 12° a destra';
        hudBg = 'rgba(217, 119, 36, 0.97)';
        hudKind = 'tilt';
      } else if (guideStep >= 0.36 && guideStep < 0.64) {
        hudText = 'Avvicinati · 10 cm';
        hudBg = 'rgba(217, 119, 36, 0.97)';
        hudKind = 'dist';
      } else if (guideStep >= 0.64 && guideStep < 0.82) {
        hudText = 'Luce non ottimale';
        hudBg = 'rgba(28, 56, 90, 0.97)';
        hudKind = 'light';
      } else if (checkAlpha > 0.2 && uvGlow < 0.15) {
        hudText = 'Scatto ottimale!';
        hudBg = 'rgba(46, 158, 91, 0.98)';
        hudKind = 'ok';
      } else if (uvGlow >= 0.15) {
        hudText = 'Fluorescenza UV Attiva';
        hudBg = 'rgba(3, 105, 161, 0.97)';
        hudKind = 'uv';
      }

      if (shutterFlash > 0.01) {
        ctx.fillStyle = `rgba(255, 255, 255, ${shutterFlash * 0.55})`;
        ctx.fillRect(0, vfY, W, vfH);
      }

      const pillW = 476;
      const pillH = 66;
      const pillX = W / 2 - pillW / 2;
      const pillY = vfY + 20;
      drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 33);
      ctx.fillStyle = hudBg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Crisp vector icon on left of HUD pill
      ctx.save();
      const iconX = pillX + 38;
      const iconY = pillY + pillH / 2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.fillStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (hudKind === 'tilt') {
        ctx.beginPath();
        ctx.arc(iconX, iconY, 10, -Math.PI * 0.8, Math.PI * 0.35);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(iconX + 8, iconY + 2);
        ctx.lineTo(iconX + 13, iconY + 8);
        ctx.lineTo(iconX + 4, iconY + 9);
        ctx.closePath();
        ctx.fill();
      } else if (hudKind === 'dist') {
        ctx.beginPath();
        ctx.moveTo(iconX - 11, iconY);
        ctx.lineTo(iconX + 11, iconY);
        ctx.moveTo(iconX - 6, iconY - 5);
        ctx.lineTo(iconX - 11, iconY);
        ctx.lineTo(iconX - 6, iconY + 5);
        ctx.moveTo(iconX + 6, iconY - 5);
        ctx.lineTo(iconX + 11, iconY);
        ctx.lineTo(iconX + 6, iconY + 5);
        ctx.stroke();
      } else if (hudKind === 'light') {
        ctx.beginPath();
        ctx.arc(iconX, iconY, 6, 0, Math.PI * 2);
        ctx.fill();
        for (let r = 0; r < 8; r++) {
          const ang = (r * Math.PI) / 4;
          ctx.beginPath();
          ctx.moveTo(iconX + Math.cos(ang) * 9, iconY + Math.sin(ang) * 9);
          ctx.lineTo(iconX + Math.cos(ang) * 13, iconY + Math.sin(ang) * 13);
          ctx.stroke();
        }
      } else if (hudKind === 'ok') {
        ctx.beginPath();
        ctx.moveTo(iconX - 9, iconY + 1);
        ctx.lineTo(iconX - 2, iconY + 8);
        ctx.lineTo(iconX + 10, iconY - 7);
        ctx.stroke();
      } else if (hudKind === 'uv') {
        ctx.beginPath();
        ctx.arc(iconX, iconY, 11, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(iconX, iconY, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#7DD3FC';
        ctx.fill();
      } else {
        ctx.strokeRect(iconX - 8, iconY - 8, 16, 16);
      }
      ctx.restore();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 28px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hudText, W / 2 + 14, pillY + pillH / 2 + 1);
      ctx.textBaseline = 'alphabetic';

      ctx.restore();

      ctx.fillStyle = '#0c1017';
      ctx.fillRect(0, vfY + vfH, W, H - (vfY + vfH));

      // Crisp, high-contrast bottom camera mode bar
      const modeY = vfY + vfH + 46;
      drawRoundedRectPath(ctx, W / 2 - 96, modeY - 21, 192, 42, 21);
      ctx.fillStyle = uvGlow > 0.2 ? 'rgba(56, 189, 248, 0.20)' : 'rgba(251, 191, 36, 0.16)';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 22px ${fontFamily}`;
      ctx.fillStyle = '#CBD5E1';
      ctx.fillText('FOTO', W / 2 - 178, modeY);
      ctx.fillText('SPAZIALE', W / 2 + 178, modeY);

      ctx.font = `700 24px ${fontFamily}`;
      ctx.fillStyle = uvGlow > 0.2 ? '#7DD3FC' : '#FCD34D';
      ctx.fillText(uvGlow > 0.2 ? 'ANALISI UV' : 'SCANSIONE', W / 2, modeY);
      ctx.textBaseline = 'alphabetic';

      const shY = vfY + vfH + 132;
      ctx.beginPath();
      ctx.arc(W / 2, shY, 44, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(W / 2, shY, shutterFlash > 0.1 ? 30 : 36, 0, Math.PI * 2);
      ctx.fillStyle = checkAlpha > 0.5 ? '#55B978' : '#ffffff';
      ctx.fill();

      ctx.restore();
      ctx.restore();
      this.screenTexture.needsUpdate = true;
    }

    setScrollProgress(p) {
      this.progress = clamp(p, 0, 1);
    }

    projectObjectToScreen(obj) {
      if (!this.ready || !obj) return null;
      const v = new THREE.Vector3();
      obj.getWorldPosition(v);
      v.project(this.camera);
      return {
        x: (v.x * 0.5 + 0.5) * this.viewW,
        y: (-v.y * 0.5 + 0.5) * this.viewH
      };
    }

    getProjectedAnchors() {
      if (!this.ready) return null;
      this.rootGroup.updateMatrixWorld(true);
      this.camera.updateMatrixWorld(true);
      return {
        patchBacking: this.patchGroup.visible ? this.projectObjectToScreen(this.patchAnchorBacking) : null,
        patchGel: this.patchGroup.visible ? this.projectObjectToScreen(this.patchAnchorGel) : null,
        patchMarker: this.patchGroup.visible ? this.projectObjectToScreen(this.patchAnchorMarker) : null,
        devClip: this.uvDeviceGroup.visible ? this.projectObjectToScreen(this.devAnchorClip) : null,
        devLens: this.uvDeviceGroup.visible ? this.projectObjectToScreen(this.devAnchorLens) : null,
        devButton: this.uvDeviceGroup.visible ? this.projectObjectToScreen(this.devAnchorButton) : null
      };
    }

    update(dt) {
      this.time += dt;
      const p = this.progress;

      if (!this.ready) {
        this.drawFallback(p);
        return;
      }

      const breathe = Math.sin(this.time * 1.4) * 0.025;
      const aspect = this.camera.aspect || 0.5;
      const portraitFactor = clamp((0.88 - aspect) / 0.42, 0, 1);

      // =====================================================
      // 1. CEROTTO QUADRATO (0.00 -> 0.175)
      //    Exits cleanly BEFORE UV device enters at 0.185 (zero interpenetration!)
      // =====================================================
      const patchExit = smoothstep(0.135, 0.175, p);
      const patchScale = lerp(0.92, 0.05, patchExit);
      const patchOpacity = 1 - smoothstep(0.145, 0.175, p);

      this.patchGroup.visible = patchOpacity > 0.01;
      this.patchGroup.scale.setScalar(patchScale);
      this.patchGroup.position.set(0, lerp(-0.14, -0.9, patchExit) + breathe * 0.4, 0);
      this.patchGroup.rotation.set(
        lerp(-0.22, -0.44, smoothstep(0, 0.15, p)) + Math.sin(this.time * 0.9) * 0.035,
        lerp(-0.28, 0.40, smoothstep(0, 0.15, p)),
        0.04
      );

      const isPatchFading = patchOpacity < 0.99;
      this.patchBaseMat.transparent = isPatchFading;
      this.patchRingTrimMat.transparent = isPatchFading;
      this.patchMarkerMat.transparent = isPatchFading;
      this.patchSensorRingMat.transparent = isPatchFading;
      this.cqdMat.transparent = isPatchFading;

      this.patchBaseMat.opacity = patchOpacity;
      this.patchRingTrimMat.opacity = patchOpacity;
      this.patchMarkerMat.opacity = patchOpacity;
      this.patchSensorRingMat.opacity = patchOpacity;
      this.cqdMat.opacity = patchOpacity;

      this.patchRecessMat.opacity = 0.72 * patchOpacity;
      this.patchGelMat.opacity = 0.34 * patchOpacity;
      this.patchFilmRimMat.opacity = 0.72 * patchOpacity;

      // =====================================================
      // 2. DISPOSITIVO UV & AGGANCIO SENZA COMPENETRAZIONE
      //    - Device standalone: 0.185 -> 0.28
      //    - Phase A (0.28 -> 0.34): Phone rises, Device lifts UP above top edge of phone
      //    - Phase B (0.34 -> 0.435): After step 03, Device glides straight down onto top edge and docks before step 04
      //    - Flip to front: 0.45 -> 0.57 (device stays firmly locked to phone!)
      // =====================================================
      const devAppear = smoothstep(0.185, 0.255, p);
      const phoneRise = smoothstep(0.275, 0.335, p);
      const devHoverClear = smoothstep(0.28, 0.34, p);
      const devClipDown = smoothstep(0.34, 0.435, p);
      const flipToFront = smoothstep(0.45, 0.57, p);
      const exitFade = smoothstep(0.96, 1.0, p);

      this.phoneGroup.visible = phoneRise > 0.01 && exitFade < 0.99;

      const assemblyRotY = lerp(Math.PI + 0.18, Math.PI * 2, flipToFront);
      const assemblyRotX = lerp(0.06, 0.0, flipToFront);

      const phoneScale = lerp(0.65, 1.0, easeOutCubic(phoneRise)) * (1 - exitFade * 0.18);
      const phoneY = lerp(-5.0, -0.14, easeOutCubic(phoneRise)) + lerp(0, 0.04, flipToFront);
      const phoneX = 0;

      this.phoneGroup.position.set(phoneX, phoneY, 0);
      this.phoneGroup.scale.setScalar(phoneScale);
      this.phoneGroup.rotation.set(assemblyRotX, assemblyRotY, 0);

      this.uvDeviceGroup.visible = devAppear > 0.01 && exitFade < 0.99;

      const isDevFading = exitFade > 0.01;
      this.devBodyMat.transparent = isDevFading;
      this.devBodyMat.opacity = 1 - exitFade;

      // Exact non-interpenetrating attachment point in phone local coordinates,
      // converted into rootGroup local space via phoneGroup.matrix (NOT matrixWorld,
      // so rootGroup.position.y is never double-applied!).
      // Phone top edge is y=+1.93; clipTop bottom sits flush at +1.93 when localAttachPos.y=+1.635.
      const localAttachPos = new THREE.Vector3(0.31, 1.635, -0.31);
      const localHoverPos = new THREE.Vector3(0.31, 2.34, -0.31);
      this.phoneGroup.updateMatrix();
      const attachedRootPos = localAttachPos.clone().applyMatrix4(this.phoneGroup.matrix);
      const hoverRootPos = localHoverPos.clone().applyMatrix4(this.phoneGroup.matrix);

      // Standalone pose centered cleanly in middle safe zone
      const standScale = lerp(0.18, 1.15, easeOutCubic(devAppear));
      const standPos = new THREE.Vector3(0, lerp(-0.35, -0.04, devAppear) + breathe * 0.35, 0);
      const standRotY = lerp(-0.65, Math.PI * 1.12, smoothstep(0.19, 0.28, p));
      const standRotX = 0.20;

      const attachedScale = 0.88 * phoneScale;

      let curPos;
      let curScale;
      if (p < 0.34) {
        const liftEase = easeOutCubic(devHoverClear);
        curPos = standPos.clone().lerp(hoverRootPos, liftEase);
        // Keep device safely clear above/in front of rising phone during transition
        curPos.y += Math.sin(devHoverClear * Math.PI) * 0.45;
        curPos.z += Math.sin(devHoverClear * Math.PI) * 0.22;
        curScale = lerp(standScale, attachedScale, liftEase);
        this.uvDeviceGroup.rotation.set(
          lerp(standRotX, assemblyRotX, liftEase),
          lerp(standRotY, assemblyRotY, liftEase),
          lerp(0.08, 0, liftEase)
        );
      } else {
        const dropEase = easeOutCubic(devClipDown);
        // Smooth straight top-down slide onto the top edge of the phone
        curPos = hoverRootPos.clone().lerp(attachedRootPos, dropEase);
        curScale = attachedScale;
        this.uvDeviceGroup.rotation.set(assemblyRotX, assemblyRotY, 0);
      }

      this.uvDeviceGroup.position.copy(curPos);
      this.uvDeviceGroup.scale.setScalar(curScale);

      // =====================================================
      // 3. SAFE PORTRAIT CAMERA FRAMING (NO HEADER/TELEMETRY OVERLAP!)
      // =====================================================
      const inDevice = smoothstep(0.16, 0.22, p) * (1 - smoothstep(0.27, 0.31, p));
      const inMount = smoothstep(0.28, 0.34, p) * (1 - smoothstep(0.43, 0.48, p));
      const inGuide = smoothstep(0.56, 0.62, p) * (1 - smoothstep(0.77, 0.82, p));
      const inUV = smoothstep(0.77, 0.83, p);
      const zoomOutEnd = smoothstep(0.95, 1.0, p);

      const baseCamZ = lerp(6.8, 9.3, portraitFactor);
      const mountCamZ = lerp(7.8, 11.5, portraitFactor);
      const phoneCamZ = lerp(6.4, 11.4, portraitFactor);
      const guideCamZ = lerp(6.6, 12.6, portraitFactor);

      let targetCamZ = baseCamZ;
      targetCamZ = lerp(targetCamZ, mountCamZ, inMount);
      targetCamZ = lerp(targetCamZ, phoneCamZ, smoothstep(0.45, 0.56, p));
      targetCamZ = lerp(targetCamZ, guideCamZ, inGuide);
      targetCamZ = lerp(targetCamZ, phoneCamZ, inUV);
      targetCamZ += zoomOutEnd * 1.4;

      // Vertical root offset keeps 3D graphics cleanly below top header and above bottom cards
      let rootY = lerp(0.04, 0.04, inDevice);
      rootY = lerp(rootY, -0.44, inMount);
      rootY = lerp(rootY, -0.04, smoothstep(0.45, 0.56, p));
      rootY = lerp(rootY, 0.26, inGuide);
      rootY = lerp(rootY, 0.08, inUV);

      this.rootGroup.position.y = rootY;
      this.camera.position.set(0, 0, targetCamZ);
      this.camera.lookAt(0, 0, 0);

      // =====================================================
      // 4. SCREEN POWER, GUIDED CAPTURE & UV LIGHT
      // =====================================================
      const screenPower = smoothstep(0.52, 0.57, p);
      const guideStep = clamp((p - 0.58) / 0.20, 0, 1);

      const tiltDeg = lerp(12, 0, smoothstep(0.59, 0.65, p));
      const vfZoom = lerp(0.74, 1.0, smoothstep(0.64, 0.70, p));
      const checkAlpha = smoothstep(0.71, 0.74, p) * (1 - smoothstep(0.78, 0.81, p));
      const flashDist = Math.abs(p - 0.765);
      const shutterFlash = flashDist < 0.025 ? Math.cos((flashDist / 0.025) * Math.PI * 0.5) : 0;

      const uvGlow = smoothstep(0.78, 0.84, p) * (1 - smoothstep(0.95, 1.0, p));

      const btnPress = smoothstep(0.76, 0.80, p);
      this.uvButtonMesh.position.x = lerp(0.62, 0.57, btnPress * (1 - smoothstep(0.83, 0.87, p)));
      this.uvButtonMat.emissiveIntensity = uvGlow * 1.8;

      this.uvWindowMat.emissiveIntensity = uvGlow * 2.4;
      this.uvDiodeMat.color.setHex(uvGlow > 0.15 ? 0x7dd3fc : 0x355c7d);
      this.uvConeMat.opacity = uvGlow * 0.24;
      this.uvLight.intensity = uvGlow * 3.0;

      this.drawPhoneScreen(
        screenPower,
        guideStep,
        tiltDeg,
        vfZoom,
        uvGlow,
        shutterFlash,
        checkAlpha
      );

      this.renderer.render(this.scene, this.camera);
    }

    drawFallback(p) {
      const ctx = this.ctx2d;
      if (!ctx) return;
      const w = this.canvas.width;
      const h = this.canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.fillStyle = '#24466B';
      ctx.font = '600 16px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Scena interattiva (${Math.round(p * 100)}%)`, 0, 0);
      ctx.restore();
    }

    resize() {
      const width = this.canvas.clientWidth || Math.min(window.innerWidth, 430);
      const height = this.canvas.clientHeight || window.innerHeight;
      this.viewW = width;
      this.viewH = height;
      if (!this.ready) {
        this.canvas.width = width;
        this.canvas.height = height;
        return;
      }
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height, false);
    }
  }

  global.LumaScene3D = LumaScene3D;
})(window);
