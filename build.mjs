// src/*.js 와 지시문을 dist/index.html 한 파일로 합친다.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const MODULES = ['transcript', 'prompt', 'checker', 'store', 'api', 'ui'];
const read = (p) => readFileSync(p, 'utf8');

function stripModuleSyntax(code) {
  return code
    .split('\n')
    .filter((line) => !/^import .*;\s*$/.test(line))
    .map((line) => line.replace(/^export /, ''))
    .join('\n');
}

function loadExamples() {
  const path = 'examples/examples.json';
  if (!existsSync(path)) return [];
  return JSON.parse(read(path)).map((ex) => ({
    ...ex,
    transcript: read(`examples/${ex.transcript}`),
    records: ex.records ? read(`examples/${ex.records}`) : '',
  }));
}

const parts = [
  `const INSTRUCTIONS = ${JSON.stringify(read('src/instructions.md'))};`,
  `const EXAMPLES = ${JSON.stringify(loadExamples())};`,
  ...MODULES.map((m) => `// ---- ${m}.js ----\n${stripModuleSyntax(read(`src/${m}.js`))}`),
];
const app = `<script type="module">\n${parts.join('\n')}\n</script>`;
const html = read('src/index.template.html').replace('/*__APP__*/', () => app);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
console.log('dist/index.html 생성');
