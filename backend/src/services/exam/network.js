// Client IP detection and CIDR allow-lists (Node's net.BlockList).
const net = require('net');

// "::ffff:192.168.1.5" -> "192.168.1.5"; strips IPv6 zone ids ("fe80::1%eth0").
const normalizeIp = (ip) => {
  if (!ip) return '';
  let value = String(ip).trim();
  const zone = value.indexOf('%');
  if (zone !== -1) value = value.slice(0, zone);
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value);
  if (mapped) return mapped[1];
  return value.toLowerCase();
};

// Builds a BlockList from "a.b.c.d/n" or single-address entries. Throws on invalid input.
const parseCidrs = (entries) => {
  const list = new net.BlockList();
  for (const raw of entries) {
    const entry = String(raw).trim();
    if (!entry) continue;
    const [addr, prefixStr] = entry.split('/');
    const address = normalizeIp(addr);
    const family = net.isIP(address);
    if (!family) throw new Error(`Invalid CIDR entry: ${entry}`);
    const type = family === 4 ? 'ipv4' : 'ipv6';
    if (prefixStr === undefined) {
      list.addAddress(address, type);
      continue;
    }
    const prefix = Number(prefixStr);
    const max = family === 4 ? 32 : 128;
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) throw new Error(`Invalid CIDR prefix: ${entry}`);
    list.addSubnet(address, prefix, type);
  }
  return list;
};

const ipAllowed = (list, ip) => {
  const address = normalizeIp(ip);
  const family = net.isIP(address);
  if (!family) return false;
  return list.check(address, family === 4 ? 'ipv4' : 'ipv6');
};

// The address the request came from. X-Forwarded-For is used only when explicitly trusted.
const clientIp = (req, trustProxy = false) => {
  if (trustProxy) {
    const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded && net.isIP(normalizeIp(forwarded))) return normalizeIp(forwarded);
  }
  return normalizeIp(req.socket?.remoteAddress);
};

module.exports = { normalizeIp, parseCidrs, ipAllowed, clientIp };
