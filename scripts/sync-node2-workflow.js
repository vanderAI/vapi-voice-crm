#!/usr/bin/env node
/**
 * Copies lib/n8n_node2_js_cleaning.js into Node ID 2 in the offline workflow JSON (strips module.exports, appends n8n return).
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const libPath = path.join(root, 'lib', 'n8n_node2_js_cleaning.js');

const wfPath = path.join(root, 'workflows', 'qualified-callback.json');

let code = fs.readFileSync(libPath, 'utf8');
code = code.replace(/\r\n/g, '\n').replace(/\nmodule\.exports[\s\S]*$/, '\n');
code +=
  '\nreturn runCleaningNode($json, typeof $env !== "undefined" && $env !== null ? $env : {});\n';

const wf = JSON.parse(fs.readFileSync(wfPath, 'utf8'));
const node = wf.nodes.find((n) => String(n.id) === '2' && n.name === 'JS Cleaning & Regex');
if (!node) throw new Error(`Workflow Node 2 JS Cleaning & Regex not found in ${wfPath}`);
node.parameters.jsCode = code;
fs.writeFileSync(wfPath, JSON.stringify(wf, null, 2) + '\n');
console.log(`Updated ${path.relative(root, wfPath)} Node 2 jsCode from lib/n8n_node2_js_cleaning.js`);
