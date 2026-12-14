/*
 * Host gateway for the Mac test stack (docker/compose.mac.yml).
 *
 * Docker does not publish ports of a container whose only network is
 * `internal: true`, so the site cannot expose 127.0.0.1:3111 by itself without
 * also getting outbound access. This forwarder is the only container on both
 * the internal network and the publishable edge network: it passes each TCP
 * connection to the site by name and does nothing else, so the site, MariaDB
 * and the game servers stay without outbound access.
 */
import net from "node:net";

const HOST = process.env.GATEWAY_TARGET_HOST || "site";
const PORT = Number(process.env.GATEWAY_TARGET_PORT || 3000);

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
  .listen(3000, "0.0.0.0", () => console.log(`mac gateway: 0.0.0.0:3000 -> ${HOST}:${PORT}`));
