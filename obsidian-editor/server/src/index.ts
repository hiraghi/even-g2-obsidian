import { createServer } from "node:http";
import { readConfig } from "./config.js";
import { createApp } from "./app.js";
import { attachMirrorRelay } from "./mirror.js";

const config = readConfig();
const app = createApp({ vaultRoot: config.vaultRoot, token: config.token });
const server = createServer(app);

attachMirrorRelay(server, config.token);

server.listen(config.port, () => {
  console.log(`obsidian vault api listening on port ${config.port}, vaultRoot=${config.vaultRoot}`);
});
