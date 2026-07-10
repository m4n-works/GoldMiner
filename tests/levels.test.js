const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'js', 'levels.js'), 'utf8');

const COLS = 28, ROWS = 16;
// crude extract of the map arrays
const levels = [];
const re = /name:\s*'([^']+)',[\s\S]*?map:\s*\[([\s\S]*?)\],/g;
let m;
while ((m = re.exec(src))) {
  const rows = [...m[2].matchAll(/'([^']*)'/g)].map(x => x[1]);
  levels.push({ name: m[1], rows });
}

let bad = 0;
levels.forEach((lv, i) => {
  console.log(`\n=== Level ${i + 1}: ${lv.name} (rows=${lv.rows.length}) ===`);
  if (lv.rows.length !== ROWS) { console.log(`  !! row count ${lv.rows.length} != ${ROWS}`); bad++; }
  lv.rows.forEach((r, ri) => {
    if (r.length !== COLS) { console.log(`  !! r${ri}: len=${r.length} "${r}"`); bad++; }
  });

  const g = lv.rows;
  const at = (c, r) => (r < 0 || r >= ROWS || c < 0 || c >= COLS) ? '@' : g[r][c];
  const solidish = ch => ch === '#' || ch === '@';

  const starts = g.join('').split('').filter(ch => ch === '&').length;
  const golds  = g.join('').split('').filter(ch => ch === '$').length;
  const enemies= g.join('').split('').filter(ch => ch === 'X').length;
  const esc    = g.join('').split('').filter(ch => ch === 'S').length;
  console.log(`  start=${starts} gold=${golds} enemy=${enemies} escape=${esc}`);
  if (starts !== 1) { console.log('  !! need exactly one &'); bad++; }
  if (golds === 0) { console.log('  !! no gold'); bad++; }
  if (esc === 0) { console.log('  !! no escape ladder'); bad++; }

  // floating check: gold / enemy / player must be supported
  const supported = (c, r) => {
    const here = at(c, r), below = at(c, r + 1);
    return here === 'H' || here === '-' || below === 'H' || solidish(below);
  };
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const ch = at(c, r);
    if ((ch === '$' || ch === 'X' || ch === '&') && !supported(c, r)) {
      console.log(`  ~ floating '${ch}' at c${c} r${r} (below='${at(c, r + 1)}')`);
    }
  }

  // escape ladder must be standable-on from its bottom
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      if (at(c, r) === 'S' && at(c, r + 1) !== 'S') {
        const below = at(c, r + 1);
        if (!solidish(below) && below !== 'H') {
          console.log(`  ~ escape ladder bottom c${c} r${r} rests on '${below}'`);
        }
      }
    }
  }
});
console.log(`\n${bad === 0 ? 'OK: no hard errors' : 'HARD ERRORS: ' + bad}`);
