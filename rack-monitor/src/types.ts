export interface NetInterface {
  name: string;
  operstate: string;
  mac: string;
  mtu: number;
  master: string | null;
  ipv4: string[];
  kind: 'physical' | 'bridge' | 'virtual';
  rxBytes: number;
  txBytes: number;
  rxBps: number;
  txBps: number;
  rxPps: number;
  txPps: number;
}

export interface LanNeighbor {
  ip: string;
  dev: string;
  mac: string;
  state: string;
}

export interface LibvirtNetwork {
  name: string;
  state: string;
  active: boolean;
  autostart: boolean;
  persistent: boolean;
  bridge: string | null;
}

export interface LibvirtVMNic {
  iface: string;
  type: string;
  source: string;
  model: string;
  mac: string;
}

export interface LibvirtVM {
  id: number | null;
  name: string;
  state: string;
  running: boolean;
  vcpus: number;
  memoryMB: number;
  nics: LibvirtVMNic[];
}

export interface HostInfo {
  hostname: string;
  platform: string;
  cpus: number;
  loadAvg: number[];
  uptimeSec: number;
  memTotalGB: number;
  memUsedGB: number;
  memPct: number;
}

export interface TelemetrySnapshot {
  timestamp: number;
  host: HostInfo;
  interfaces: NetInterface[];
  neighbors: LanNeighbor[];
  libvirt: {
    networks: LibvirtNetwork[];
    vms: LibvirtVM[];
    dhcpLeases: { mac: string; ip: string; hostname: string }[];
  };
}

export type RackUnitId = 'host-lan' | 'fgt-40f' | 'cable-mgr' | 'fsw-lan' | 'fsw-dmz' | 'kvm-compute' | 'pdu';

export type CustomDeviceType = 'fortigate' | 'fortiswitch' | 'server2u' | 'patchpanel' | 'pdu';

export interface CustomRackDevice {
  id: string;
  u: number; // 1..9
  type: CustomDeviceType;
  name: string;
  ip: string;
  sector: string;
  notes?: string;
}

export interface ClientRoom {
  id: string;
  name: string;
  sector: string;
  hostUrl?: string;
  isLocalLab?: boolean;
  devices: CustomRackDevice[];
}

export interface ClientOrg {
  id: string;
  name: string;
  segment: string;
  rooms: ClientRoom[];
}
