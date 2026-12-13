
const fs = require("fs");
const app = fs.readFileSync("app.js", "utf8");
const i = app.indexOf("function doctorDirectoryKey");
console.log(app.slice(i, i + 1400));
const c = JSON.parse(fs.readFileSync("content.json","utf8"));
console.log("--- yeni rehber kayitlari ---");
for (const d of c.directory.filter(d => ["d1356","d1357","d1358","d1359","d1360"].includes(d.id))) console.log(JSON.stringify(d));
console.log("--- aralik ornek adlar ---");
for (const k of ["2026-12-01","2026-12-03","2026-12-06","2026-12-24"]) console.log(k, c.days[k].doctor.name);
const y = JSON.parse(fs.readFileSync("tools/cep_yedek.json","utf8"));
console.log("cep_yedek toplam:", y.length);
for (const d of y.filter(r => ["d1356","d1357","d1358","d1359","d1360"].includes(r.id))) console.log(JSON.stringify(d));
