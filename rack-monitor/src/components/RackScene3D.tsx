import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RackUnitId, TelemetrySnapshot } from '../types';

export type CameraPreset = 'front' | 'iso' | 'side' | 'back';

interface Props {
  snapshot: TelemetrySnapshot | null;
  selectedUnit: RackUnitId;
  onSelectUnit: (id: RackUnitId) => void;
  onDoubleClickUnit?: (id: RackUnitId) => void;
  showTraffic: boolean;
  serverPulledOut: boolean;
  cameraPreset: { preset: CameraPreset; seq: number };
}

const U = 0.48; // 1U height in world units
const RACK_W = 4.6;
const RACK_D = 2.6;
const RACK_BOTTOM = 0.2;
const RACK_UNITS = 9;
const RACK_TOP = RACK_BOTTOM + RACK_UNITS * U + 0.3;

function uY(u: number) {
  return RACK_BOTTOM + 0.15 + (u - 0.5) * U;
}

function makeSilkscreenTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  bgHex: string,
  portLabels: string[]
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  // Brushed metallic dark bezel
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle horizontal brushed lines
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < c.height; y += 3) {
    ctx.fillRect(0, y, c.width, 1);
  }

  // Left accent bar
  ctx.fillStyle = accentHex;
  ctx.fillRect(18, 18, 170, 10);

  // Brand + model text
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 28px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(title, 18, 66);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(subtitle, 18, 96);

  // Port labels along bottom
  if (portLabels.length > 0) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    const startX = 330;
    const stepX = 56;
    portLabels.forEach((lbl, i) => {
      ctx.fillText(lbl, startX + i * stepX, 114);
    });
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export const RackScene3D: React.FC<Props> = ({
  snapshot,
  selectedUnit,
  onSelectUnit,
  onDoubleClickUnit,
  showTraffic,
  serverPulledOut,
  cameraPreset
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<TelemetrySnapshot | null>(snapshot);
  const showTrafficRef = useRef<boolean>(showTraffic);
  const serverPulledRef = useRef<boolean>(serverPulledOut);
  const selectedRef = useRef<RackUnitId>(selectedUnit);
  const selectRef = useRef(onSelectUnit);
  const dblClickRef = useRef(onDoubleClickUnit);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  snapshotRef.current = snapshot;
  showTrafficRef.current = showTraffic;
  serverPulledRef.current = serverPulledOut;
  selectedRef.current = selectedUnit;
  selectRef.current = onSelectUnit;
  dblClickRef.current = onDoubleClickUnit;

  // Handle camera preset transitions
  useEffect(() => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const targetY = (RACK_BOTTOM + RACK_TOP) * 0.5;
    ctrl.target.set(0, targetY, 0);

    if (cameraPreset.preset === 'front') {
      cam.position.set(0, targetY + 0.1, 7.2);
    } else if (cameraPreset.preset === 'iso') {
      cam.position.set(4.4, targetY + 1.1, 6.4);
    } else if (cameraPreset.preset === 'side') {
      cam.position.set(-5.6, targetY + 0.4, 3.8);
    } else if (cameraPreset.preset === 'back') {
      cam.position.set(3.2, targetY + 0.9, -6.6);
    }
    ctrl.update();
  }, [cameraPreset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#060b16');
    scene.fog = new THREE.Fog('#060b16', 14, 30);

    const camera = new THREE.PerspectiveCamera(
      40,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    const centerY = (RACK_BOTTOM + RACK_TOP) * 0.5;
    camera.position.set(4.4, centerY + 1.1, 6.4);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, centerY, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.4;
    controls.maxDistance = 16;
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.update();
    controlsRef.current = controls;

    // Studio NOC Lighting
    scene.add(new THREE.HemisphereLight('#c7d2fe', '#0f172a', 0.85));

    const keyLight = new THREE.DirectionalLight('#f8fafc', 1.65);
    keyLight.position.set(5, 9, 7);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#38bdf8', 0.55);
    fillLight.position.set(-6, 4, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#f97316', 0.35);
    rimLight.position.set(0, 5, -7);
    scene.add(rimLight);

    // Datacenter reflective floor + subtle grid
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ color: '#070d1a', roughness: 0.72, metalness: 0.25 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(24, 24, '#1e293b', '#0f172a');
    grid.position.y = 0.005;
    scene.add(grid);

    // Materials
    const rackSteelMat = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.72, roughness: 0.35 });
    const rackRailMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.78, roughness: 0.28 });
    const screwMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.9, roughness: 0.2 });
    const portMetalMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.8, roughness: 0.3 });
    const portCavityMat = new THREE.MeshStandardMaterial({ color: '#020617', roughness: 0.9 });
    const dRingMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.7, roughness: 0.35 });

    const rackGroup = new THREE.Group();
    scene.add(rackGroup);

    // Build 19-inch 4-post steel rack frame
    const rackH = RACK_TOP - RACK_BOTTOM;
    const hw = RACK_W / 2;
    const hd = RACK_D / 2;

    // 4 vertical posts
    [
      [-hw, -hd],
      [hw, -hd],
      [-hw, hd],
      [hw, hd]
    ].forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, rackH, 0.16), rackSteelMat);
      post.position.set(px, centerY, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      rackGroup.add(post);
    });

    // Base plinth + feet
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(RACK_W + 0.36, 0.16, RACK_D + 0.36), rackSteelMat);
    plinth.position.set(0, RACK_BOTTOM - 0.08, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    rackGroup.add(plinth);

    // Top roof frame
    const roof = new THREE.Mesh(new THREE.BoxGeometry(RACK_W + 0.36, 0.14, RACK_D + 0.36), rackRailMat);
    roof.position.set(0, RACK_TOP + 0.07, 0);
    roof.castShadow = true;
    rackGroup.add(roof);

    // Side crossbars
    [-hw, hw].forEach((sx) => {
      [RACK_BOTTOM + 0.08, RACK_TOP - 0.06].forEach((sy) => {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, RACK_D), rackRailMat);
        bar.position.set(sx, sy, 0);
        rackGroup.add(bar);
      });
    });

    // Vertical Cable Management D-Rings on left & right front posts
    [-1, 1].forEach((side) => {
      [8, 6, 4, 2].forEach((u) => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.018, 8, 16), dRingMat);
        ring.position.set(side * (hw + 0.12), uY(u), hd + 0.06);
        ring.rotation.y = Math.PI / 2;
        rackGroup.add(ring);
      });
    });

    // Interactive unit registry & live LED registry
    const clickableMeshes: THREE.Object3D[] = [];
    const unitHighlights = new Map<RackUnitId, THREE.LineSegments>();
    const ledMaterials: {
      unit: RackUnitId;
      role: 'power' | 'lan' | 'dmz' | 'wan' | 'vm';
      mat: THREE.MeshStandardMaterial;
    }[] = [];

    function registerUnit(unitId: RackUnitId, group: THREE.Group, w: number, h: number, d: number, y: number, z: number) {
      group.userData.unitId = unitId;
      group.traverse((obj) => {
        obj.userData.unitId = unitId;
        if ((obj as THREE.Mesh).isMesh) {
          clickableMeshes.push(obj);
        }
      });

      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.06, h + 0.05, d + 0.06)),
        new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0 })
      );
      wire.position.set(0, y, z);
      rackGroup.add(wire);
      unitHighlights.set(unitId, wire);
    }

    function addRJ45Port(
      parent: THREE.Group,
      x: number,
      y: number,
      frontZ: number,
      unit: RackUnitId,
      role: 'power' | 'lan' | 'dmz' | 'wan' | 'vm'
    ) {
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.04), portMetalMat);
      shell.position.set(x, y, frontZ + 0.01);
      parent.add(shell);

      const cavity = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.10, 0.03), portCavityMat);
      cavity.position.set(x, y, frontZ + 0.022);
      parent.add(cavity);

      const ledMat = new THREE.MeshStandardMaterial({
        color: '#22c55e',
        emissive: '#22c55e',
        emissiveIntensity: 1.5
      });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), ledMat);
      led.position.set(x - 0.04, y + 0.095, frontZ + 0.02);
      parent.add(led);
      ledMaterials.push({ unit, role, mat: ledMat });
    }

    function addRackEars(parent: THREE.Group, w: number, h: number, y: number, frontZ: number) {
      [-1, 1].forEach((side) => {
        const ear = new THREE.Mesh(new THREE.BoxGeometry(0.18, h, 0.04), rackRailMat);
        ear.position.set(side * (w / 2 + 0.09), y, frontZ - 0.02);
        parent.add(ear);
        [-h * 0.3, h * 0.3].forEach((sy) => {
          const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 10), screwMat);
          screw.rotation.x = Math.PI / 2;
          screw.position.set(side * (w / 2 + 0.09), y + sy, frontZ + 0.01);
          parent.add(screw);
        });
      });
    }

    const frontFaceZ = hd - 0.08;

    // -------------------------------------------------------------------------
    // U9: Host PC LAN & WAN Patch Panel (enp6s0 + virbr0)
    // -------------------------------------------------------------------------
    {
      const g = new THREE.Group();
      const y = uY(9);
      const w = 4.24, h = U * 0.9, d = 1.65;
      const z = frontFaceZ - d / 2;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.65, roughness: 0.35 })
      );
      body.position.set(0, y, z);
      body.castShadow = true;
      g.add(body);

      const faceTex = makeSilkscreenTexture(
        'HOST LAN / WAN',
        'enp6s0 · virbr0 NAT',
        '#f59e0b',
        '#0f172a',
        ['LAN', 'WAN', 'TRK', 'MGMT']
      );
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.04, h - 0.04),
        new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.4, metalness: 0.2 })
      );
      face.position.set(0, y, frontFaceZ + 0.005);
      g.add(face);

      [-0.75, -0.51, -0.27, -0.03].forEach((px, i) => {
        addRJ45Port(g, px, y - 0.01, frontFaceZ, 'host-lan', i === 0 ? 'lan' : 'wan');
      });
      addRackEars(g, w, h, y, frontFaceZ);
      rackGroup.add(g);
      registerUnit('host-lan', g, w, h, d, y, z);
    }

    // -------------------------------------------------------------------------
    // U8: FortiGate 40F Desktop Appliance mounted on 1U Perforated Rack Shelf
    // -------------------------------------------------------------------------
    {
      const g = new THREE.Group();
      const y = uY(8);
      const shelf = new THREE.Mesh(
        new THREE.BoxGeometry(4.24, 0.05, 1.85),
        new THREE.MeshStandardMaterial({ color: '#18181b', metalness: 0.7, roughness: 0.4 })
      );
      shelf.position.set(0, y - U * 0.43, frontFaceZ - 0.92);
      g.add(shelf);
      addRackEars(g, 4.24, U * 0.85, y, frontFaceZ);

      // Authentic FortiGate 40F white/light-silver desktop enclosure
      const w = 3.25, h = U * 0.82, d = 1.78;
      const z = frontFaceZ - d / 2 + 0.02;
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.35, roughness: 0.28 })
      );
      chassis.position.set(0, y, z);
      chassis.castShadow = true;
      g.add(chassis);

      // Iconic Fortinet Red Stripe on top-front edge
      const redStripe = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.02, 0.14),
        new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35 })
      );
      redStripe.position.set(-0.92, y + h / 2 + 0.01, frontFaceZ - 0.16);
      g.add(redStripe);

      const fgtTex = makeSilkscreenTexture(
        'FortiGate 40F',
        'FGT-VM64-KVM',
        '#dc2626',
        '#18181b',
        ['WAN', 'A', '1', '2', '3', 'CON']
      );
      const fgtFace = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.04, h - 0.04),
        new THREE.MeshStandardMaterial({ map: fgtTex, roughness: 0.38, metalness: 0.15 })
      );
      fgtFace.position.set(0, y, frontFaceZ + 0.025);
      g.add(fgtFace);

      // Ports: WAN, A, 1 (LAN), 2 (DMZ), 3, CON
      const fgtPorts: { x: number; role: 'wan' | 'lan' | 'dmz' | 'power' }[] = [
        { x: -0.58, role: 'wan' },
        { x: -0.36, role: 'power' },
        { x: -0.14, role: 'lan' },
        { x: 0.08, role: 'dmz' },
        { x: 0.30, role: 'power' },
        { x: 0.56, role: 'power' }
      ];
      fgtPorts.forEach((p) => addRJ45Port(g, p.x, y - 0.01, frontFaceZ + 0.02, 'fgt-40f', p.role));

      rackGroup.add(g);
      registerUnit('fgt-40f', g, w, h, d, y, z);
    }

    // -------------------------------------------------------------------------
    // U7: 1U Horizontal Brush Cable Manager
    // -------------------------------------------------------------------------
    {
      const g = new THREE.Group();
      const y = uY(7);
      const w = 4.24, h = U * 0.86, d = 0.8;
      const z = frontFaceZ - d / 2;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.6, roughness: 0.5 })
      );
      body.position.set(0, y, z);
      g.add(body);

      // Brush strip slot
      const brush = new THREE.Mesh(
        new THREE.BoxGeometry(3.5, 0.16, 0.08),
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.95 })
      );
      brush.position.set(0, y, frontFaceZ);
      g.add(brush);

      addRackEars(g, w, h, y, frontFaceZ);
      rackGroup.add(g);
      registerUnit('cable-mgr', g, w, h, d, y, z);
    }

    // -------------------------------------------------------------------------
    // U6 & U5: FortiSwitch 108F — LAN (virbr-lan) & DMZ (virbr-dmz)
    // -------------------------------------------------------------------------
    function buildFortiSwitch(
      unitId: RackUnitId,
      uPos: number,
      subtitle: string,
      accent: string,
      role: 'lan' | 'dmz'
    ) {
      const g = new THREE.Group();
      const y = uY(uPos);
      const w = 4.24, h = U * 0.92, d = 1.95;
      const z = frontFaceZ - d / 2;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.72, roughness: 0.3 })
      );
      body.position.set(0, y, z);
      body.castShadow = true;
      g.add(body);

      const tex = makeSilkscreenTexture(
        'FortiSwitch 108F',
        subtitle,
        accent,
        '#0f172a',
        ['1', '2', '3', '4', '5', '6', '7', '8']
      );
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.04, h - 0.04),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.25 })
      );
      face.position.set(0, y, frontFaceZ + 0.005);
      g.add(face);

      // 8 RJ45 ports
      for (let i = 0; i < 8; i++) {
        addRJ45Port(g, -0.76 + i * 0.23, y - 0.01, frontFaceZ, unitId, role);
      }
      // 2 SFP fiber cages
      for (let s = 0; s < 2; s++) {
        const sfp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.05), screwMat);
        sfp.position.set(1.22 + s * 0.26, y - 0.01, frontFaceZ + 0.015);
        g.add(sfp);
      }

      addRackEars(g, w, h, y, frontFaceZ);
      rackGroup.add(g);
      registerUnit(unitId, g, w, h, d, y, z);
    }

    buildFortiSwitch('fsw-lan', 6, 'nse-lan · virbr-lan', '#0ea5e9', 'lan');
    buildFortiSwitch('fsw-dmz', 5, 'nse-dmz · virbr-dmz', '#8b5cf6', 'dmz');

    // -------------------------------------------------------------------------
    // U4-U3: Enterprise 2U KVM Compute Server (Dell PowerEdge R740 on Sliding Rails!)
    // -------------------------------------------------------------------------
    const kvmServerGroup = new THREE.Group();
    const kvmRailsGroup = new THREE.Group();
    rackGroup.add(kvmRailsGroup);
    {
      const g = kvmServerGroup;
      const y = (uY(4) + uY(3)) / 2;
      const w = 4.24, h = U * 1.9, d = 2.25;
      const z = frontFaceZ - d / 2;

      // Fixed inner telescoping rack slide rails (left & right)
      const railSteelMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.88, roughness: 0.24 });
      [-1, 1].forEach((side) => {
        const fixedRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, RACK_D - 0.1), railSteelMat);
        fixedRail.position.set(side * (w / 2 + 0.04), y, 0);
        kvmRailsGroup.add(fixedRail);

        // Moving inner rail attached to the server chassis
        const slideRail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, d + 0.4), screwMat);
        slideRail.position.set(side * (w / 2 + 0.025), y, z - 0.2);
        g.add(slideRail);
      });

      // Brushed gunmetal 2U chassis
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: '#181e29', metalness: 0.78, roughness: 0.3 })
      );
      body.position.set(0, y, z);
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      // High-res Rear I/O Backplane Silkscreen (Dell PowerEdge 2U Rear Panel)
      const rearBackZ = z - d / 2 - 0.006;
      const cRear = document.createElement('canvas');
      cRear.width = 1024;
      cRear.height = 220;
      const rctx = cRear.getContext('2d')!;
      rctx.fillStyle = '#0f172a';
      rctx.fillRect(0, 0, 1024, 220);
      // PCIe expansion riser grilles on top left/center
      rctx.fillStyle = '#1e293b';
      for (let slot = 0; slot < 3; slot++) {
        rctx.fillRect(28 + slot * 205, 18, 190, 52);
        rctx.strokeStyle = '#334155';
        rctx.lineWidth = 2;
        rctx.strokeRect(28 + slot * 205, 18, 190, 52);
      }
      rctx.fillStyle = '#94a3b8';
      rctx.font = 'bold 14px ui-monospace, monospace';
      rctx.fillText('PCIe Gen4 x16 (NIC)', 42, 48);
      rctx.fillText('PCIe Gen4 x8 (SFP+)', 248, 48);
      rctx.fillText('PCIe Gen4 x8 (HBA)', 454, 48);

      // Bottom I/O silkscreen labels
      rctx.fillStyle = '#cbd5e1';
      rctx.font = 'bold 13px ui-monospace, monospace';
      rctx.fillText('iDRAC', 48, 196);
      rctx.fillText('VGA', 122, 196);
      rctx.fillText('USB3', 194, 196);
      rctx.fillText('GbE 1-4 (enp6s0)', 295, 196);
      rctx.fillText('10GbE SFP+', 520, 196);
      rctx.fillText('PSU 1 (750W)', 708, 196);
      rctx.fillText('PSU 2 (750W)', 856, 196);

      const rearTex = new THREE.CanvasTexture(cRear);
      rearTex.colorSpace = THREE.SRGBColorSpace;
      rearTex.anisotropy = 8;
      const rearPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.04, h - 0.04),
        new THREE.MeshStandardMaterial({ map: rearTex, roughness: 0.4, metalness: 0.3 })
      );
      rearPlane.rotation.y = Math.PI;
      rearPlane.position.set(0, y, rearBackZ);
      g.add(rearPlane);

      // Physical 3D Rear Ports (facing -Z):
      // 1. iDRAC Dedicated RJ45 Management Port
      const idracShell = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.04), portMetalMat);
      idracShell.position.set(1.78, y - 0.14, rearBackZ - 0.01);
      g.add(idracShell);

      // 2. Blue VGA DE-15 Port + 2x Blue USB 3.0
      const vgaPort = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.11, 0.04),
        new THREE.MeshStandardMaterial({ color: '#1d4ed8', metalness: 0.5, roughness: 0.35 })
      );
      vgaPort.position.set(1.46, y - 0.14, rearBackZ - 0.01);
      g.add(vgaPort);

      [1.14, 1.0].forEach((ux) => {
        const u3 = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.06, 0.03), portMetalMat);
        u3.position.set(ux, y - 0.14, rearBackZ - 0.01);
        g.add(u3);
      });

      // 3. Quad-GbE RJ45 NICs (enp6s0 + enp5s0) with metallic shields + link LEDs
      for (let p = 0; p < 4; p++) {
        const rx = 0.62 - p * 0.21;
        const rPort = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.04), portMetalMat);
        rPort.position.set(rx, y - 0.14, rearBackZ - 0.01);
        g.add(rPort);
        const rCav = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.03), portCavityMat);
        rCav.position.set(rx, y - 0.14, rearBackZ - 0.022);
        g.add(rCav);
        const rLed = new THREE.Mesh(
          new THREE.SphereGeometry(0.015, 8, 8),
          new THREE.MeshStandardMaterial({
            color: p === 0 ? '#22c55e' : '#334155',
            emissive: p === 0 ? '#22c55e' : '#000000',
            emissiveIntensity: p === 0 ? 1.8 : 0
          })
        );
        rLed.position.set(rx + 0.04, y - 0.05, rearBackZ - 0.02);
        g.add(rLed);
      }

      // 4. Dual 10GbE SFP+ Fiber Cages
      [-0.36, -0.60].forEach((sx) => {
        const sfp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.05), screwMat);
        sfp.position.set(sx, y - 0.14, rearBackZ - 0.015);
        g.add(sfp);
        const sfpCav = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.03), portCavityMat);
        sfpCav.position.set(sx, y - 0.14, rearBackZ - 0.032);
        g.add(sfpCav);
      });

      // 5. Dual Redundant 750W Hot-Swap PSU Modules (with IEC C14 socket, amber latch, green LED)
      [-1.12, -1.68].forEach((px) => {
        const psu = new THREE.Mesh(
          new THREE.BoxGeometry(0.48, 0.44, 0.06),
          new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.72, roughness: 0.35 })
        );
        psu.position.set(px, y - 0.02, rearBackZ - 0.02);
        g.add(psu);
        // IEC C14 Power Socket
        const iec = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.04), portCavityMat);
        iec.position.set(px + 0.08, y + 0.05, rearBackZ - 0.04);
        g.add(iec);
        // Amber pull handle
        const psuHandle = new THREE.Mesh(
          new THREE.BoxGeometry(0.26, 0.04, 0.08),
          new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.35 })
        );
        psuHandle.position.set(px, y - 0.15, rearBackZ - 0.06);
        g.add(psuHandle);
        // Green PSU OK LED
        const psuLed = new THREE.Mesh(
          new THREE.SphereGeometry(0.02, 8, 8),
          new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 2.0 })
        );
        psuLed.position.set(px - 0.16, y + 0.13, rearBackZ - 0.055);
        g.add(psuLed);
      });

      // High-res 2U Front Bezel Canvas Texture (proper 2U aspect ratio, no stretching)
      const c2u = document.createElement('canvas');
      c2u.width = 1024;
      c2u.height = 220;
      const ctx2 = c2u.getContext('2d')!;
      ctx2.fillStyle = '#0c111d';
      ctx2.fillRect(0, 0, c2u.width, c2u.height);
      // Perforated metallic intake mesh background
      ctx2.fillStyle = '#161f30';
      for (let gx = 16; gx < 1008; gx += 10) {
        for (let gy = 14; gy < 206; gy += 10) {
          ctx2.beginPath();
          ctx2.arc(gx, gy, 2.2, 0, Math.PI * 2);
          ctx2.fill();
        }
      }
      // Subtle top brushed silver trim bar
      const trimGrad = ctx2.createLinearGradient(0, 0, 1024, 0);
      trimGrad.addColorStop(0, '#334155');
      trimGrad.addColorStop(0.5, '#64748b');
      trimGrad.addColorStop(1, '#334155');
      ctx2.fillStyle = trimGrad;
      ctx2.fillRect(0, 0, 1024, 8);
      ctx2.fillRect(0, 212, 1024, 8);

      // Right-side Enterprise LCD Diagnostics Panel
      ctx2.fillStyle = '#071a2b';
      ctx2.fillRect(720, 34, 240, 68);
      ctx2.strokeStyle = '#38bdf8';
      ctx2.lineWidth = 3;
      ctx2.strokeRect(720, 34, 240, 68);
      ctx2.fillStyle = '#38bdf8';
      ctx2.font = 'bold 20px ui-monospace, monospace';
      ctx2.fillText('GLACIER · KVM 2U', 734, 62);
      ctx2.fillStyle = '#34d399';
      ctx2.font = '600 17px ui-monospace, monospace';
      ctx2.fillText('LIBVIRT HYPERVISOR', 734, 88);

      // Model badge under LCD
      ctx2.fillStyle = '#94a3b8';
      ctx2.font = 'bold 16px ui-monospace, monospace';
      ctx2.fillText('POWEREDGE KVM-R740  |  16C  |  NVMe', 720, 134);

      const tex2u = new THREE.CanvasTexture(c2u);
      tex2u.colorSpace = THREE.SRGBColorSpace;
      tex2u.anisotropy = 8;

      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.04, h - 0.04),
        new THREE.MeshStandardMaterial({ map: tex2u, roughness: 0.35, metalness: 0.35 })
      );
      face.position.set(0, y, frontFaceZ + 0.006);
      g.add(face);

      // 8x Detailed Hot-Swap 2.5" NVMe Drive Caddies (2 rows x 4 cols on the left/center)
      const caddyBodyMat = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.65, roughness: 0.42 });
      const caddyLatchMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.88, roughness: 0.22 });
      const releaseBtnMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35, metalness: 0.1 });

      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          const bx = -1.62 + col * 0.68;
          const by = y + (row === 0 ? 0.19 : -0.19);

          // Drive caddy frame
          const caddy = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.31, 0.07), caddyBodyMat);
          caddy.position.set(bx, by, frontFaceZ + 0.025);
          caddy.castShadow = true;
          g.add(caddy);

          // Brushed silver handle strip across caddy
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.055, 0.04), caddyLatchMat);
          handle.position.set(bx - 0.04, by, frontFaceZ + 0.06);
          g.add(handle);

          // Red/amber hot-swap release latch button
          const btn = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.04), releaseBtnMat);
          btn.position.set(bx + 0.23, by, frontFaceZ + 0.058);
          g.add(btn);

          // Activity LED (green)
          const ledMat = new THREE.MeshStandardMaterial({
            color: '#10b981',
            emissive: '#10b981',
            emissiveIntensity: 1.5
          });
          const led = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.026, 0.02), ledMat);
          led.position.set(bx - 0.24, by + 0.09, frontFaceZ + 0.062);
          g.add(led);
          ledMaterials.push({ unit: 'kvm-compute', role: 'vm', mat: ledMat });
        }
      }

      // Front Right Power Button (illuminated green) + Blue UID Button + 2x USB 3.0 Ports
      const pwrLedMat = new THREE.MeshStandardMaterial({
        color: '#22c55e',
        emissive: '#22c55e',
        emissiveIntensity: 2.0
      });
      const pwrBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 16), pwrLedMat);
      pwrBtn.rotation.x = Math.PI / 2;
      pwrBtn.position.set(1.12, y - 0.24, frontFaceZ + 0.025);
      g.add(pwrBtn);

      const uidBtn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.036, 0.04, 14),
        new THREE.MeshStandardMaterial({ color: '#3b82f6', emissive: '#2563eb', emissiveIntensity: 1.8 })
      );
      uidBtn.rotation.x = Math.PI / 2;
      uidBtn.position.set(1.30, y - 0.24, frontFaceZ + 0.025);
      g.add(uidBtn);

      // 2x Blue USB 3.0 front ports
      [1.52, 1.70].forEach((ux) => {
        const usb = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.03), portMetalMat);
        usb.position.set(ux, y - 0.24, frontFaceZ + 0.02);
        g.add(usb);
        const tab = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.02, 0.035),
          new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.4 })
        );
        tab.position.set(ux, y - 0.24, frontFaceZ + 0.025);
        g.add(tab);
      });

      // Heavy-duty 2U Brushed Aluminum Rack Pull Handles on left & right ears
      [-1, 1].forEach((side) => {
        const hx = side * (w / 2 + 0.09);
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, h * 0.68, 12), caddyLatchMat);
        grip.position.set(hx, y, frontFaceZ + 0.14);
        g.add(grip);
        [-h * 0.34, h * 0.34].forEach((sy) => {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.16), caddyLatchMat);
          arm.position.set(hx, y + sy, frontFaceZ + 0.07);
          g.add(arm);
        });
      });

      addRackEars(g, w, h, y, frontFaceZ);
      rackGroup.add(g);
      registerUnit('kvm-compute', g, w, h, d, y, z);
    }

    // -------------------------------------------------------------------------
    // U2: 1U Cable Pass-Through Bezel ("Espelho organizador de cabos" above PDU)
    // -------------------------------------------------------------------------
    {
      const g = new THREE.Group();
      const y = uY(2);
      const w = 4.24, h = U * 0.85, d = 0.35;
      const z = frontFaceZ - d / 2;
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.72, roughness: 0.32 })
      );
      plate.position.set(0, y, z);
      g.add(plate);

      // 3 Rubber Grommet / Brush Pass-Through Windows
      [-1.15, 0, 1.15].forEach((gx) => {
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 0.22, 0.06),
          new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.65, roughness: 0.4 })
        );
        frame.position.set(gx, y, frontFaceZ + 0.01);
        g.add(frame);
        const brushSlot = new THREE.Mesh(
          new THREE.BoxGeometry(0.84, 0.14, 0.07),
          new THREE.MeshStandardMaterial({ color: '#020617', roughness: 0.95 })
        );
        brushSlot.position.set(gx, y, frontFaceZ + 0.015);
        g.add(brushSlot);
      });

      addRackEars(g, w, h, y, frontFaceZ);
      rackGroup.add(g);
    }

    // -------------------------------------------------------------------------
    // U1: 1U Rack Power Distribution Unit (PDU) with plugged power cords going into U2 pass-through
    // -------------------------------------------------------------------------
    {
      const g = new THREE.Group();
      const y = uY(1);
      const w = 4.24, h = U * 0.82, d = 0.9;
      const z = frontFaceZ - d / 2;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: '#18181b', metalness: 0.65, roughness: 0.4 })
      );
      body.position.set(0, y, z);
      g.add(body);

      // Glowing red rocker power switch
      const sw = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.16, 0.06),
        new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#dc2626', emissiveIntensity: 1.8 })
      );
      sw.position.set(1.7, y, frontFaceZ + 0.02);
      g.add(sw);

      // 6 AC outlets
      for (let i = 0; i < 6; i++) {
        const out = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.04), portCavityMat);
        out.position.set(-1.5 + i * 0.46, y, frontFaceZ + 0.015);
        g.add(out);
      }

      addRackEars(g, w, h, y, frontFaceZ);
      rackGroup.add(g);
      registerUnit('pdu', g, w, h, d, y, z);
    }

    // -------------------------------------------------------------------------
    // Realistic 3D Tubular Cat6 Patch Cables (THREE.TubeGeometry + Boots)
    // -------------------------------------------------------------------------
    interface AnimatedCable {
      curve: THREE.CatmullRomCurve3;
      pulse: THREE.Mesh;
      role: 'wan' | 'lan' | 'dmz';
      offset: number;
    }
    const animatedCables: AnimatedCable[] = [];

    // Realistic 3D RJ45 Connector + Snagless Ribbed Boot builder
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: '#e2e8f0',
      transparent: true,
      opacity: 0.72,
      roughness: 0.12,
      metalness: 0.05,
      transmission: 0.35
    });
    const goldPinMat = new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.92, roughness: 0.18 });

    function addRJ45Plug(pos: THREE.Vector3, colorHex: string, zDir = 1, parent: THREE.Object3D = rackGroup) {
      const plugGroup = new THREE.Group();
      plugGroup.position.copy(pos);

      // 1. Translucent polycarbonate RJ45 crystal body
      const crystal = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.085, 0.12), crystalMat);
      crystal.position.set(0, 0, zDir * 0.04);
      plugGroup.add(crystal);

      // 2. Gold contact pins strip inside crystal head
      const pins = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.014, 0.055), goldPinMat);
      pins.position.set(0, 0.032, zDir * 0.02);
      plugGroup.add(pins);

      // 3. Top locking clip latch angled slightly upward
      const clip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.018, 0.10), crystalMat);
      clip.position.set(0, 0.054, zDir * 0.065);
      clip.rotation.x = zDir * -0.22;
      plugGroup.add(clip);

      // 4. Molded snagless rubber boot + strain-relief collar
      const bootMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.42, metalness: 0.05 });
      const bootBody = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.078, 0.09), bootMat);
      bootBody.position.set(0, 0, zDir * 0.125);
      plugGroup.add(bootBody);

      // 3 tapered strain-relief ribs
      [0, 1, 2].forEach((r) => {
        const radius = 0.042 - r * 0.004;
        const rib = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.94, 0.022, 12), bootMat);
        rib.rotation.x = Math.PI / 2;
        rib.position.set(0, 0, zDir * (0.185 + r * 0.026));
        plugGroup.add(rib);
      });

      parent.add(plugGroup);
    }

    function addCat6Cable(
      points: [number, number, number][],
      colorHex: string,
      role: 'wan' | 'lan' | 'dmz',
      offset: number
    ) {
      const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const curve = new THREE.CatmullRomCurve3(vecs, false, 'catmullrom', 0.32);

      const cableMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.28,
        metalness: 0.1
      });
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 0.03, 14, false), cableMat);
      tube.castShadow = true;
      rackGroup.add(tube);

      // Photorealistic RJ45 plugs + ribbed boots at front-panel ends
      addRJ45Plug(vecs[0], colorHex, 1);
      if (vecs[vecs.length - 1].z > 0) {
        addRJ45Plug(vecs[vecs.length - 1], colorHex, 1);
      }

      // Glowing packet bead (only visible when real traffic pps > 0!)
      const pulse = new THREE.Mesh(
        new THREE.SphereGeometry(0.052, 12, 12),
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          emissive: colorHex,
          emissiveIntensity: 2.4
        })
      );
      pulse.visible = false;
      rackGroup.add(pulse);
      animatedCables.push({ curve, pulse, role, offset });
    }

    // =========================================================================
    // DYNAMIC ANIMATED REAR CABLING (Follows 2U Dell Server Drawer Smoothly!)
    // =========================================================================
    function addRearTrunkCable(
      points: [number, number, number][],
      colorHex: string,
      radius = 0.03,
      parent: THREE.Object3D = rackGroup
    ) {
      const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const curve = new THREE.CatmullRomCurve3(vecs, false, 'catmullrom', 0.25);
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 52, radius, 12, false),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.42, metalness: 0.1 })
      );
      parent.add(mesh);
      return { mesh, curve };
    }

    function addIecBoot(x: number, y: number, z: number, parent: THREE.Object3D = rackGroup) {
      const iecPlug = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.12, 0.14),
        new THREE.MeshStandardMaterial({ color: '#090d16', roughness: 0.55 })
      );
      iecPlug.position.set(x, y, z - 0.06);
      parent.add(iecPlug);
    }

    // Exact back Z coordinates of every chassis in the rack
    const rearRailZ = -hd + 0.14; // -1.16
    const u9BackZ = frontFaceZ - 1.65; // -0.43 (Host LAN/WAN)
    const u8BackZ = frontFaceZ - 1.78 + 0.02; // -0.54 (FortiGate 40F)
    const u6BackZ = frontFaceZ - 1.95; // -0.73 (FortiSwitch LAN)
    const u5BackZ = frontFaceZ - 1.95; // -0.73 (FortiSwitch DMZ)
    const kvmRearZ = frontFaceZ - 2.25; // -1.03 (Dell 2U KVM Server)
    const kvmY = (uY(4) + uY(3)) / 2;

    // Real 0U Vertical Rear PDU mounted on rear-left steel post
    const rearPduX = -hw + 0.22;
    const rearPduBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, rackH - 0.5, 0.18),
      new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.72, roughness: 0.35 })
    );
    rearPduBar.position.set(rearPduX, centerY, rearRailZ);
    rackGroup.add(rearPduBar);

    // 1. Rear RJ45 plugs, SFP+ transceivers & IEC boots parented DIRECTLY to kvmServerGroup
    addRJ45Plug(new THREE.Vector3(0.62, kvmY - 0.14, kvmRearZ), '#0ea5e9', -1, kvmServerGroup);
    addRJ45Plug(new THREE.Vector3(1.78, kvmY - 0.14, kvmRearZ), '#10b981', -1, kvmServerGroup);
    addIecBoot(-1.04, kvmY + 0.05, kvmRearZ, kvmServerGroup);
    addIecBoot(-1.60, kvmY + 0.05, kvmRearZ, kvmServerGroup);
    [-0.36, -0.60].forEach((sx, i) => {
      const lc = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.08, 0.14),
        new THREE.MeshStandardMaterial({ color: i === 0 ? '#06b6d4' : '#eab308', roughness: 0.35 })
      );
      lc.position.set(sx, kvmY - 0.14, kvmRearZ - 0.06);
      kvmServerGroup.add(lc);
    });

    // Dynamic cables registry: every cable anchored to the moving 2U Dell server flexes smoothly with slideZ!
    interface DynamicCable {
      mesh: THREE.Mesh;
      radius: number;
      segments: number;
      buildPoints: (slideZ: number) => THREE.Vector3[];
    }
    const dynamicServerCables: DynamicCable[] = [];

    function addDynamicServerCable(
      colorHex: string,
      radius: number,
      segments: number,
      buildPoints: (slideZ: number) => THREE.Vector3[]
    ) {
      const pts = buildPoints(0);
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.28);
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, segments, radius, 12, false),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.36, metalness: 0.1 })
      );
      mesh.castShadow = true;
      rackGroup.add(mesh);
      dynamicServerCables.push({ mesh, radius, segments, buildPoints });
      return mesh;
    }

    const fzFront = frontFaceZ + 0.02;

    // A. Host LAN (enp6s0) Blue Cat6: Glacier 2U Rear GbE1 -> Right Rail -> Front Host LAN Port (U9 Front!)
    addRJ45Plug(new THREE.Vector3(-0.75, uY(9) - 0.01, fzFront), '#0ea5e9', 1, rackGroup);
    addDynamicServerCable('#0ea5e9', 0.028, 68, (s) => {
      const backZ = kvmRearZ + s;
      // Slack loop unfolds smoothly as drawer slides forward
      const loopZ = Math.min(rearRailZ - 0.16, backZ - 0.26);
      const midZ = backZ - 0.22;
      return [
        new THREE.Vector3(0.62, kvmY - 0.14, midZ),
        new THREE.Vector3(0.95, kvmY - 0.14, loopZ),
        new THREE.Vector3(hw - 0.22, kvmY - 0.04, rearRailZ - 0.04),
        new THREE.Vector3(hw - 0.22, uY(9) - 0.01, rearRailZ - 0.04),
        new THREE.Vector3(hw + 0.12, uY(9) - 0.01, fzFront + 0.14),
        new THREE.Vector3(-0.75, uY(9) + 0.06, fzFront + 0.28),
        new THREE.Vector3(-0.75, uY(9) - 0.01, fzFront + 0.22)
      ];
    });

    // B. Green Console/iDRAC Cable: FortiGate 40F CON (U8 Front) -> U7 Brush Manager -> Rear Right Rail -> Glacier 2U iDRAC RJ45!
    addRJ45Plug(new THREE.Vector3(0.56, uY(8) - 0.01, fzFront + 0.02), '#10b981', 1, rackGroup);
    addDynamicServerCable('#10b981', 0.028, 68, (s) => {
      const backZ = kvmRearZ + s;
      const loopZ = Math.min(rearRailZ - 0.12, backZ - 0.26);
      return [
        new THREE.Vector3(0.56, uY(8) - 0.01, fzFront + 0.24),
        new THREE.Vector3(0.56, uY(7) + 0.02, fzFront + 0.18),
        new THREE.Vector3(1.15, uY(7), fzFront - 0.35),
        new THREE.Vector3(hw - 0.16, uY(7), rearRailZ - 0.04),
        new THREE.Vector3(hw - 0.16, kvmY - 0.14, rearRailZ - 0.06),
        new THREE.Vector3(1.86, kvmY - 0.14, loopZ),
        new THREE.Vector3(1.78, kvmY - 0.14, backZ - 0.22)
      ];
    });

    // C. 10GbE Fiber OM4 (Aqua): Glacier 2U Rear SFP+ 1 -> FortiSwitch LAN (U6 Front SFP1 via left channel!)
    addDynamicServerCable('#06b6d4', 0.022, 60, (s) => {
      const backZ = kvmRearZ + s;
      const loopZ = Math.min(rearRailZ - 0.14, backZ - 0.22);
      return [
        new THREE.Vector3(-0.36, kvmY - 0.14, backZ - 0.12),
        new THREE.Vector3(-0.55, kvmY - 0.14, loopZ),
        new THREE.Vector3(-1.35, kvmY + 0.12, rearRailZ - 0.08),
        new THREE.Vector3(-1.35, uY(6), rearRailZ - 0.05),
        new THREE.Vector3(-1.35, uY(6), u6BackZ)
      ];
    });

    // D. 10GbE Fiber OS2 (Yellow): Glacier 2U Rear SFP+ 2 -> FortiSwitch DMZ (U5)
    addDynamicServerCable('#eab308', 0.022, 60, (s) => {
      const backZ = kvmRearZ + s;
      const loopZ = Math.min(rearRailZ - 0.18, backZ - 0.24);
      return [
        new THREE.Vector3(-0.60, kvmY - 0.14, backZ - 0.12),
        new THREE.Vector3(-0.82, kvmY - 0.14, loopZ),
        new THREE.Vector3(-1.50, kvmY + 0.10, rearRailZ - 0.10),
        new THREE.Vector3(-1.50, uY(5), rearRailZ - 0.05),
        new THREE.Vector3(-1.50, uY(5), u5BackZ)
      ];
    });

    // E. Dual Redundant 750W PSU Power Cords (Black IEC C13): Glacier 2U PSUs -> 0U Vertical Rear PDU!
    [-1.04, -1.60].forEach((px, idx) => {
      addDynamicServerCable('#111827', 0.034, 48, (s) => {
        const backZ = kvmRearZ + s;
        const loopZ = Math.min(rearRailZ - 0.16 - idx * 0.04, backZ - 0.22);
        return [
          new THREE.Vector3(px, kvmY + 0.05, backZ - 0.12),
          new THREE.Vector3(px - 0.15, kvmY + 0.05, loopZ),
          new THREE.Vector3(rearPduX + 0.14, kvmY + 0.05 - idx * 0.1, rearRailZ - 0.06),
          new THREE.Vector3(rearPduX + 0.08, kvmY + 0.05 - idx * 0.12, rearRailZ)
        ];
      });
    });

    // Static Rear IEC Power Cords for upper fixed chassis (exact backZ -> 0U Vertical Rear PDU)
    [
      { y: uY(9), bz: u9BackZ },
      { y: uY(8), bz: u8BackZ },
      { y: uY(6), bz: u6BackZ },
      { y: uY(5), bz: u5BackZ }
    ].forEach(({ y: ty, bz }) => {
      const ix = -1.42;
      addIecBoot(ix, ty, bz, rackGroup);
      addRearTrunkCable(
        [
          [ix, ty, bz - 0.11],
          [ix, ty, rearRailZ - 0.04],
          [rearPduX + 0.08, ty, rearRailZ]
        ],
        '#111827',
        0.030,
        rackGroup
      );
    });

    // Front PDU Power Cords cleanly tucked up into U2 Cable Pass-Through Bezel ("espelho")
    [-1.5, -1.04, -0.58].forEach((ox) => {
      addRearTrunkCable(
        [
          [ox, uY(1), frontFaceZ + 0.05],
          [ox, uY(1), frontFaceZ + 0.20],
          [ox, uY(2), frontFaceZ + 0.16],
          [ox, uY(2), frontFaceZ - 0.12]
        ],
        '#18181b',
        0.030,
        rackGroup
      );
    });

    const fz = frontFaceZ + 0.02;
    // 1. WAN Short Patch Cord (Amber Cat6): Host Patch WAN (U9) -> FortiGate 40F WAN (U8)
    addCat6Cable(
      [
        [-0.51, uY(9) - 0.01, fz],
        [-0.51, uY(9) - 0.01, fz + 0.24],
        [-0.55, (uY(9) + uY(8)) * 0.5, fz + 0.32],
        [-0.58, uY(8) - 0.01, fz + 0.24],
        [-0.58, uY(8) - 0.01, fz + 0.02]
      ],
      '#f59e0b',
      'wan',
      0.0
    );

    // 2. LAN Structured Patch Cord (Sky Blue Cat6): FortiGate Port 1 (U8) -> 1U Brush Manager (U7) -> FortiSwitch LAN Port 1 (U6)
    addCat6Cable(
      [
        [-0.14, uY(8) - 0.01, fz + 0.02],
        [-0.14, uY(8) - 0.01, fz + 0.24],
        [-0.14, uY(7) + 0.03, fz + 0.18],
        [-0.45, uY(7), fz + 0.06],
        [-0.76, uY(7) - 0.04, fz + 0.18],
        [-0.76, uY(6) - 0.01, fz + 0.24],
        [-0.76, uY(6) - 0.01, fz]
      ],
      '#0ea5e9',
      'lan',
      0.33
    );

    // 3. DMZ Structured Patch Cord (Violet Cat6): FortiGate Port 2 (U8) -> 1U Brush Manager (U7) -> Left D-Ring -> FortiSwitch DMZ Port 1 (U5)
    addCat6Cable(
      [
        [0.08, uY(8) - 0.01, fz + 0.02],
        [0.08, uY(8) - 0.01, fz + 0.28],
        [0.08, uY(7) + 0.02, fz + 0.26],
        [-1.7, uY(7), fz + 0.22],
        [-(hw + 0.12), uY(7) - 0.06, fz + 0.16],
        [-(hw + 0.12), uY(5) + 0.05, fz + 0.16],
        [-1.2, uY(5) - 0.01, fz + 0.30],
        [-0.76, uY(5) - 0.01, fz + 0.24],
        [-0.76, uY(5) - 0.01, fz]
      ],
      '#8b5cf6',
      'dmz',
      0.66
    );

    // (Console cable #4 is now dynamically animated in dynamicServerCables above so it moves smoothly with the 2U drawer!)

    // Click raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const uid = hits[0].object.userData.unitId as RackUnitId | undefined;
        if (uid) selectRef.current(uid);
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const uid = hits[0].object.userData.unitId as RackUnitId | undefined;
        if (uid) {
          selectRef.current(uid);
          dblClickRef.current?.(uid);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

    // Resize observer
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Render loop
    let rafId = 0;
    let lastCableSlideZ = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      controls.update();

      // Smoothly slide the 2U Dell KVM server forward/back on its telescoping rails!
      const targetSlideZ = serverPulledRef.current ? 1.42 : 0;
      kvmServerGroup.position.z += (targetSlideZ - kvmServerGroup.position.z) * 0.1;

      // Dynamically flex & uncoil ALL 6 rear server cables in real time as the drawer slides!
      if (Math.abs(kvmServerGroup.position.z - lastCableSlideZ) > 0.002) {
        lastCableSlideZ = kvmServerGroup.position.z;
        dynamicServerCables.forEach((dc) => {
          const pts = dc.buildPoints(lastCableSlideZ);
          const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.28);
          const nextGeo = new THREE.TubeGeometry(curve, dc.segments, dc.radius, 12, false);
          dc.mesh.geometry.dispose();
          dc.mesh.geometry = nextGeo;
        });
      }

      const kvmWire = unitHighlights.get('kvm-compute');
      if (kvmWire) {
        kvmWire.position.z = frontFaceZ - 2.25 / 2 + kvmServerGroup.position.z;
      }

      // Update selection wireframe highlight
      unitHighlights.forEach((wire, id) => {
        (wire.material as THREE.LineBasicMaterial).opacity = id === selectedRef.current ? 0.9 : 0;
      });

      // Live telemetry-driven LEDs & cable pulse speed
      const snap = snapshotRef.current;
      const lanNet = snap?.libvirt.networks.find((n) => n.name === 'nse-lan');
      const dmzNet = snap?.libvirt.networks.find((n) => n.name === 'nse-dmz');
      const defNet = snap?.libvirt.networks.find((n) => n.name === 'default');
      const fgtVm = snap?.libvirt.vms.find((v) => /forti|fgt/i.test(v.name));
      const anyVmRunning = (snap?.libvirt.vms || []).some((v) => v.running);
      const physLan = snap?.interfaces.find((i) => i.kind === 'physical' && i.operstate === 'UP');
      const physSpeedBoost = physLan ? Math.min(2.2, (physLan.rxBps + physLan.txBps) / 500000) : 0;

      ledMaterials.forEach((entry, i) => {
        let active = true;
        let fault = false;
        let col = '#22c55e';
        if (entry.unit === 'fsw-lan') {
          active = Boolean(lanNet?.active);
          fault = Boolean(lanNet && !lanNet.active);
          col = fault ? '#ef4444' : '#0ea5e9';
        } else if (entry.unit === 'fsw-dmz') {
          active = Boolean(dmzNet?.active);
          fault = Boolean(dmzNet && !dmzNet.active);
          col = fault ? '#ef4444' : '#8b5cf6';
        } else if (entry.unit === 'fgt-40f') {
          active = Boolean(fgtVm?.running);
          fault = Boolean(fgtVm && !fgtVm.running);
          col = fault ? '#ef4444' : active ? '#22c55e' : '#f59e0b';
        } else if (entry.unit === 'kvm-compute') {
          active = anyVmRunning;
          col = active ? '#10b981' : '#334155';
        } else if (entry.unit === 'host-lan') {
          active = Boolean(defNet?.active || physLan);
          fault = Boolean(defNet && !defNet.active);
          col = fault ? '#ef4444' : entry.role === 'lan' ? '#22c55e' : '#f59e0b';
        }
        const blink = fault
          ? 0.4 + 1.8 * Math.abs(Math.sin(t * 9))
          : active
            ? 0.65 + 0.85 * Math.abs(Math.sin(t * (4 + (i % 4)) + i))
            : 0.15;
        entry.mat.color.set(col);
        entry.mat.emissive.set(col);
        entry.mat.emissiveIntensity = blink;
      });

      // Animate REAL traffic packets along 3D Cat6 tubes (driven by live /proc/net/dev pps!)
      const ifaceMap = new Map((snap?.interfaces || []).map((i) => [i.name, i]));
      const sumPps = (names: string[]) =>
        names.reduce((acc, n) => {
          const it = ifaceMap.get(n);
          return acc + (it ? it.rxPps + it.txPps : 0);
        }, 0);

      const vnetsByBridge = (br: string) =>
        (snap?.interfaces || []).filter((i) => i.master === br).map((i) => i.name);

      const wanPps = sumPps(['virbr0', ...vnetsByBridge('virbr0')]);
      const lanPps = sumPps(['virbr-lan', ...vnetsByBridge('virbr-lan')]);
      const dmzPps = sumPps(['virbr-dmz', ...vnetsByBridge('virbr-dmz')]);

      animatedCables.forEach((c) => {
        const pps = c.role === 'wan' ? wanPps : c.role === 'lan' ? lanPps : dmzPps;
        const hasRealTraffic = pps > 0;
        c.pulse.visible = showTrafficRef.current && hasRealTraffic;
        if (c.pulse.visible) {
          // Speed scales smoothly with real packets/sec
          const speed = Math.min(2.6, 0.35 + Math.log10(pps + 1) * 0.55);
          const u = (t * speed + c.offset) % 1;
          c.curve.getPointAt(u, c.pulse.position);
          const scale = Math.min(1.6, 0.85 + Math.log10(pps + 1) * 0.22);
          c.pulse.scale.setScalar(scale);
        }
      });

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="w-full h-full" />;
};
