
const fs = require("fs");
const c = JSON.parse(fs.readFileSync("content.json","utf8"));
const cep = JSON.parse(fs.readFileSync("tools/cep_yedek.json","utf8"));
const up = s => String(s||"").toUpperCase();
const isRad = d => /RADYOL/.test(up(d.unit)) || /RADYOLOG/.test(up(d.title)) || /GÖRÜNTÜLEME|GORUNTULEME/.test(up(d.unit));

console.log("=== content.json RADYOLOJI kayitlari ===");
const rads = c.directory.filter(isRad);
console.log("adet:", rads.length);
for (const d of rads) console.log(`  ${d.id} | ${d.name} | ${d.unit} | ${d.title||""} | ${d.group} | hasMobile=${d.hasMobile} | phone=${d.phone||""} ${d.phone2||""}`);

console.log("\n=== cep_yedek RADYOLOJI ===");
for (const r of cep.filter(isRad)) console.log(`  ${r.id} | ${r.name} | ${r.unit} | ${r.group} | ${r.mobile} | ${r.dugme}`);

console.log("\n=== isim arama (content.json) ===");
for (const n of ["UMUT","SAİT","SAIT","CAHİT","CAHIT","HALİT","HALIT","FARUK","MEHMETHAN","METHAN","HAN "]) {
  const h = c.directory.filter(d => up(d.name).includes(n));
  if (h.length) console.log("  " + n + ": " + h.map(x=>x.name+"("+x.id+","+(x.unit||"")+")").join(" | "));
}
console.log("\n=== isim arama (cep_yedek) ===");
for (const n of ["UMUT","SAİT","SAIT","CAHİT","CAHIT","HALİT","HALIT","FARUK","MEHMETHAN","HAN "]) {
  const h = cep.filter(d => up(d.name).includes(n));
  if (h.length) console.log("  " + n + ": " + h.map(x=>x.name+"("+x.id+","+(x.unit||"")+","+x.mobile+")").join(" | "));
}
console.log("\n=== en yuksek d-id ===");
const ids = c.directory.map(d=>d.id).filter(x=>/^d\d+$/.test(x)).map(x=>+x.slice(1));
console.log("max:", Math.max(...ids), "adet:", ids.length);
