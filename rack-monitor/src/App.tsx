import React, { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  ChevronRight,
  Cpu,
  ExternalLink,
  GitFork,
  HardDrive,
  Layers,
  Map as MapIcon,
  Maximize2,
  Network,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  Power,
  Radio,
  RotateCcw,
  Server,
  Shield,
  Square,
  Terminal,
  Trash2,
  Wifi,
  X
} from 'lucide-react';
import { CameraPreset, RackScene3D } from './components/RackScene3D';
import { ClientRack3D } from './components/ClientRack3D';
import { DatacenterMap3D } from './components/DatacenterMap3D';
import { Sparkline } from './components/Sparkline';
import { TopologyView } from './components/TopologyView';
import { ClientOrg, ClientRoom, CustomDeviceType, CustomRackDevice, RackUnitId, TelemetrySnapshot } from './types';

function formatRate(bps: number): string {
  const bits = bps * 8;
  if (bits >= 1_000_000) return `${(bits / 1_000_000).toFixed(2)} Mbps`;
  if (bits >= 1_000) return `${(bits / 1_000).toFixed(1)} Kbps`;
  return `${bits} bps`;
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h ${m}m`;
}

const UNIT_META: Record<RackUnitId, { title: string; u: string; desc: string }> = {
  'host-lan': {
    title: 'Host PC LAN & WAN Patch',
    u: 'U9',
    desc: 'Placa física do seu PC (enp6s0) + bridge NAT default (virbr0) do libvirt entregando uplink WAN para o FortiGate.'
  },
  'fgt-40f': {
    title: 'FortiGate 40F — KVM Appliance',
    u: 'U8',
    desc: 'Firewall virtual FGT-VM64-KVM montado sobre bandeja 1U. Faz roteamento, NAT e políticas entre WAN (virbr0), LAN (virbr-lan) e DMZ (virbr-dmz).'
  },
  'cable-mgr': {
    title: 'Organizador de Cabos 1U',
    u: 'U7',
    desc: 'Guia horizontal de escova 1U para roteamento estruturado dos patch cords Cat6 entre o FortiGate e os FortiSwitches.'
  },
  'fsw-lan': {
    title: 'FortiSwitch 108F — LAN',
    u: 'U6',
    desc: 'Switch virtual L2 isolado no libvirt (rede nse-lan / bridge virbr-lan) para a sub-rede interna 10.10.10.0/24.'
  },
  'fsw-dmz': {
    title: 'FortiSwitch 108F — DMZ',
    u: 'U5',
    desc: 'Switch virtual L2 isolado no libvirt (rede nse-dmz / bridge virbr-dmz) para a zona DMZ 10.10.20.0/24.'
  },
  'kvm-compute': {
    title: 'Glacier KVM 2U (PowerEdge)',
    u: 'U4-U3',
    desc: 'Hypervisor QEMU/KVM rodando no NixOS sobre trilhos deslizantes. Controla todas as VMs definidas no libvirt.'
  },
  pdu: {
    title: 'Régua PDU 1U',
    u: 'U1',
    desc: 'Unidade de distribuição de energia do rack 19" com espelho organizador U2.'
  }
};

type DrawerTab = 'rack' | 'network' | 'libvirt';

export default function App() {
  const [snapshot, setSnapshot] = useState<TelemetrySnapshot | null>(null);
  const [netHistory, setNetHistory] = useState<Record<string, { rx: number[]; tx: number[] }>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [selectedUnit, setSelectedUnit] = useState<RackUnitId>('fgt-40f');
  const [viewMode, setViewMode] = useState<'rack' | 'map' | 'topology'>('rack');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('rack');
  const [showTraffic, setShowTraffic] = useState(true);
  const [serverPulledOut, setServerPulledOut] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<{ preset: CameraPreset; seq: number }>({
    preset: 'iso',
    seq: 0
  });
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [manageModal, setManageModal] = useState<RackUnitId | null>(null);
  const [newSwitchName, setNewSwitchName] = useState('');
  const [switchMsg, setSwitchMsg] = useState<string | null>(null);
  const [fgtUrl, setFgtUrl] = useState<string>(
    () => localStorage.getItem('nse_fgt_url') || 'https://192.168.122.10'
  );

  // Multi-Tenant Hierarchy: Clients -> Rooms/Sectors -> Devices (persisted in backend data/inventory.json)
  const [clients, setClients] = useState<ClientOrg[]>([
    {
      id: 'client-local',
      name: 'Glacier Lab (Local)',
      segment: 'Laboratório NixOS + KVM',
      rooms: [
        {
          id: 'room-glacier-01',
          name: 'Sala 01 — Rack Principal',
          sector: 'TI / Lab Fortinet',
          hostUrl: 'http://127.0.0.1:4040',
          isLocalLab: true,
          devices: []
        }
      ]
    }
  ]);
  const [activeClientId, setActiveClientId] = useState<string>('client-local');
  const [activeRoomId, setActiveRoomId] = useState<string>('room-glacier-01');
  const [selectedCustomDevId, setSelectedCustomDevId] = useState<string | null>(null);
  const [customPingStatus, setCustomPingStatus] = useState<Record<string, 'ok' | 'fail' | 'unknown'>>({});
  const [newClientModal, setNewClientModal] = useState(false);
  const [newClientName, setNewClientName] = useState('');
  const [newClientSegment, setNewClientSegment] = useState('');
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomSector, setNewRoomSector] = useState('');

  // Custom rack device builder form
  const [devName, setDevName] = useState('');
  const [devType, setDevType] = useState<CustomDeviceType>('fortigate');
  const [devU, setDevU] = useState<number>(8);
  const [devIp, setDevIp] = useState('192.168.1.1');
  const [devSector, setDevSector] = useState('Matriz');

  const activeClient = clients.find((c) => c.id === activeClientId) || clients[0];
  const activeRoom: ClientRoom =
    activeClient?.rooms.find((r) => r.id === activeRoomId) || activeClient?.rooms[0];

  const persistInventory = (next: ClientOrg[]) => {
    setClients(next);
    fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next)
    }).catch(() => {});
  };

  useEffect(() => {
    fetch('/api/inventory')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          setClients(data);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retryTimer: number | undefined;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        retryTimer = window.setTimeout(connect, 2000);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'snapshot') {
            const snap: TelemetrySnapshot = msg.data;
            setSnapshot(snap);
            setNetHistory((prev) => {
              const next = { ...prev };
              for (const iface of snap.interfaces) {
                const cur = next[iface.name] || { rx: [], tx: [] };
                next[iface.name] = {
                  rx: [...cur.rx.slice(-39), iface.rxBps],
                  tx: [...cur.tx.slice(-39), iface.txBps]
                };
              }
              return next;
            });
          }
        } catch {
          // ignore
        }
      };
    };

    fetch('/api/snapshot')
      .then((r) => r.json())
      .then((d) => setSnapshot(d))
      .catch(() => {});

    connect();
    return () => {
      window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, []);

  async function callControl(url: string, key: string) {
    setBusyAction(key);
    try {
      await fetch(url, { method: 'POST' });
    } finally {
      setBusyAction(null);
    }
  }

  const createVSwitch = async () => {
    const clean = newSwitchName.trim();
    if (!clean) return;
    setBusyAction('create-switch');
    setSwitchMsg(null);
    try {
      const res = await fetch('/api/net/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: clean })
      });
      const data = await res.json();
      if (data.ok) {
        setSwitchMsg(`vSwitch ${data.name} (${data.bridge}) criado e ativo.`);
        setNewSwitchName('');
      } else {
        setSwitchMsg(data.error || 'Erro ao criar vSwitch');
      }
    } catch {
      setSwitchMsg('Falha de comunicação com o backend');
    } finally {
      setBusyAction(null);
    }
  };

  const addClient = () => {
    if (!newClientName.trim()) return;
    const roomId = `room-${Date.now()}`;
    const newOrg: ClientOrg = {
      id: `client-${Date.now()}`,
      name: newClientName.trim(),
      segment: newClientSegment.trim() || 'Cliente Externo',
      rooms: [
        {
          id: roomId,
          name: 'Sala 01 — Matriz',
          sector: 'Rack Principal',
          devices: [
            {
              id: `dev-${Date.now()}`,
              u: 8,
              type: 'fortigate',
              name: 'FortiGate Matriz',
              ip: '192.168.1.1',
              sector: 'Borda / WAN'
            }
          ]
        }
      ]
    };
    const next = [...clients, newOrg];
    persistInventory(next);
    setActiveClientId(newOrg.id);
    setActiveRoomId(roomId);
    setNewClientName('');
    setNewClientSegment('');
    setNewClientModal(false);
    setViewMode('map');
  };

  const addRoom = () => {
    if (!newRoomName.trim() || !activeClient) return;
    const newRoom: ClientRoom = {
      id: `room-${Date.now()}`,
      name: newRoomName.trim(),
      sector: newRoomSector.trim() || 'Setor Geral',
      devices: []
    };
    const next = clients.map((c) =>
      c.id === activeClient.id ? { ...c, rooms: [...c.rooms, newRoom] } : c
    );
    persistInventory(next);
    setNewRoomName('');
    setNewRoomSector('');
  };

  const addDeviceToActiveRoom = () => {
    if (!devName.trim() || !activeClient || !activeRoom) return;
    const newDev: CustomRackDevice = {
      id: `dev-${Date.now()}`,
      u: Math.max(1, Math.min(9, Number(devU) || 5)),
      type: devType,
      name: devName.trim(),
      ip: devIp.trim(),
      sector: devSector.trim() || activeRoom.sector
    };
    const next = clients.map((c) =>
      c.id !== activeClient.id
        ? c
        : {
            ...c,
            rooms: c.rooms.map((r) =>
              r.id !== activeRoom.id ? r : { ...r, devices: [...r.devices, newDev] }
            )
          }
    );
    persistInventory(next);
    setSelectedCustomDevId(newDev.id);
    setDevName('');
  };

  const removeDeviceFromActiveRoom = (devId: string) => {
    if (!activeClient || !activeRoom) return;
    const next = clients.map((c) =>
      c.id !== activeClient.id
        ? c
        : {
            ...c,
            rooms: c.rooms.map((r) =>
              r.id !== activeRoom.id ? r : { ...r, devices: r.devices.filter((d) => d.id !== devId) }
            )
          }
    );
    persistInventory(next);
    if (selectedCustomDevId === devId) setSelectedCustomDevId(null);
  };

  const pingAllRoomDevices = async () => {
    if (!activeRoom) return;
    const updates: Record<string, 'ok' | 'fail' | 'unknown'> = {};
    await Promise.all(
      activeRoom.devices.map(async (d) => {
        if (!d.ip) {
          updates[d.id] = 'unknown';
          return;
        }
        try {
          const r = await fetch(`/api/ping?host=${encodeURIComponent(d.ip)}`);
          const res = await r.json();
          updates[d.id] = res.ok ? 'ok' : 'fail';
        } catch {
          updates[d.id] = 'fail';
        }
      })
    );
    setCustomPingStatus((prev) => ({ ...prev, ...updates }));
  };

  const saveFgtUrl = (val: string) => {
    setFgtUrl(val);
    localStorage.setItem('nse_fgt_url', val);
  };

  const openDrawerTab = (tab: DrawerTab) => {
    setViewMode('rack');
    if (drawerOpen && drawerTab === tab) {
      setDrawerOpen(false);
    } else {
      setDrawerTab(tab);
      setDrawerOpen(true);
    }
  };

  const handleSelectUnit = (id: RackUnitId) => {
    setSelectedUnit(id);
    setDrawerTab('rack');
    setDrawerOpen(true);
  };

  const handleDoubleClickUnit = (id: RackUnitId) => {
    setSelectedUnit(id);
    if (id === 'host-lan') {
      setDrawerTab('network');
      setDrawerOpen(true);
      return;
    }
    setManageModal(id);
  };

  const triggerPreset = (preset: CameraPreset) => {
    setViewMode('rack');
    setCameraPreset((prev) => ({ preset, seq: prev.seq + 1 }));
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const physNics = (snapshot?.interfaces || []).filter((i) => i.kind === 'physical');
  const bridges = (snapshot?.interfaces || []).filter((i) => i.kind === 'bridge');
  const primaryLan = physNics.find((i) => i.operstate === 'UP') || physNics[0];
  const activeVms = (snapshot?.libvirt.vms || []).filter((v) => v.running).length;
  const activeNets = (snapshot?.libvirt.networks || []).filter((n) => n.active).length;

  return (
    <div className="h-screen w-screen flex bg-[#060b16] text-slate-100 select-none overflow-hidden">
      {/* UniFi / Proxmox Slim Left Icon Sidebar */}
      <nav className="w-14 shrink-0 bg-[#0b1120] border-r border-slate-800/90 flex flex-col items-center justify-between py-3 z-20">
        <div className="flex flex-col items-center gap-2 w-full">
          {/* Brand Shield */}
          <div
            className="w-9 h-9 rounded-lg bg-red-600/15 border border-red-500/30 flex items-center justify-center mb-2"
            title="NSE Rack Monitor 3D"
          >
            <Shield className="w-5 h-5 text-red-500" />
          </div>

          <button
            onClick={() => setViewMode('rack')}
            title="Rack 3D"
            className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition ${
              viewMode === 'rack' && !drawerOpen
                ? 'bg-sky-500/15 text-sky-400'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            {viewMode === 'rack' && !drawerOpen && (
              <span className="absolute -left-2 w-1 h-5 rounded-r bg-sky-400" />
            )}
            <Server className="w-5 h-5" />
          </button>

          <button
            onClick={() => {
              setViewMode('map');
              setDrawerOpen(false);
            }}
            title="Mapa de Salas 3D (Datacenter)"
            className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition ${
              viewMode === 'map'
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            {viewMode === 'map' && <span className="absolute -left-2 w-1 h-5 rounded-r bg-emerald-400" />}
            <MapIcon className="w-5 h-5" />
          </button>

          <button
            onClick={() => {
              setViewMode('topology');
              setDrawerOpen(false);
            }}
            title="Topologia L2/L3 + Ping"
            className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition ${
              viewMode === 'topology'
                ? 'bg-sky-500/15 text-sky-400'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            {viewMode === 'topology' && <span className="absolute -left-2 w-1 h-5 rounded-r bg-sky-400" />}
            <GitFork className="w-5 h-5" />
          </button>

          <div className="w-6 h-px bg-slate-800 my-1" />

          <button
            onClick={() => openDrawerTab('rack')}
            title="Inspetor de Hardware"
            className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition ${
              drawerOpen && drawerTab === 'rack'
                ? 'bg-sky-500/15 text-sky-400'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            {drawerOpen && drawerTab === 'rack' && (
              <span className="absolute -left-2 w-1 h-5 rounded-r bg-sky-400" />
            )}
            <HardDrive className="w-5 h-5" />
          </button>

          <button
            onClick={() => openDrawerTab('network')}
            title="Rede Física (LAN) & Bridges"
            className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition ${
              drawerOpen && drawerTab === 'network'
                ? 'bg-sky-500/15 text-sky-400'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            {drawerOpen && drawerTab === 'network' && (
              <span className="absolute -left-2 w-1 h-5 rounded-r bg-sky-400" />
            )}
            <Activity className="w-5 h-5" />
          </button>

          <button
            onClick={() => openDrawerTab('libvirt')}
            title="libvirt · VMs & vSwitches"
            className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition ${
              drawerOpen && drawerTab === 'libvirt'
                ? 'bg-sky-500/15 text-sky-400'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            {drawerOpen && drawerTab === 'libvirt' && (
              <span className="absolute -left-2 w-1 h-5 rounded-r bg-sky-400" />
            )}
            <Network className="w-5 h-5" />
          </button>
        </div>

        {/* Bottom quick hardware actions */}
        <div className="flex flex-col items-center gap-2">
          <button
            onClick={() => setServerPulledOut((v) => !v)}
            title={serverPulledOut ? 'Guardar Gaveta Dell 2U' : 'Puxar Gaveta Dell 2U nos Trilhos'}
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition ${
              serverPulledOut
                ? 'bg-amber-500/20 text-amber-400'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowTraffic((v) => !v)}
            title={showTraffic ? 'Ocultar Pacotes 3D' : 'Mostrar Pacotes 3D Reais'}
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition ${
              showTraffic
                ? 'bg-sky-500/15 text-sky-400'
                : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800/70'
            }`}
          >
            <Radio className="w-4 h-4" />
          </button>
          <button
            onClick={toggleFullscreen}
            title="Tela Cheia"
            className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </nav>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Clean Minimal Proxmox/UniFi Top Header */}
        <header className="h-11 px-4 border-b border-slate-800/80 bg-[#0b1120]/90 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 text-xs z-10">
          {/* Breadcrumb: Client Selector -> Room/Sector + Live status */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-md px-2 py-0.5">
              <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <select
                value={activeClient?.id || ''}
                onChange={(e) => {
                  const chosen = clients.find((c) => c.id === e.target.value);
                  if (chosen) {
                    setActiveClientId(chosen.id);
                    setActiveRoomId(chosen.rooms[0]?.id || '');
                    setViewMode('map');
                  }
                }}
                className="bg-transparent text-slate-100 font-semibold text-xs focus:outline-none cursor-pointer"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id} className="bg-slate-900 text-slate-100">
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={() => setNewClientModal(true)}
              className="px-2 py-0.5 rounded-md bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/30 text-sky-300 text-[11px] font-medium flex items-center gap-1 shrink-0 transition"
              title="Cadastrar novo cliente externo"
            >
              <Plus className="w-3 h-3" /> Cliente
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
            <span className="text-slate-300 truncate">
              {viewMode === 'map'
                ? `Mapa de Salas (${activeClient?.rooms.length || 0})`
                : viewMode === 'topology'
                  ? 'Topologia L2/L3 + Latência'
                  : `${activeRoom?.name || 'Rack'} · ${activeRoom?.sector || ''}`}
            </span>
            <span
              className={`ml-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono text-[10px] shrink-0 ${
                wsConnected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              {wsConnected ? 'LIVE' : 'SYNC'}
            </span>
          </div>

          {/* Compact Live KPI Pills */}
          {snapshot && (
            <div className="hidden xl:flex items-center gap-2 font-mono text-[11px] text-slate-300">
              <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 flex items-center gap-1.5">
                <Cpu className="w-3 h-3 text-sky-400" />
                Load {snapshot.host.loadAvg[0]} · RAM {snapshot.host.memPct}%
              </span>
              {primaryLan && (
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 flex items-center gap-1.5 text-emerald-400">
                  <Wifi className="w-3 h-3" />
                  {primaryLan.name}: ↓{formatRate(primaryLan.rxBps)} ↑{formatRate(primaryLan.txBps)}
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                VMs: <strong className="text-white">{activeVms}</strong> · vSwitches:{' '}
                <strong className="text-white">{activeNets}</strong>
              </span>
            </div>
          )}

          {/* Segmented Camera Control + Drawer Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            {viewMode === 'rack' && (
              <div className="inline-flex rounded-md border border-slate-800 bg-slate-900/90 p-0.5">
                {(['front', 'iso', 'side', 'back'] as CameraPreset[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => triggerPreset(p)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium transition ${
                      cameraPreset.preset === p
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {p === 'front' ? 'Frontal' : p === 'iso' ? 'Iso' : p === 'side' ? 'Lateral' : 'Traseira'}
                  </button>
                ))}
              </div>
            )}
            <button
              onClick={() => setDrawerOpen((v) => !v)}
              className="p-1.5 rounded-md border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 transition"
              title={drawerOpen ? 'Recolher Painel' : 'Abrir Painel'}
            >
              {drawerOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Full-Viewport Stage + Retractable Slide-Over Drawer */}
        <div className="flex-1 relative min-h-0 overflow-hidden">
          {viewMode === 'topology' ? (
            <TopologyView snapshot={snapshot} />
          ) : viewMode === 'map' ? (
            <div className="h-full w-full relative bg-[#050a14]">
              <DatacenterMap3D
                rooms={(activeClient?.rooms || []).map((r) => ({
                  id: r.id,
                  name: r.name,
                  hostUrl: `${r.sector} · ${r.isLocalLab ? 'KVM Local' : `${r.devices.length} equip.`}`,
                  local: Boolean(r.isLocalLab || r.devices.length > 0)
                }))}
                snapshot={snapshot}
                onEnterRoom={(clicked) => {
                  setActiveRoomId(clicked.id);
                  setViewMode('rack');
                  const targetRoom = activeClient?.rooms.find((x) => x.id === clicked.id);
                  if (targetRoom && !targetRoom.isLocalLab) {
                    setDrawerTab('rack');
                    setDrawerOpen(true);
                  }
                }}
              />

              {/* Compact Floating Add Room / Sector Bar over the 3D Isometric Map */}
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-[92%] max-w-2xl rounded-xl border border-slate-800/90 bg-[#0b1120]/90 backdrop-blur-xl p-2.5 shadow-2xl flex flex-wrap sm:flex-nowrap items-center gap-2 text-xs">
                <span className="text-slate-400 font-medium px-1.5 flex items-center gap-1.5 shrink-0">
                  <Plus className="w-3.5 h-3.5 text-sky-400" /> Nova Sala ({activeClient?.name}):
                </span>
                <input
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="Ex: Filial 02 — Sala TI"
                  className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-sky-500"
                />
                <input
                  value={newRoomSector}
                  onChange={(e) => setNewRoomSector(e.target.value)}
                  placeholder="Setor (ex: Galpão / Recepção)"
                  className="w-44 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-sky-500"
                />
                <button
                  onClick={addRoom}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium shrink-0 transition"
                >
                  Criar Sala
                </button>
              </div>
            </div>
          ) : activeRoom?.isLocalLab ? (
            <div className="h-full w-full relative">
              <RackScene3D
                snapshot={snapshot}
                selectedUnit={selectedUnit}
                onSelectUnit={handleSelectUnit}
                onDoubleClickUnit={handleDoubleClickUnit}
                showTraffic={showTraffic}
                serverPulledOut={serverPulledOut}
                cameraPreset={cameraPreset}
              />

              {/* Subtle bottom hint pill */}
              <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-full bg-[#0b1120]/80 backdrop-blur-md border border-slate-800/80 text-[11px] text-slate-400 pointer-events-none">
                Clique: inspecionar · <span className="text-sky-400 font-medium">Clique duplo</span>: abrir GUI / Console KVM
              </div>
            </div>
          ) : (
            <div className="h-full w-full relative">
              <ClientRack3D
                devices={activeRoom?.devices || []}
                selectedId={selectedCustomDevId}
                pingStatus={customPingStatus}
                onSelectDevice={(d) => {
                  setSelectedCustomDevId(d.id);
                  setDrawerTab('rack');
                  setDrawerOpen(true);
                }}
                onDoubleClickDevice={(d) => {
                  if (d.ip) window.open(`https://${d.ip}`, '_blank', 'noopener,noreferrer');
                }}
                cameraPreset={cameraPreset}
              />
              <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-full bg-[#0b1120]/80 backdrop-blur-md border border-slate-800/80 text-[11px] text-slate-400 pointer-events-none">
                Sala do Cliente: <strong className="text-white">{activeRoom?.name}</strong> · Clique duplo no equipamento para abrir{' '}
                <span className="text-sky-400">https://IP</span>
              </div>
            </div>
          )}

          {/* Retractable Glassmorphic Right Slide-Over Drawer (UniFi style) */}
          {drawerOpen && viewMode === 'rack' && (
            <aside className="absolute top-0 right-0 bottom-0 w-96 max-w-full bg-[#0b1120]/95 backdrop-blur-xl border-l border-slate-800/90 shadow-2xl flex flex-col z-20">
              <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-white uppercase tracking-wider">
                  {drawerTab === 'rack' && (
                    <>
                      <HardDrive className="w-4 h-4 text-sky-400" /> Hardware do Rack
                    </>
                  )}
                  {drawerTab === 'network' && (
                    <>
                      <Activity className="w-4 h-4 text-emerald-400" /> Rede Física & Bridges
                    </>
                  )}
                  {drawerTab === 'libvirt' && (
                    <>
                      <Network className="w-4 h-4 text-violet-400" /> libvirt · VMs & vSwitches
                    </>
                  )}
                </div>
                <button
                  onClick={() => setDrawerOpen(false)}
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                {/* DRAWER: RACK HARDWARE (Local Lab OR External Client Rack Builder!) */}
                {drawerTab === 'rack' && !activeRoom?.isLocalLab && (
                  <>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-sky-400 font-semibold flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5" /> Adicionar Equipamento Físico no Rack
                      </div>
                      <div className="space-y-2">
                        <input
                          value={devName}
                          onChange={(e) => setDevName(e.target.value)}
                          placeholder="Ex: FortiGate 60F Matriz ou Switch Core"
                          className="w-full px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-500"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={devType}
                            onChange={(e) => setDevType(e.target.value as CustomDeviceType)}
                            className="px-2 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-white focus:outline-none"
                          >
                            <option value="fortigate">FortiGate Firewall</option>
                            <option value="fortiswitch">FortiSwitch / Switch</option>
                            <option value="server2u">Servidor Rack 2U</option>
                            <option value="patchpanel">Patch Panel</option>
                            <option value="pdu">Régua PDU 1U</option>
                          </select>
                          <select
                            value={devU}
                            onChange={(e) => setDevU(Number(e.target.value))}
                            className="px-2 py-1.5 rounded-md bg-slate-900 border border-slate-700 font-mono text-white focus:outline-none"
                          >
                            {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((u) => (
                              <option key={u} value={u}>
                                Posição U{u}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            value={devIp}
                            onChange={(e) => setDevIp(e.target.value)}
                            placeholder="IP (ex: 10.20.0.1)"
                            className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 font-mono text-white focus:outline-none focus:border-sky-500"
                          />
                          <input
                            value={devSector}
                            onChange={(e) => setDevSector(e.target.value)}
                            placeholder="Setor (ex: Matriz)"
                            className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-500"
                          />
                        </div>
                        <button
                          onClick={addDeviceToActiveRoom}
                          className="w-full py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium transition"
                        >
                          Montar no Rack 3D
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                        Equipamentos nesta Sala ({activeRoom?.devices.length || 0})
                      </span>
                      <button
                        onClick={pingAllRoomDevices}
                        className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium"
                      >
                        Testar Ping
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {(activeRoom?.devices || []).length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-800 p-4 text-slate-500 text-center">
                          Rack vazio. Adicione firewalls, switches ou servidores acima para montar o rack 3D deste cliente.
                        </div>
                      ) : (
                        (activeRoom?.devices || []).map((d) => {
                          const st = customPingStatus[d.id] || 'unknown';
                          return (
                            <div
                              key={d.id}
                              onClick={() => setSelectedCustomDevId(d.id)}
                              className={`rounded-lg border p-2.5 space-y-1.5 cursor-pointer transition ${
                                selectedCustomDevId === d.id
                                  ? 'border-sky-500/70 bg-sky-500/10'
                                  : 'border-slate-800 bg-slate-950/50 hover:bg-slate-800/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-white flex items-center gap-1.5">
                                  <span
                                    className={`w-2 h-2 rounded-full ${
                                      st === 'ok' ? 'bg-emerald-400' : st === 'fail' ? 'bg-rose-500' : 'bg-amber-400'
                                    }`}
                                  />
                                  {d.name}
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">U{d.u}</span>
                              </div>
                              <div className="font-mono text-[11px] text-slate-400 flex items-center justify-between">
                                <span>
                                  {d.ip || 'Sem IP'} · {d.sector}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {d.ip && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        window.open(`https://${d.ip}`, '_blank', 'noopener,noreferrer');
                                      }}
                                      className="p-1 rounded bg-slate-800 hover:bg-sky-600 text-slate-200"
                                      title="Abrir página de gerenciamento"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </button>
                                  )}
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeDeviceFromActiveRoom(d.id);
                                    }}
                                    className="p-1 rounded bg-slate-800 hover:bg-rose-600 text-slate-300"
                                    title="Remover do rack"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                )}

                {drawerTab === 'rack' && activeRoom?.isLocalLab && (
                  <>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm text-white">{UNIT_META[selectedUnit].title}</span>
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 font-mono text-[10px]">
                          {UNIT_META[selectedUnit].u}
                        </span>
                      </div>
                      <p className="text-slate-400 leading-relaxed">{UNIT_META[selectedUnit].desc}</p>
                      <div className="flex gap-2 pt-1">
                        <button
                          onClick={() => setManageModal(selectedUnit)}
                          className="flex-1 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium flex items-center justify-center gap-1.5 transition"
                        >
                          <Terminal className="w-3.5 h-3.5" /> Gerenciar Dispositivo
                        </button>
                        {selectedUnit === 'kvm-compute' && (
                          <button
                            onClick={() => setServerPulledOut((v) => !v)}
                            className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition"
                          >
                            {serverPulledOut ? 'Guardar' : 'Puxar'}
                          </button>
                        )}
                      </div>
                    </div>

                    {snapshot && (
                      <div className="grid grid-cols-2 gap-2 font-mono">
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                          <div className="text-[10px] text-slate-500 uppercase">RAM Host</div>
                          <div className="text-sm font-semibold text-white mt-0.5">
                            {snapshot.host.memUsedGB} / {snapshot.host.memTotalGB} GB
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                          <div className="text-[10px] text-slate-500 uppercase">Uptime</div>
                          <div className="text-sm font-semibold text-white mt-0.5">
                            {formatUptime(snapshot.host.uptimeSec)} · {snapshot.host.cpus}c
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                        Unidades Montadas (9U)
                      </div>
                      {(Object.keys(UNIT_META) as RackUnitId[]).map((id) => (
                        <button
                          key={id}
                          onClick={() => setSelectedUnit(id)}
                          className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between transition ${
                            selectedUnit === id
                              ? 'border-sky-500/70 bg-sky-500/10 text-white font-medium'
                              : 'border-slate-800/80 bg-slate-950/40 text-slate-300 hover:bg-slate-800/60'
                          }`}
                        >
                          <span>{UNIT_META[id].title}</span>
                          <span className="font-mono text-[10px] text-slate-500">{UNIT_META[id].u}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {/* DRAWER: NETWORK & LAN */}
                {drawerTab === 'network' && (
                  <>
                    <div className="space-y-2">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                        Interfaces Físicas & Bridges KVM
                      </div>
                      {[...physNics, ...bridges].map((iface) => (
                        <div
                          key={iface.name}
                          className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1 font-mono"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white flex items-center gap-1.5">
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  iface.operstate === 'UP' ? 'bg-emerald-400' : 'bg-amber-500'
                                }`}
                              />
                              {iface.name}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                              {iface.kind.toUpperCase()}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {iface.ipv4.length ? iface.ipv4.join(', ') : 'L2 Bridge (sem IP no host)'}
                          </div>
                          <div className="flex justify-between text-[11px] pt-1 border-t border-slate-800/80">
                            <span className="text-emerald-400">↓ {formatRate(iface.rxBps)} ({iface.rxPps} pps)</span>
                            <span className="text-sky-400">↑ {formatRate(iface.txBps)} ({iface.txPps} pps)</span>
                          </div>
                          {netHistory[iface.name] && netHistory[iface.name].rx.length > 1 && (
                            <div className="pt-1">
                              <Sparkline rx={netHistory[iface.name].rx} tx={netHistory[iface.name].tx} />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                        Dispositivos na LAN Local (ARP)
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-slate-950/60 divide-y divide-slate-800/70 font-mono text-[11px]">
                        {(snapshot?.neighbors || []).length === 0 ? (
                          <div className="p-3 text-slate-500">Nenhum vizinho ARP detectado.</div>
                        ) : (
                          (snapshot?.neighbors || []).map((n, i) => (
                            <div key={`${n.ip}-${i}`} className="px-3 py-2 flex items-center justify-between gap-2">
                              <div>
                                <div className="text-slate-200">{n.ip}</div>
                                <div className="text-[10px] text-slate-500">
                                  {n.mac} · {n.dev}
                                </div>
                              </div>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                {n.state}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* DRAWER: LIBVIRT VMS & VSWITCHES */}
                {drawerTab === 'libvirt' && (
                  <>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5 text-sky-400" /> Criar Novo vSwitch / VLAN (libvirt)
                      </div>
                      <div className="flex gap-1.5">
                        <input
                          value={newSwitchName}
                          onChange={(e) => setNewSwitchName(e.target.value)}
                          placeholder="Ex: vlan10-mgmt"
                          className="flex-1 px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 font-mono text-white text-xs focus:outline-none focus:border-sky-500"
                        />
                        <button
                          disabled={busyAction === 'create-switch'}
                          onClick={createVSwitch}
                          className="px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium transition"
                        >
                          Criar
                        </button>
                      </div>
                      {switchMsg && <div className="text-[11px] text-emerald-400 font-mono">{switchMsg}</div>}
                    </div>

                    <div className="space-y-2">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                        Switches Virtuais Ativos
                      </div>
                      {(snapshot?.libvirt.networks || []).map((net) => (
                        <div
                          key={net.name}
                          className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="font-mono">
                            <div className="text-white font-semibold flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full ${net.active ? 'bg-emerald-400' : 'bg-rose-500'}`} />
                              {net.name}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {net.bridge || '—'} · autostart: {net.autostart ? 'sim' : 'não'}
                            </div>
                          </div>
                          <button
                            disabled={busyAction === `net-${net.name}`}
                            onClick={() =>
                              callControl(`/api/net/${net.name}/${net.active ? 'destroy' : 'start'}`, `net-${net.name}`)
                            }
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition ${
                              net.active
                                ? 'bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 border border-rose-500/30'
                                : 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30'
                            }`}
                          >
                            <Power className="w-3 h-3" />
                            {net.active ? 'Parar' : 'Iniciar'}
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                          Máquinas Virtuais (KVM)
                        </span>
                        <button
                          onClick={() => callControl('/api/vm/new-wizard', 'new-vm')}
                          className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium flex items-center gap-1 transition"
                        >
                          <Plus className="w-3 h-3" /> Nova VM
                        </button>
                      </div>
                      {(snapshot?.libvirt.vms || []).map((vm) => (
                        <div
                          key={vm.name}
                          className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-2 font-mono"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-white font-semibold flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full ${vm.running ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                              {vm.name}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                              {vm.state}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {vm.vcpus} vCPU · {vm.memoryMB} MB RAM
                          </div>
                          {vm.nics.length > 0 && (
                            <div className="text-[10px] text-slate-500 space-y-0.5">
                              {vm.nics.map((nic, idx) => (
                                <div key={idx}>
                                  {nic.iface} → {nic.source} ({nic.model})
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                              onClick={() => callControl(`/api/vm/${vm.name}/console`, `console-${vm.name}`)}
                              className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" /> Console
                            </button>
                            {!vm.running ? (
                              <button
                                disabled={busyAction === `vm-${vm.name}`}
                                onClick={() => callControl(`/api/vm/${vm.name}/start`, `vm-${vm.name}`)}
                                className="px-2 py-1 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 flex items-center gap-1"
                              >
                                <Play className="w-3 h-3" /> Ligar
                              </button>
                            ) : (
                              <>
                                <button
                                  disabled={busyAction === `vm-${vm.name}`}
                                  onClick={() => callControl(`/api/vm/${vm.name}/reboot`, `vm-${vm.name}`)}
                                  className="px-2 py-1 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 hover:bg-amber-500/25 flex items-center gap-1"
                                >
                                  <RotateCcw className="w-3 h-3" /> Reiniciar
                                </button>
                                <button
                                  disabled={busyAction === `vm-${vm.name}`}
                                  onClick={() => callControl(`/api/vm/${vm.name}/destroy`, `vm-${vm.name}`)}
                                  className="px-2 py-1 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 hover:bg-rose-500/25 flex items-center gap-1"
                                >
                                  <Square className="w-3 h-3" /> Off
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* New Client Modal (Multi-Tenant MSP) */}
      {newClientModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setNewClientModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-700 bg-[#0b1120] shadow-2xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-2 font-semibold text-sm text-white">
                <Building2 className="w-4 h-4 text-sky-400" />
                <span>Cadastrar Novo Cliente</span>
              </div>
              <button onClick={() => setNewClientModal(false)} className="p-1 rounded hover:bg-slate-800 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="space-y-1">
                <label className="text-[10px] uppercase text-slate-400 font-semibold">Nome do Cliente</label>
                <input
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  placeholder="Ex: Empresa ACME Ltda"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] uppercase text-slate-400 font-semibold">Segmento / Rede (VPN/Tailscale)</label>
                <input
                  value={newClientSegment}
                  onChange={(e) => setNewClientSegment(e.target.value)}
                  placeholder="Ex: Matriz + 3 Filiais (IPsec)"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-sky-500"
                />
              </div>
              <button
                onClick={addClient}
                className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium transition"
              >
                Criar Cliente e Abrir Mapa 3D
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Direct Double-Click Device Management Modal */}
      {manageModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setManageModal(null)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#0b1120] shadow-2xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-2 font-semibold text-sm text-white">
                <Shield className="w-4 h-4 text-sky-400" />
                <span>{UNIT_META[manageModal].title}</span>
              </div>
              <button
                onClick={() => setManageModal(null)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              <p className="text-slate-400 leading-relaxed">{UNIT_META[manageModal].desc}</p>

              {manageModal === 'fgt-40f' && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Interface Web (FortiOS / FortiFirewall GUI)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={fgtUrl}
                        onChange={(e) => saveFgtUrl(e.target.value)}
                        placeholder="https://192.168.122.x"
                        className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 font-mono text-white focus:outline-none focus:border-sky-500"
                      />
                      <button
                        onClick={() => window.open(fgtUrl, '_blank', 'noopener,noreferrer')}
                        className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-medium flex items-center gap-1.5 transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Abrir GUI
                      </button>
                    </div>
                  </div>

                  {(snapshot?.libvirt.dhcpLeases || []).length > 0 && (
                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1 font-mono">
                      <div className="text-[10px] uppercase text-slate-500">IPs DHCP detectados (virbr0):</div>
                      {(snapshot?.libvirt.dhcpLeases || []).map((l, idx) => (
                        <button
                          key={idx}
                          onClick={() => saveFgtUrl(`https://${l.ip}`)}
                          className="w-full text-left px-2 py-1 rounded hover:bg-slate-800 flex justify-between text-emerald-400"
                        >
                          <span>https://{l.ip}</span>
                          <span className="text-slate-500">{l.mac}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {(snapshot?.libvirt.vms || [])
                    .filter((v) => /forti|fgt|ffw/i.test(v.name))
                    .map((vm) => (
                      <div key={vm.name} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-2 font-mono">
                        <div className="flex items-center justify-between">
                          <span className="text-white font-semibold">{vm.name}</span>
                          <span className="text-emerald-400">{vm.state}</span>
                        </div>
                        <div className="text-slate-400">
                          {vm.vcpus} vCPU · {vm.memoryMB} MB RAM · {vm.nics.length} NICs
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            onClick={() => callControl(`/api/vm/${vm.name}/console`, `console-${vm.name}`)}
                            className="px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Abrir Console KVM
                          </button>
                          <button
                            onClick={() => callControl(`/api/vm/${vm.name}/reboot`, `vm-${vm.name}`)}
                            className="px-3 py-1.5 rounded-md bg-amber-500/15 text-amber-400 border border-amber-500/30 hover:bg-amber-500/25 flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Reiniciar VM
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}

              {(manageModal === 'fsw-lan' || manageModal === 'fsw-dmz') && (() => {
                const netName = manageModal === 'fsw-lan' ? 'nse-lan' : 'nse-dmz';
                const brName = manageModal === 'fsw-lan' ? 'virbr-lan' : 'virbr-dmz';
                const net = snapshot?.libvirt.networks.find((n) => n.name === netName);
                const br = snapshot?.interfaces.find((i) => i.name === brName);
                const ports = (snapshot?.interfaces || []).filter((i) => i.master === brName);
                return (
                  <div className="space-y-3 font-mono">
                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Switch libvirt:</span>
                        <span className="text-white font-semibold">{netName} ({brName})</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Estado:</span>
                        <span className={net?.active ? 'text-emerald-400' : 'text-rose-400'}>
                          {net?.active ? 'ATIVO' : 'INATIVO'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Tráfego real:</span>
                        <span className="text-sky-400">
                          ↓{formatRate(br?.rxBps || 0)} · ↑{formatRate(br?.txBps || 0)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Portas:</span>
                        <span className="text-slate-200">{ports.length ? ports.map((p) => p.name).join(', ') : 'Nenhuma'}</span>
                      </div>
                    </div>
                    {net && (
                      <button
                        onClick={() => callControl(`/api/net/${net.name}/${net.active ? 'destroy' : 'start'}`, `net-${net.name}`)}
                        className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white flex items-center gap-1.5"
                      >
                        <Power className="w-3.5 h-3.5" />
                        {net.active ? 'Desligar Switch Virtual' : 'Ligar Switch Virtual'}
                      </button>
                    )}
                  </div>
                );
              })()}

              {manageModal === 'kvm-compute' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">VMs no hypervisor QEMU/KVM:</span>
                    <button
                      onClick={() => setServerPulledOut((v) => !v)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                    >
                      {serverPulledOut ? 'Guardar Gaveta' : 'Puxar Gaveta'}
                    </button>
                  </div>
                  {(snapshot?.libvirt.vms || []).map((vm) => (
                    <div key={vm.name} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 flex items-center justify-between font-mono">
                      <div>
                        <div className="text-white font-semibold">{vm.name}</div>
                        <div className="text-[11px] text-slate-400">{vm.state} · {vm.vcpus} vCPU · {vm.memoryMB} MB</div>
                      </div>
                      <button
                        onClick={() => callControl(`/api/vm/${vm.name}/console`, `console-${vm.name}`)}
                        className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> Console KVM
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
