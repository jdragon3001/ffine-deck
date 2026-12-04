// Builds the app's web part into www/. React, esbuild, the picker and the deck's drawing all come from the plugin, and
// its page styles too, so the phone and the setup page stay one design.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.join(ROOT, '..', 'com.jacc.claudedeck.sdPlugin');
const require = createRequire(path.join(PLUGIN, 'package.json'));
const esbuild = require('esbuild');
const WWW = path.join(ROOT, 'www');

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });
const modules = path.join(PLUGIN, 'node_modules');
await esbuild.build({ entryPoints: [path.join(ROOT, 'src', 'main.jsx')], bundle: true, minify: true, format: 'iife', jsx: 'automatic', target: 'safari16',
  alias: { react: path.join(modules, 'react'), 'react-dom': path.join(modules, 'react-dom') },
  define: { 'process.env.NODE_ENV': '"production"' }, outfile: path.join(WWW, 'app.js') });
const styles = fs.readFileSync(path.join(PLUGIN, 'setup', 'page.html'), 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
fs.writeFileSync(path.join(WWW, 'app.css'), styles + fs.readFileSync(path.join(ROOT, 'src', 'phone.css'), 'utf8'));
fs.copyFileSync(path.join(ROOT, 'src', 'index.html'), path.join(WWW, 'index.html'));
fs.copyFileSync(path.join(PLUGIN, 'images', 'logo.svg'), path.join(WWW, 'logo.svg'));
