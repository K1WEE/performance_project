import dgram from 'dgram';
import { isIP } from 'net';
import type { GhostArcadeCueLink } from '../shared/types';

function oscString(value: string): Buffer {
  const raw = Buffer.from(`${value}\0`, 'utf8');
  const paddedLength = Math.ceil(raw.length / 4) * 4;
  const out = Buffer.alloc(paddedLength);
  raw.copy(out);
  return out;
}

function isLocalOrPrivateHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (normalized === 'localhost' || normalized === '::1') return true;
  if (isIP(normalized) !== 4) return false;
  const parts = normalized.split('.').map(Number);
  return (
    parts[0] === 127 ||
    parts[0] === 10 ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
  );
}

/**
 * Sends a single Ghost Arcade-compatible OSC float packet.
 * The destination is deliberately limited to a local/private listener and Ghost's documented
 * default port 8000, so a browser-facing stage server cannot be used as an arbitrary UDP relay.
 */
export async function sendGhostArcadeOsc(link: GhostArcadeCueLink): Promise<{ sent: boolean; reason?: string }> {
  if (!link.enabled) return { sent: false, reason: 'disabled' };
  const host = link.host.trim();
  const address = link.address.trim();
  const value = Number(link.value);
  if (!isLocalOrPrivateHost(host)) return { sent: false, reason: 'host must be localhost or a private IPv4 address' };
  if (link.port !== 8000) return { sent: false, reason: 'Ghost Arcade OSC is limited to the default UDP port 8000' };
  if (!address.startsWith('/') || address.length > 180) return { sent: false, reason: 'invalid OSC address' };
  if (!Number.isFinite(value)) return { sent: false, reason: 'invalid OSC value' };

  const valueBuffer = Buffer.alloc(4);
  valueBuffer.writeFloatBE(value, 0);
  const packet = Buffer.concat([oscString(address), oscString(',f'), valueBuffer]);
  const socket = dgram.createSocket('udp4');

  try {
    await new Promise<void>((resolve, reject) => {
      socket.send(packet, 8000, host, (err) => (err ? reject(err) : resolve()));
    });
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : 'UDP send failed' };
  } finally {
    socket.close();
  }
}
