import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CustomRackDevice } from '../types';
import { CameraPreset } from './RackScene3D';

interface Props {
  devices: CustomRackDevice[];
  selectedId: string | null;
  pingStatus: Record<string, 'ok' | 'fail' | 'unknown'>;
  onSelectDevice: (dev: CustomRackDevice) => void;
  onDoubleClickDevice: (dev: CustomRackDevice) => void;
  cameraPreset: { preset: CameraPreset; seq: number };
}

const U = 0.48;
const RACK_W = 4.6;
const RACK_D = 2.6;
const RACK_BOTTOM = 0.2;
const RACK_UNITS = 9;
const RACK_TOP = RACK_BOTTOM + RACK_UNITS * U + 0.3;

function uY(u: number) {
  return RACK_BOTTOM + 0.15 + (u - 0.5) * U;
}

function makeDeviceFace(dev: CustomRackDevice, accent: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = dev.type === 'server2u' ? 220 : 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.fillStyle = accent;
  ctx.fillRect(18, 16, 180, 10);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px ui-monospace, monospace';
  ctx.fillText(dev.name.slice(0, 26), 18, 68);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 20px ui-monospace, monospace';
  ctx.fillText(`${dev.ip || 'Sem IP'}  ·  ${dev.sector || 'Geral'}  ·  U${dev.u}`, 18, 102);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export const ClientRack3D: React.FC<Props> = ({
  devices,
  selectedId,
  pingStatus,
  onSelectDevice,
  onDoubleClickDevice,
  cameraPreset
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef(onSelectDevice);
  const dblRef = useRef(onDoubleClickDevice);
  const selectedIdRef = useRef(selectedId);
  const pingRef = useRef(pingStatus);
  const camRef = useRef<THREE.PerspectiveCamera | null>(null);
  const ctrlRef = useRef<OrbitControls | null>(null);

  selectRef.current = onSelectDevice;
  dblRef.current = onDoubleClickDevice;
  selectedIdRef.current = selectedId;
  pingRef.current = pingStatus;

  useEffect(() => {
    const cam = camRef.current;
    const ctrl = ctrlRef.current;
    if (!cam || !ctrl) return;
    const cy = (RACK_BOTTOM + RACK_TOP) * 0.5;
    ctrl.target.set(0, cy, 0);
    if (cameraPreset.preset === 'front') cam.position.set(0, cy + 0.1, 7.2);
    else if (cameraPreset.preset === 'iso') cam.position.set(4.4, cy + 1.1, 6.4);
    else if (cameraPreset.preset === 'side') cam.position.set(-5.6, cy + 0.4, 3.8);
    else if (cameraPreset.preset === 'back') cam.position.set(3.2, cy + 0.9, -6.6);
    ctrl.update();
  }, [cameraPreset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#060b16');
    scene.fog = new THREE.Fog('#060b16', 14, 30);

    const cy = (RACK_BOTTOM + RACK_TOP) * 0.5;
    const camera = new THREE.PerspectiveCamera(
      40,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(4.4, cy + 1.1, 6.4);
    camRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, cy, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.5;
    controls.maxDistance = 16;
    controls.update();
    ctrlRef.current = controls;

    scene.add(new THREE.HemisphereLight('#c7d2fe', '#0f172a', 0.9));
    const key = new THREE.DirectionalLight('#f8fafc', 1.6);
    key.position.set(5, 9, 7);
    key.castShadow = true;
    scene.add(key);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ color: '#070d1a', roughness: 0.72, metalness: 0.2 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const grid = new THREE.GridHelper(24, 24, '#1e293b', '#0f172a');
    grid.position.y = 0.005;
    scene.add(grid);

    // 4-Post 19" Rack Frame
    const rackH = RACK_TOP - RACK_BOTTOM;
    const hw = RACK_W / 2;
    const hd = RACK_D / 2;
    const frontFaceZ = hd - 0.08;
    const steelMat = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.72, roughness: 0.35 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.78, roughness: 0.28 });

    [
      [-hw, -hd],
      [hw, -hd],
      [-hw, hd],
      [hw, hd]
    ].forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, rackH, 0.16), steelMat);
      post.position.set(px, cy, pz);
      scene.add(post);
    });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(RACK_W + 0.36, 0.16, RACK_D + 0.36), steelMat);
    plinth.position.set(0, RACK_BOTTOM - 0.08, 0);
    scene.add(plinth);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(RACK_W + 0.36, 0.14, RACK_D + 0.36), railMat);
    roof.position.set(0, RACK_TOP + 0.07, 0);
    scene.add(roof);

    // Render all user-configured physical devices in this client's rack
    const clickable: THREE.Object3D[] = [];
    const highlights = new Map<string, THREE.LineSegments>();
    const leds: { id: string; mat: THREE.MeshStandardMaterial }[] = [];

    const portMetal = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.8, roughness: 0.3 });
    const portCav = new THREE.MeshStandardMaterial({ color: '#020617', roughness: 0.9 });

    devices.forEach((dev) => {
      const is2U = dev.type === 'server2u';
      const y = is2U ? uY(dev.u) + U * 0.5 : uY(dev.u);
      const w = dev.type === 'fortigate' ? 3.4 : 4.24;
      const h = is2U ? U * 1.9 : U * 0.9;
      const d = is2U ? 2.2 : dev.type === 'pdu' ? 0.9 : 1.85;
      const z = frontFaceZ - d / 2;

      const bodyColor =
        dev.type === 'fortigate'
          ? '#e2e8f0'
          : dev.type === 'fortiswitch'
            ? '#334155'
            : dev.type === 'server2u'
              ? '#181e29'
              : '#1e293b';
      const accent =
        dev.type === 'fortigate'
          ? '#dc2626'
          : dev.type === 'fortiswitch'
            ? '#0ea5e9'
            : dev.type === 'server2u'
              ? '#10b981'
              : dev.type === 'pdu'
                ? '#ef4444'
                : '#f59e0b';

      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: bodyColor, metalness: 0.65, roughness: 0.32 })
      );
      body.position.set(0, y, z);
      g.add(body);

      const faceTex = makeDeviceFace(dev, accent, '#0f172a');
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 0.04, h - 0.04),
        new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.38, metalness: 0.2 })
      );
      face.position.set(0, y, frontFaceZ + 0.006);
      g.add(face);

      // Physical RJ45 ports on switches/firewalls/patchpanels
      if (dev.type === 'fortiswitch' || dev.type === 'fortigate' || dev.type === 'patchpanel') {
        const count = dev.type === 'fortigate' ? 5 : 8;
        for (let i = 0; i < count; i++) {
          const px = 0.05 + i * 0.22;
          const sh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.04), portMetal);
          sh.position.set(px, y - 0.02, frontFaceZ + 0.012);
          g.add(sh);
          const cv = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.03), portCav);
          cv.position.set(px, y - 0.02, frontFaceZ + 0.024);
          g.add(cv);
        }
      }

      // Live Ping Status LED on front right
      const ledMat = new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#f59e0b',
        emissiveIntensity: 1.6
      });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), ledMat);
      led.position.set(w / 2 - 0.16, y + h * 0.25, frontFaceZ + 0.03);
      g.add(led);
      leds.push({ id: dev.id, mat: ledMat });

      g.traverse((o) => {
        o.userData.dev = dev;
        if ((o as THREE.Mesh).isMesh) clickable.push(o);
      });
      scene.add(g);

      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.06, h + 0.05, d + 0.06)),
        new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0 })
      );
      wire.position.set(0, y, z);
      scene.add(wire);
      highlights.set(dev.id, wire);
    });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const getHit = (e: PointerEvent | MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickable, false);
      return hits.length > 0 ? (hits[0].object.userData.dev as CustomRackDevice) : null;
    };

    const onDown = (e: PointerEvent) => { downPos = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
      const d = getHit(e);
      if (d) selectRef.current(d);
    };
    const onDbl = (e: MouseEvent) => {
      const d = getHit(e);
      if (d) dblRef.current(d);
    };

    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('dblclick', onDbl);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, Math.max(1, container.clientHeight));
    });
    ro.observe(container);

    let raf = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      controls.update();

      highlights.forEach((wire, id) => {
        (wire.material as THREE.LineBasicMaterial).opacity = id === selectedIdRef.current ? 0.95 : 0;
      });
      leds.forEach((l) => {
        const st = pingRef.current[l.id] || 'unknown';
        const col = st === 'ok' ? '#22c55e' : st === 'fail' ? '#ef4444' : '#f59e0b';
        l.mat.color.set(col);
        l.mat.emissive.set(col);
        l.mat.emissiveIntensity = st === 'fail' ? 0.5 + 1.8 * Math.abs(Math.sin(t * 8)) : 1.4;
      });

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('dblclick', onDbl);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [devices]);

  return <div ref={mountRef} className="w-full h-full" />;
};
