/*
 * Gateway for the Cloudflare named tunnel (docker-compose.domain.yml).
 *
 * The tunnel's routes are managed in the Cloudflare dashboard and point to
 * http://localhost:3000. The tunnel container shares THIS container's network,
 * where this forwarder listens on 127.0.0.1:3000 and passes every connection to
 * the site container by name. Restarting or recreating the site therefore never
 * strands the tunnel (a container that shares another container's network
 * loses it when that container restarts). HTTP headers pass through untouched,
 * so the site still sees Cloudflare's client address headers.
 */
import net from "node:net";

const HOST = process.env.TUNNEL_TARGET_HOST || "site";
const PORT = Number(process.env.TUNNEL_TARGET_PORT || 3000);

net
  .createServer((client) => {
    const upstream = net.connect(PORT, HOST);
    client.pipe(upstream).pipe(client);
    const close = () => {
      client.destroy();
      upstream.destroy();
    };
    client.on("error", close);
    upstream.on("error", close);
    client.on("close", close);
    upstream.on("close", close);
  })
  .listen(3000, "127.0.0.1", () => console.log(`tunnel gateway: 127.0.0.1:3000 -> ${HOST}:${PORT}`));
