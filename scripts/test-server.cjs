/** Exercise the C++ game engine (GAME_SERVER=cpp, the default). */
const { spawn } = require('node:child_process');
const path = require('node:path');
const engine = (process.env.GAME_SERVER || 'cpp').toLowerCase();

if (engine !== 'cpp') {
  console.error(`Unsupported test server engine: ${engine} (test:server requires cpp)`);
  process.exitCode = 1;
} else {
  const args = ['--import', 'tsx', path.join(__dirname, 'test-server-login.mjs')];
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
  child.on('error', error => { console.error(error); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 1; });
}
