import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const DATA_DIR = path.resolve(__dirname, '../data');
const INVENTORY_FILE = path.join(DATA_DIR, 'inventory.json');
const PORT = Number(process.env.PORT || 4040);

const DEFAULT_INVENTORY = [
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
];

function loadInventory() {
  try {
    if (fs.existsSync(INVENTORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(INVENTORY_FILE, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback to default
  }
  return DEFAULT_INVENTORY;
}

function saveInventory(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(INVENTORY_FILE, JSON.stringify(data, null, 2), 'utf8');
}
const HOST = process.env.HOST || '127.0.0.1';
const SAFE_NAME = /^[a-zA-Z0-9._-]+$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon'
};

async function run(cmd, args, timeout = 3500) {
  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout, maxBuffer: 2 * 1024 * 1024 });
    return stdout;
  } catch {
    return '';
  }
}

let prevNetStats = new Map();
let prevNetTs = Date.now();

function readProcNetDev() {
  const map = new Map();
  try {
    const raw = fs.readFileSync('/proc/net/dev', 'utf8');
    const lines = raw.split('\n').slice(2);
    for (const line of lines) {
      if (!line.includes(':')) continue;
      const [ifaceRaw, rest] = line.split(':');
      const iface = ifaceRaw.trim();
      const cols = rest.trim().split(/\s+/).map(Number);
      if (cols.length >= 10) {
        map.set(iface, {
          rxBytes: cols[0] || 0,
          rxPackets: cols[1] || 0,
          txBytes: cols[8] || 0,
          txPackets: cols[9] || 0
        });
      }
    }
  } catch {
    // ignore
  }
  return map;
}

async function getInterfaces() {
  const now = Date.now();
  const dt = Math.max(0.25, (now - prevNetTs) / 1000);
  const stats = readProcNetDev();
  const ipJson = await run('ip', ['-j', 'addr', 'show']);
  let parsed = [];
  try {
    parsed = JSON.parse(ipJson || '[]');
  } catch {
    parsed = [];
  }

  const interfaces = parsed
    .filter((i) => i.ifname !== 'lo')
    .map((i) => {
      const cur = stats.get(i.ifname) || { rxBytes: 0, rxPackets: 0, txBytes: 0, txPackets: 0 };
      const prev = prevNetStats.get(i.ifname);
      const rxBps = prev ? Math.max(0, (cur.rxBytes - prev.rxBytes) / dt) : 0;
      const txBps = prev ? Math.max(0, (cur.txBytes - prev.txBytes) / dt) : 0;
      const rxPps = prev ? Math.max(0, (cur.rxPackets - prev.rxPackets) / dt) : 0;
      const txPps = prev ? Math.max(0, (cur.txPackets - prev.txPackets) / dt) : 0;

      const ipv4 = (i.addr_info || [])
        .filter((a) => a.family === 'inet')
        .map((a) => `${a.local}/${a.prefixlen}`);

      const isBridge = i.linkinfo?.info_kind === 'bridge' || i.ifname.startsWith('virbr');
      const isVirtual =
        isBridge ||
        i.ifname.startsWith('vnet') ||
        i.ifname.startsWith('veth') ||
        i.ifname.startsWith('docker') ||
        i.ifname.startsWith('tailscale');

      return {
        name: i.ifname,
        operstate: i.operstate || 'UNKNOWN',
        mac: i.address || '',
        mtu: i.mtu || 1500,
        master: i.master || null,
        ipv4,
        kind: isBridge ? 'bridge' : isVirtual ? 'virtual' : 'physical',
        rxBytes: cur.rxBytes,
        txBytes: cur.txBytes,
        rxBps: Math.round(rxBps),
        txBps: Math.round(txBps),
        rxPps: Math.round(rxPps),
        txPps: Math.round(txPps)
      };
    });

  prevNetStats = stats;
  prevNetTs = now;
  return interfaces;
}

async function getNeighbors() {
  const out = await run('ip', ['-j', 'neigh', 'show']);
  try {
    const arr = JSON.parse(out || '[]');
    return arr
      .filter((n) => n.dst && !n.dst.startsWith('fe80:') && !n.dst.startsWith('ff'))
      .map((n) => ({
        ip: n.dst,
        dev: n.dev || '',
        mac: n.lladdr || '—',
        state: Array.isArray(n.state) ? n.state.join(',') : String(n.state || '')
      }))
      .slice(0, 32);
  } catch {
    return [];
  }
}

async function getLibvirtNetworks() {
  const raw = await run('virsh', ['-c', 'qemu:///system', 'net-list', '--all']);
  const lines = raw.split('\n').slice(2).map((l) => l.trim()).filter(Boolean);
  const nets = [];
  for (const line of lines) {
    const parts = line.split(/\s+/);
    if (parts.length < 4) continue;
    const [name, state, autostart, persistent] = parts;
    const info = await run('virsh', ['-c', 'qemu:///system', 'net-info', name]);
    const bridgeMatch = info.match(/Bridge:\s+(\S+)/);
    nets.push({
      name,
      state,
      active: state === 'active',
      autostart: autostart === 'yes',
      persistent: persistent === 'yes',
      bridge: bridgeMatch ? bridgeMatch[1] : null
    });
  }
  return nets;
}

async function getLibvirtVMs() {
  const raw = await run('virsh', ['-c', 'qemu:///system', 'list', '--all']);
  const lines = raw.split('\n').slice(2).map((l) => l.trim()).filter(Boolean);
  const vms = [];
  for (const line of lines) {
    const m = line.match(/^(\S+)\s+(\S+)\s+(.+)$/);
    if (!m) continue;
    const [, id, name, state] = m;
    const info = await run('virsh', ['-c', 'qemu:///system', 'dominfo', name]);
    const iflist = await run('virsh', ['-c', 'qemu:///system', 'domiflist', name]);

    const cpuMatch = info.match(/CPU\(s\):\s+(\d+)/);
    const memMatch = info.match(/Max memory:\s+(\d+)/);
    const nics = iflist
      .split('\n')
      .slice(2)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const cols = l.split(/\s+/);
        return {
          iface: cols[0] || '-',
          type: cols[1] || '-',
          source: cols[2] || '-',
          model: cols[3] || '-',
          mac: cols[4] || '-'
        };
      });

    vms.push({
      id: id === '-' ? null : Number(id),
      name,
      state: state.trim(),
      running: state.trim() === 'running',
      vcpus: cpuMatch ? Number(cpuMatch[1]) : 0,
      memoryMB: memMatch ? Math.round(Number(memMatch[1]) / 1024) : 0,
      nics
    });
  }
  return vms;
}

async function getDhcpLeases() {
  const raw = await run('virsh', ['-c', 'qemu:///system', 'net-dhcp-leases', 'default']);
  const lines = raw.split('\n').slice(2).map((l) => l.trim()).filter(Boolean);
  const leases = [];
  for (const line of lines) {
    const m = line.match(/([0-9a-f:]{17})\s+\S+\s+([0-9.]+)\/\d+\s+(\S+)/i);
    if (m) {
      leases.push({ mac: m[1], ip: m[2], hostname: m[3] === '-' ? '' : m[3] });
    }
  }
  return leases;
}

async function collectSnapshot() {
  const [interfaces, neighbors, networks, vms, dhcpLeases] = await Promise.all([
    getInterfaces(),
    getNeighbors(),
    getLibvirtNetworks(),
    getLibvirtVMs(),
    getDhcpLeases()
  ]);

  const totalMem = os.totalmem();
  const freeMem = os.freemem();

  return {
    timestamp: Date.now(),
    host: {
      hostname: os.hostname(),
      platform: `${os.type()} ${os.release()}`,
      cpus: os.cpus().length,
      loadAvg: os.loadavg().map((n) => Number(n.toFixed(2))),
      uptimeSec: Math.round(os.uptime()),
      memTotalGB: Number((totalMem / 1024 ** 3).toFixed(1)),
      memUsedGB: Number(((totalMem - freeMem) / 1024 ** 3).toFixed(1)),
      memPct: Math.round(((totalMem - freeMem) / totalMem) * 100)
    },
    interfaces,
    neighbors,
    libvirt: {
      networks,
      vms,
      dhcpLeases
    }
  };
}

let latestSnapshot = null;

async function refreshSnapshot() {
  latestSnapshot = await collectSnapshot();
  const payload = JSON.stringify({ type: 'snapshot', data: latestSnapshot });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(payload);
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);

  if (url.pathname === '/api/inventory' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(loadInventory()));
    return;
  }

  if (url.pathname === '/api/inventory' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '[]');
        if (!Array.isArray(parsed)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Inventory must be an array' }));
          return;
        }
        saveInventory(parsed);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  if (url.pathname === '/api/ping' && req.method === 'GET') {
    const host = (url.searchParams.get('host') || '').trim();
    if (!/^[a-zA-Z0-9.-]{1,64}$/.test(host)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Host inválido' }));
      return;
    }
    const out = await run('ping', ['-c', '1', '-W', '1', host], 2500);
    const m = out.match(/time=([0-9.]+)\s*ms/i);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: Boolean(m), rttMs: m ? Number(m[1]) : null }));
    return;
  }

  // API Routes
  if (url.pathname === '/api/snapshot' && req.method === 'GET') {
    const snap = latestSnapshot || (await collectSnapshot());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(snap));
    return;
  }

  const vmConsoleMatch = url.pathname.match(/^\/api\/vm\/([^/]+)\/console$/);
  if (vmConsoleMatch && req.method === 'POST') {
    const [, name] = vmConsoleMatch;
    if (!SAFE_NAME.test(name)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Invalid VM name' }));
      return;
    }
    try {
      const child = spawn('virt-manager', ['--connect', 'qemu:///system', '--show-domain-console', name], {
        detached: true,
        stdio: 'ignore',
        env: process.env
      });
      child.unref();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err?.message || 'Failed to launch virt-manager' }));
    }
    return;
  }

  const vmMatch = url.pathname.match(/^\/api\/vm\/([^/]+)\/(start|shutdown|destroy|reboot)$/);
  if (vmMatch && req.method === 'POST') {
    const [, name, action] = vmMatch;
    if (!SAFE_NAME.test(name)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Invalid VM name' }));
      return;
    }
    try {
      const { stdout } = await execFileAsync('virsh', ['-c', 'qemu:///system', action, name], { timeout: 10000 });
      await refreshSnapshot();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, output: stdout.trim() }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err?.stderr || err?.message || 'virsh error' }));
    }
    return;
  }

  if (url.pathname === '/api/net/create' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const { name, bridge } = JSON.parse(body || '{}');
        const netName = String(name || '').trim();
        const brName = String(bridge || `virbr-${netName}`).trim().slice(0, 15);
        if (!SAFE_NAME.test(netName) || !SAFE_NAME.test(brName)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Nome de rede/bridge inválido (use letras, números, hífen).' }));
          return;
        }
        const netsDir = path.resolve(__dirname, '../../networks');
        fs.mkdirSync(netsDir, { recursive: true });
        const xmlPath = path.join(netsDir, `${netName}.xml`);
        const xml = `<network>\n  <name>${netName}</name>\n  <bridge name="${brName}" stp="on" delay="0"/>\n</network>\n`;
        fs.writeFileSync(xmlPath, xml, 'utf8');
        await execFileAsync('virsh', ['-c', 'qemu:///system', 'net-define', xmlPath], { timeout: 10000 });
        await execFileAsync('virsh', ['-c', 'qemu:///system', 'net-start', netName], { timeout: 10000 });
        await execFileAsync('virsh', ['-c', 'qemu:///system', 'net-autostart', netName], { timeout: 10000 });
        await refreshSnapshot();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, name: netName, bridge: brName }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err?.stderr || err?.message || 'Erro ao criar vSwitch' }));
      }
    });
    return;
  }

  if (url.pathname === '/api/vm/new-wizard' && req.method === 'POST') {
    try {
      const child = spawn('virt-manager', ['--connect', 'qemu:///system', '--show-domain-creator'], {
        detached: true,
        stdio: 'ignore',
        env: process.env
      });
      child.unref();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err?.message || 'Erro ao abrir virt-manager' }));
    }
    return;
  }

  const netMatch = url.pathname.match(/^\/api\/net\/([^/]+)\/(start|destroy)$/);
  if (netMatch && req.method === 'POST') {
    const [, name, action] = netMatch;
    if (!SAFE_NAME.test(name)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Invalid network name' }));
      return;
    }
    try {
      const cmd = action === 'start' ? 'net-start' : 'net-destroy';
      const { stdout } = await execFileAsync('virsh', ['-c', 'qemu:///system', cmd, name], { timeout: 10000 });
      await refreshSnapshot();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, output: stdout.trim() }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err?.stderr || err?.message || 'virsh error' }));
    }
    return;
  }

  // Static files from dist/
  let filePath = path.join(DIST_DIR, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (fs.existsSync(filePath)) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Frontend not built yet. Run pnpm build.');
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  if (latestSnapshot) {
    ws.send(JSON.stringify({ type: 'snapshot', data: latestSnapshot }));
  }
});

// Poll telemetry every 1.5s
setInterval(() => {
  refreshSnapshot().catch(() => {});
}, 1500);

refreshSnapshot().finally(() => {
  server.listen(PORT, HOST, () => {
    console.log(`[NSE Rack Monitor] Running at http://${HOST}:${PORT}`);
  });
});
