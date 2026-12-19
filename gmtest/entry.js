// Harness entry: exposes the real GM panel module (and config) to the test page. Bundled by esbuild into gmtest.js.
// Run: see README.md in this folder.
import { GmPanel, probeGmLevel } from '../src/ui/gm/gmpanel.js';
import { config } from '../src/app/config.js';
window.__gm = { GmPanel, config, probeGmLevel };