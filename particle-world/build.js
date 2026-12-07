// build.js — fabrique dist/particle-world.html : un seul fichier autonome (double-clic, sans serveur).
// Usage : node build.js
const fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const order = ['world', 'fx', 'physics', 'fluid', 'reactionEngine', 'temperature', 'simulation', 'particleRenderer', 'tools', 'worldgen', 'player', 'storage', 'main'];
const code = order.map(n => `// ---- ${n}.js ----\n` + src(`src/${n}.js`)
  .replace(/^import .*$/gm, '')
  .replace(/^export (const|let|function|async function)/gm, '$1')).join('\n');
// garde-fou : deux modules ne doivent pas déclarer le même nom au premier niveau (le bundle les fusionne)
const seen = {};
for (const n of order) for (const line0 of src(`src/${n}.js`).split('\n')) { const line = line0.replace(/\s\/\/.*$/, '');
  const m = line.match(/^(?:export )?(?:const|let|var|function|async function)\s+([A-Za-z_$][\w$]*)/); if (!m) continue;
  const names = [m[1], ...(/^(?:export )?(?:const|let)\s/.test(line) && !/=>|\(/.test(line) ? [...line.matchAll(/,\s*([A-Za-z_$][\w$]*)\s*(?==|,|;)/g)].map(x => x[1]) : [])];
  for (const nm of names) { if (seen[nm] && seen[nm] !== n) throw new Error(`Nom en double "${nm}" : ${seen[nm]}.js et ${n}.js`); seen[nm] = n; }
}
const data = { materials: JSON.parse(src('src/data/materials.json')), reactions: JSON.parse(src('src/data/reactions.json')) };
const html = src('index.html').replace('<script type="module" src="src/main.js"></script>',
  () => `<script>\nwindow.__PW_DATA__=${JSON.stringify(data)};\n(()=>{\n${code}\n})();\n</script>`);
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist/particle-world.html'), html);
console.log('OK dist/particle-world.html', (html.length / 1024).toFixed(0) + ' Ko');
