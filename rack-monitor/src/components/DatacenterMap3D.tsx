import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TelemetrySnapshot } from '../types';

export interface DatacenterRoom {
  id: string;
  name: string;
  hostUrl: string;
  local?: boolean;
}

interface Props {
  rooms: DatacenterRoom[];
  snapshot: TelemetrySnapshot | null;
  onEnterRoom: (room: DatacenterRoom) => void;
}

function makeRoomFloorLabel(name: string, sub: string, isOnline: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(11, 17, 32, 0.88)';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = isOnline ? '#10b981' : '#38bdf8';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, c.width - 8, c.height - 8);

  ctx.fillStyle = isOnline ? '#34d399' : '#38bdf8';
  ctx.font = 'bold 24px ui-monospace, monospace';
  ctx.fillText(isOnline ? '● ONLINE · CLIQUE PARA ENTRAR' : '○ HOST REMOTO · CLIQUE PARA ABRIR', 24, 46);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(name.slice(0, 26), 24, 98);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px ui-monospace, monospace';
  ctx.fillText(sub.slice(0, 34), 24, 138);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export const DatacenterMap3D: React.FC<Props> = ({ rooms, snapshot, onEnterRoom }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [hoveredRoom, setHoveredRoom] = useState<string | null>(null);
  const roomsRef = useRef(rooms);
  const onEnterRef = useRef(onEnterRoom);
  roomsRef.current = rooms;
  onEnterRef.current = onEnterRoom;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050a14');
    scene.fog = new THREE.Fog('#050a14', 22, 52);

    const camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      120
    );
    // Crisp high-angle isometric overview from above
    camera.position.set(11, 13, 13);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.5, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 6;
    controls.maxDistance = 32;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.update();

    // Datacenter ceiling lighting
    scene.add(new THREE.HemisphereLight('#bae6fd', '#0f172a', 0.9));
    const sun = new THREE.DirectionalLight('#f8fafc', 1.45);
    sun.position.set(10, 18, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    scene.add(sun);

    const rim = new THREE.DirectionalLight('#38bdf8', 0.55);
    rim.position.set(-12, 10, -10);
    scene.add(rim);

    // Raised datacenter floor + glowing grid
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: '#070d1b', roughness: 0.75, metalness: 0.2 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(44, 44, '#1e293b', '#0f172a');
    grid.position.y = 0.01;
    scene.add(grid);

    // Build 3D Server Rooms arranged in a clean datacenter hall grid
    const clickable: THREE.Object3D[] = [];
    const roomBorders = new Map<string, THREE.LineSegments>();
    const beacons: THREE.MeshStandardMaterial[] = [];

    const cols = Math.max(2, Math.ceil(Math.sqrt(rooms.length)));
    const spacingX = 7.4;
    const spacingZ = 6.8;

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.14,
      roughness: 0.1,
      metalness: 0.1
    });
    const wallBaseMat = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.7, roughness: 0.35 });
    const miniRackMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.75, roughness: 0.3 });

    const roomCenters: THREE.Vector3[] = [];

    rooms.forEach((room, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const totalCols = Math.min(cols, rooms.length);
      const totalRows = Math.ceil(rooms.length / cols);
      const rx = (col - (totalCols - 1) / 2) * spacingX;
      const rz = (row - (totalRows - 1) / 2) * spacingZ;
      roomCenters.push(new THREE.Vector3(rx, 0.08, rz));

      const g = new THREE.Group();
      g.position.set(rx, 0, rz);
      scene.add(g);

      const rw = 5.4, rd = 4.6, rh = 2.4;

      // Raised room floor slab
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(rw, 0.16, rd),
        new THREE.MeshStandardMaterial({
          color: room.local ? '#0f1e36' : '#111827',
          roughness: 0.5,
          metalness: 0.3
        })
      );
      slab.position.y = 0.08;
      slab.receiveShadow = true;
      slab.castShadow = true;
      g.add(slab);

      // Low perimeter metallic walls + transparent datacenter glass panels
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, 0.12), wallBaseMat);
      backWall.position.set(0, rh / 2 + 0.16, -rd / 2 + 0.06);
      backWall.castShadow = true;
      g.add(backWall);

      const leftGlass = new THREE.Mesh(new THREE.BoxGeometry(0.08, rh * 0.85, rd - 0.12), glassMat);
      leftGlass.position.set(-rw / 2 + 0.04, rh * 0.425 + 0.16, 0);
      g.add(leftGlass);

      const rightGlass = new THREE.Mesh(new THREE.BoxGeometry(0.08, rh * 0.85, rd - 0.12), glassMat);
      rightGlass.position.set(rw / 2 - 0.04, rh * 0.425 + 0.16, 0);
      g.add(rightGlass);

      // Glass front wall with doorway gap
      [-1.75, 1.75].forEach((fx) => {
        const fg = new THREE.Mesh(new THREE.BoxGeometry(1.85, rh * 0.85, 0.08), glassMat);
        fg.position.set(fx, rh * 0.425 + 0.16, rd / 2 - 0.04);
        g.add(fg);
      });

      // Miniature 3D 19" Racks inside the room (with glowing Fortinet red + green LEDs!)
      [-1.2, 0.0, 1.2].forEach((mx, rIdx) => {
        const isMain = rIdx === 1;
        const rk = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, isMain ? 1.95 : 1.7, 0.95),
          miniRackMat
        );
        rk.position.set(mx, (isMain ? 1.95 : 1.7) / 2 + 0.16, -0.7);
        rk.castShadow = true;
        g.add(rk);

        // Glowing LED strips on front of mini rack
        const ledColor = isMain ? (room.local ? '#10b981' : '#38bdf8') : '#3b82f6';
        const ledMat = new THREE.MeshStandardMaterial({
          color: ledColor,
          emissive: ledColor,
          emissiveIntensity: 1.8
        });
        beacons.push(ledMat);
        [0.5, 0.9, 1.3].forEach((ly) => {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.05, 0.03), ledMat);
          strip.position.set(mx, ly + 0.16, -0.22);
          g.add(strip);
        });
        // Iconic Fortinet red stripe on center rack
        if (isMain) {
          const fgtBar = new THREE.Mesh(
            new THREE.BoxGeometry(0.7, 0.08, 0.04),
            new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#dc2626', emissiveIntensity: 1.1 })
          );
          fgtBar.position.set(mx, 1.65, -0.21);
          g.add(fgtBar);
        }
      });

      // Crisp floating floor nameplate in front of room doorway
      const subText = room.local && snapshot
        ? `${snapshot.libvirt.vms.length} VM · ${snapshot.libvirt.networks.filter((n) => n.active).length} vSwitches · RAM ${snapshot.host.memPct}%`
        : room.hostUrl;
      const plateTex = makeRoomFloorLabel(room.name, subText, Boolean(room.local));
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(4.4, 1.38),
        new THREE.MeshBasicMaterial({ map: plateTex, transparent: true })
      );
      plate.rotation.x = -Math.PI / 2;
      plate.position.set(0, 0.18, 1.35);
      g.add(plate);

      // Highlight wireframe border around room
      const border = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(rw + 0.08, rh + 0.16, rd + 0.08)),
        new THREE.LineBasicMaterial({
          color: room.local ? '#10b981' : '#38bdf8',
          transparent: true,
          opacity: 0.35
        })
      );
      border.position.y = (rh + 0.16) / 2;
      g.add(border);
      roomBorders.set(room.id, border);

      // Invisible hit volume for smooth clicking anywhere on the room
      const hitMesh = new THREE.Mesh(
        new THREE.BoxGeometry(rw, rh + 0.2, rd),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.position.y = rh / 2 + 0.1;
      hitMesh.userData.roomId = room.id;
      g.add(hitMesh);
      clickable.push(hitMesh);
    });

    // Under-floor glowing fiber backbone conduits connecting rooms together
    for (let i = 1; i < roomCenters.length; i++) {
      const a = roomCenters[0];
      const b = roomCenters[i];
      const mid = new THREE.Vector3((a.x + b.x) / 2, 0.04, (a.z + b.z) / 2);
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      const conduit = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 32, 0.06, 8, false),
        new THREE.MeshStandardMaterial({ color: '#0ea5e9', emissive: '#0284c7', emissiveIntensity: 1.4 })
      );
      scene.add(conduit);
    }

    // Raycasting for hover + click-to-enter
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };
    let activeHover: string | null = null;

    const getHitRoom = (e: PointerEvent | MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickable, false);
      return hits.length > 0 ? (hits[0].object.userData.roomId as string) : null;
    };

    const onMove = (e: PointerEvent) => {
      const rid = getHitRoom(e);
      activeHover = rid;
      setHoveredRoom(rid);
      renderer.domElement.style.cursor = rid ? 'pointer' : 'grab';
    };

    const onDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const rid = getHitRoom(e);
      if (rid) {
        const found = roomsRef.current.find((r) => r.id === rid);
        if (found) onEnterRef.current(found);
      }
    };

    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let raf = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      controls.update();

      roomBorders.forEach((line, id) => {
        const mat = line.material as THREE.LineBasicMaterial;
        mat.opacity = id === activeHover ? 1.0 : 0.35;
      });
      beacons.forEach((m, i) => {
        m.emissiveIntensity = 1.1 + 0.7 * Math.sin(t * 3.5 + i);
      });

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [rooms, snapshot?.libvirt.vms.length, snapshot?.libvirt.networks.length]);

  const hoveredObj = rooms.find((r) => r.id === hoveredRoom);

  return (
    <div className="w-full h-full relative">
      <div ref={mountRef} className="w-full h-full" />
      {hoveredObj && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-sky-600/90 backdrop-blur-md text-white text-xs font-medium shadow-lg pointer-events-none">
          Clique para entrar em: <strong>{hoveredObj.name}</strong>
        </div>
      )}
    </div>
  );
};
