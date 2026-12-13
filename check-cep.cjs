
const fs = require("fs");
const cep = JSON.parse(fs.readFileSync("tools/cep_yedek.json","utf8"));
const names = ["CAHİT","MEHMETHAN","MEHMET HAN","AYÇA","BURHAN","ÖMER FARUK","MEHMET","BURCU","HÜSEYİN","HALİT"];
console.log("=== cep_yedek.json (sifreli rehberin kaynagi) ===");
for (const n of names) {
  const hits = cep.filter(r => String(r.name||"").toUpperCase().includes(n));
  for (const h of hits) {
    const rad = /RADYOL|RADYOLOG|TIBBİ GÖRÜNTÜLEME|GÖRÜNTÜLEME/i.test((h.unit||"")+(h.group||""));
    console.log((rad?"[RAD] ":"      ") + h.id + " " + h.name + " | " + h.unit + " | " + h.mobile);
  }
}
console.log("=== Radyoloji/Goruntuleme grubundaki tum doktorlar ===");
for (const r of cep.filter(r => /RADYOL|RADYOLOG|TIBBİ GÖRÜNTÜLEME|GÖRÜNTÜLEME/i.test((r.unit||"")+(r.group||"")))) {
  console.log(r.id, r.name, "|", r.unit, "|", r.group, "|", r.mobile);
}
