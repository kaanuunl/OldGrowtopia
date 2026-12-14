/** Start the C++ game engine (GAME_SERVER=cpp, the default). */
const path = require('node:path');
const fs = require('node:fs');
if(!process.env.GAME_SERVER){for(const name of ['.env.local','.env']){const file=path.join(__dirname,'..',name);if(!fs.existsSync(file))continue;const match=fs.readFileSync(file,'utf8').match(/^\s*GAME_SERVER\s*=\s*[\"']?([a-z]+)[\"']?\s*$/mi);if(match){process.env.GAME_SERVER=match[1];break;}}}
const engine = (process.env.GAME_SERVER || 'cpp').toLowerCase();
if (engine === 'cpp') require('./server-legacy.cjs');
else {console.error(`Unsupported server engine: ${engine} (use cpp, or dev through ecosystem.config.cjs)`);process.exitCode=1;}
