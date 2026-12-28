// Restore the demo participants to demo/seed.json (bot state and audit log are kept).
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';

fs.rmSync(path.join(config.folderData, 'demo.json'), { force: true });
console.log('Demo data restored.');
