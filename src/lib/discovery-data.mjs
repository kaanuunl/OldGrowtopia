/** Shared wire response for Next and the direct game listener. LF, no chunking. */
export function discoveryData(env = process.env) {
  const host = env.GAME_PUBLIC_HOST ?? '127.0.0.1';
  const port = env.GAME_PORT ?? '17091';
  const login = env.LOGIN_HOST ?? 'oldgrowtopia.com';
  const raw = (env.GAME_MAINTENANCE ?? '').trim();
  const maintenance = /^(false|0|off|no)$/i.test(raw) ? '' : raw;
  if (maintenance) return [`#maint|${maintenance}`, 'RTENDMARKERBS1001'].join('\n');
  return [
    `server|${host}`, `port|${port}`, 'type|1', 'type2|1', `loginurl|${login}`,
    '#maint|The server is not under maintenance.', '',
    `beta_server|${host}`, `beta_port|${port}`, '', 'beta_type|1',
    'meta|localhost', 'RTENDMARKERBS1001',
  ].join('\n');
}
