import React, { useState } from 'react';
import { Activity, Globe, Network, RefreshCw, Server, Shield } from 'lucide-react';
import { TelemetrySnapshot } from '../types';

interface Props {
  snapshot: TelemetrySnapshot | null;
}

function fmtRate(bps: number) {
  const bits = bps * 8;
  if (bits >= 1_000_000) return `${(bits / 1_000_000).toFixed(2)} Mbps`;
  if (bits >= 1_000) return `${(bits / 1_000).toFixed(1)} Kbps`;
  return `${bits} bps`;
}

export const TopologyView: React.FC<Props> = ({ snapshot }) => {
  const [pings, setPings] = useState<Record<string, string>>({});
  const [pinging, setPinging] = useState(false);

  const phys = snapshot?.interfaces.find((i) => i.kind === 'physical' && i.operstate === 'UP');
  const bridges = new Map((snapshot?.interfaces || []).map((i) => [i.name, i]));
  const nets = snapshot?.libvirt.networks || [];
  const vms = snapshot?.libvirt.vms || [];
  const fgtIp = snapshot?.libvirt.dhcpLeases?.[0]?.ip;

  const runPings = async () => {
    setPinging(true);
    const targets = ['1.1.1.1', '192.168.122.1', ...(fgtIp ? [fgtIp] : [])];
    const results: Record<string, string> = {};
    await Promise.all(
      targets.map(async (host) => {
        try {
          const r = await fetch(`/api/ping?host=${encodeURIComponent(host)}`);
          const d = await r.json();
          results[host] = d.ok ? `${d.rttMs} ms` : 'timeout';
        } catch {
          results[host] = 'erro';
        }
      })
    );
    setPings(results);
    setPinging(false);
  };

  return (
    <div className="h-full w-full bg-[#060b16] p-6 overflow-y-auto">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-lg font-semibold text-white flex items-center gap-2">
              <Network className="w-5 h-5 text-sky-400" /> Topologia L2/L3 ao Vivo + Latência
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Mapeamento automático das interfaces físicas do NixOS, switches isolados no libvirt e VMs conectadas.
            </p>
          </div>
          <button
            onClick={runPings}
            disabled={pinging}
            className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${pinging ? 'animate-spin' : ''}`} />
            {pinging ? 'Medindo latência...' : 'Testar Latência (Ping)'}
          </button>
        </div>

        {/* Tier 1: Host PC Physical LAN & Internet */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white flex items-center gap-2">
                <Globe className="w-4 h-4 text-amber-400" /> Internet / WAN Uplink
              </span>
              <span className="font-mono text-[11px] text-emerald-400">
                1.1.1.1: {pings['1.1.1.1'] || '—'}
              </span>
            </div>
            <div className="font-mono text-xs text-slate-400">
              Host NIC: <span className="text-slate-200">{phys?.name || 'enp6s0'}</span> ({phys?.ipv4[0] || '—'})
            </div>
            <div className="font-mono text-[11px] text-sky-400">
              ↓ {fmtRate(phys?.rxBps || 0)} · ↑ {fmtRate(phys?.txBps || 0)}
            </div>
          </div>

          <div className="rounded-xl border border-red-500/30 bg-[#0b1120] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-red-500" /> FortiGate / FortiFirewall Appliance
              </span>
              <span className="font-mono text-[11px] text-emerald-400">
                {fgtIp ? `${fgtIp}: ${pings[fgtIp] || 'DHCP'}` : 'Aguardando DHCP WAN'}
              </span>
            </div>
            {vms.length === 0 ? (
              <div className="text-xs text-slate-500">Nenhuma VM ativa no libvirt.</div>
            ) : (
              vms.map((vm) => (
                <div key={vm.name} className="font-mono text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-white">{vm.name}</span>
                    <span className={vm.running ? 'text-emerald-400' : 'text-rose-400'}>{vm.state}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {vm.nics.map((n) => `${n.iface}→${n.source}`).join(' · ')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Tier 2: All Libvirt Virtual Switches */}
        <div className="space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
            Switches Virtuais (Linux Bridges no KVM/libvirt)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {nets.map((net) => {
              const br = net.bridge ? bridges.get(net.bridge) : undefined;
              const attachedVms = vms.filter((v) => v.nics.some((n) => n.source === net.name));
              return (
                <div
                  key={net.name}
                  className={`rounded-xl border p-4 space-y-2.5 bg-[#0b1120] ${
                    net.active ? 'border-slate-800' : 'border-rose-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm text-white flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${net.active ? 'bg-emerald-400' : 'bg-rose-500 animate-pulse'}`} />
                      {net.name}
                    </span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                      {net.bridge || '—'}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {br?.ipv4.length ? `Gateway Host: ${br.ipv4[0]}` : 'Switch L2 Isolado (sem IP no host)'}
                  </div>
                  <div className="font-mono text-[11px] flex items-center gap-2 text-emerald-400">
                    <Activity className="w-3.5 h-3.5" />
                    ↓ {fmtRate(br?.rxBps || 0)} · ↑ {fmtRate(br?.txBps || 0)}
                  </div>
                  <div className="pt-2 border-t border-slate-800/80 space-y-1">
                    <div className="text-[10px] uppercase text-slate-500">Conectados neste switch:</div>
                    {attachedVms.length === 0 ? (
                      <div className="text-[11px] text-slate-500 font-mono">Nenhuma VM conectada</div>
                    ) : (
                      attachedVms.map((v) => (
                        <div key={v.name} className="text-[11px] font-mono text-sky-300 flex items-center gap-1.5">
                          <Server className="w-3 h-3" /> {v.name}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
