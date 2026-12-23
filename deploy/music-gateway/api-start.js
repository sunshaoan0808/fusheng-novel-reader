'use strict';
/* Minimal standalone upstream: skip app.js generateConfig (can hang offline/private tmp) and version check.
 * Public endpoints work without anonymous token; gateway normalizes/whitelists. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tokenFile = path.join(os.tmpdir(), 'anonymous_token');
try { fs.writeFileSync(tokenFile, '', { flag: 'wx', mode: 0o600 }); } catch {}
const { serveNcmApi } = require('@neteasecloudmusicapienhanced/api/server');
const port = Number(process.env.PORT || 8796);
const host = process.env.HOST || '127.0.0.1';
serveNcmApi({ checkVersion: false, port, host });
