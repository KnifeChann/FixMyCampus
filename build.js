const fs = require('node:fs');
const path = require('node:path');
const dist = path.dirname(require.resolve('chart.js'));
fs.mkdirSync('public/vendor', {recursive:true});
fs.copyFileSync(path.join(dist,'chart.umd.js'),'public/vendor/chart.js');
