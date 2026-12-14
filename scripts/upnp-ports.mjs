/**
 * Opens the game's ports on the current Wi-Fi router with UPnP (IGD).
 *
 *   node scripts/upnp-ports.mjs open  <lan-ip>   # TCP 443 + UDP 17091 -> this Mac
 *   node scripts/upnp-ports.mjs close            # removes those mappings again
 *
 * Players outside this network reach the game through the router's public
 * address: TCP 443 answers the client's server_data.php (TLS proxy), UDP 17091
 * is the game server (ENet). Cloudflare's tunnel cannot carry the game's UDP.
 *
 * Prints one JSON line: { ok, externalIp, router, mapped: [...], error }.
 * Uses only Node's standard library (dgram + http), so nothing is installed.
 */
import dgram from "node:dgram";
import http from "node:http";

const PORTS = [
  { protocol: "TCP", port: 443 },
  { protocol: "UDP", port: 17091 },
];
const DESCRIPTION = "OldGrowtopia";
const SSDP_ADDRESS = "239.255.255.250";
const SSDP_PORT = 1900;
const SEARCH_TARGETS = [
  "urn:schemas-upnp-org:device:InternetGatewayDevice:1",
  "urn:schemas-upnp-org:device:InternetGatewayDevice:2",
  "urn:schemas-upnp-org:service:WANIPConnection:1",
  "urn:schemas-upnp-org:service:WANIPConnection:2",
  "urn:schemas-upnp-org:service:WANPPPConnection:1",
];

const print = (result) => process.stdout.write(JSON.stringify(result) + "\n");

/** SSDP discovery: LOCATION URLs of gateway devices answering on this network. */
function discover(timeoutMs = 3000) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    const locations = new Set();
    socket.on("message", (msg) => {
      const match = /^location:\s*(\S+)/im.exec(msg.toString());
      if (match) locations.add(match[1].trim());
    });
    socket.on("error", () => resolve([...locations]));
    socket.bind(0, () => {
      for (const st of SEARCH_TARGETS) {
        const query = Buffer.from(
          `M-SEARCH * HTTP/1.1\r\nHOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`,
        );
        socket.send(query, SSDP_PORT, SSDP_ADDRESS);
      }
    });
    setTimeout(() => {
      try { socket.close(); } catch { /* already closed */ }
      resolve([...locations]);
    }, timeoutMs);
  });
}

function request(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    // A fresh connection per call: many routers close the socket after each
    // answer, and a reused keep-alive socket then fails with "socket hang up"
    const req = http.request(url, { method, headers: { ...headers, Connection: "close" }, timeout: 5000, agent: false }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: data }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

/** The WAN connection service (type + absolute control URL) of a gateway description. */
async function wanService(location) {
  const { body } = await request(location);
  const services = body.split(/<service>/i).slice(1);
  for (const service of services) {
    const type = /<serviceType>\s*([^<]+?)\s*<\/serviceType>/i.exec(service)?.[1];
    const control = /<controlURL>\s*([^<]+?)\s*<\/controlURL>/i.exec(service)?.[1];
    if (type && control && /WAN(IP|PPP)Connection/.test(type)) {
      return { type, control: new URL(control, location).toString() };
    }
  }
  return null;
}

async function soap(service, action, args) {
  const params = Object.entries(args).map(([k, v]) => `<${k}>${v}</${k}>`).join("");
  const body =
    `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ` +
    `s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>` +
    `<u:${action} xmlns:u="${service.type}">${params}</u:${action}></s:Body></s:Envelope>`;
  const res = await request(service.control, {
    method: "POST",
    headers: {
      "Content-Type": 'text/xml; charset="utf-8"',
      SOAPAction: `"${service.type}#${action}"`,
      "Content-Length": Buffer.byteLength(body),
    },
    body,
  });
  if (res.status !== 200) {
    const code = /<errorCode>(\d+)<\/errorCode>/.exec(res.body)?.[1];
    const text = /<errorDescription>([^<]*)<\/errorDescription>/.exec(res.body)?.[1];
    throw new Error(`${action} failed (${code ?? res.status}${text ? ` ${text}` : ""})`);
  }
  return res.body;
}

async function main() {
  const [mode, lanIp] = process.argv.slice(2);
  if (mode !== "open" && mode !== "close") throw new Error("usage: upnp-ports.mjs open <lan-ip> | close");
  if (mode === "open" && !/^\d{1,3}(\.\d{1,3}){3}$/.test(lanIp ?? "")) throw new Error("a LAN IPv4 address is required");

  const locations = await discover();
  let service = null;
  let router = "";
  for (const location of locations) {
    try {
      service = await wanService(location);
    } catch { /* not a gateway description */ }
    if (service) { router = new URL(location).host; break; }
  }
  if (!service) {
    return print({ ok: false, externalIp: "", router: "", mapped: [], error: "No UPnP gateway answered (UPnP is off on this router, or the network blocks it)." });
  }

  let externalIp = "";
  try {
    const xml = await soap(service, "GetExternalIPAddress", {});
    externalIp = /<NewExternalIPAddress>([^<]*)<\/NewExternalIPAddress>/.exec(xml)?.[1] ?? "";
  } catch { /* some routers refuse this query */ }

  const mapped = [];
  const errors = [];
  for (const { protocol, port } of PORTS) {
    try {
      if (mode === "close") {
        try {
          await soap(service, "DeletePortMapping", { NewRemoteHost: "", NewExternalPort: port, NewProtocol: protocol });
          mapped.push(`${protocol} ${port} removed`);
        } catch (error) {
          if (!/\(714\b/.test(error.message)) throw error; // @note 714 NoSuchEntryInArray: nothing to remove
        }
        continue;
      }
      const mapping = {
        NewRemoteHost: "", NewExternalPort: port, NewProtocol: protocol, NewInternalPort: port,
        NewInternalClient: lanIp, NewEnabled: 1, NewPortMappingDescription: DESCRIPTION,
      };
      try {
        await soap(service, "AddPortMapping", { ...mapping, NewLeaseDuration: 0 });
      } catch {
        // Some routers only accept leases with an expiry (IGD v2): one week, renewed at every start
        await soap(service, "AddPortMapping", { ...mapping, NewLeaseDuration: 604800 });
      }
      mapped.push(`${protocol} ${port}`);
    } catch (error) {
      errors.push(`${protocol} ${port}: ${error.message}`);
    }
  }
  print({ ok: errors.length === 0, externalIp, router, mapped, error: errors.join("; ") });
}

main().catch((error) => print({ ok: false, externalIp: "", router: "", mapped: [], error: error.message }));
