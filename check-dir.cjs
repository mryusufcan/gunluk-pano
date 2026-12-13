
const c = require("./content.json");
const names = ["BURCU","MEHMET","ÖMER FARUK","OMER FARUK","BURHAN","CAHİT","CAHIT","AYÇA","AYCA","HÜSEYİN","HUSEYIN","HALİT","HALIT"];
const rad = c.directory.filter(d => (d.unit||"").toUpperCase().includes("RADYOLOJ") || (d.title||"").toUpperCase().includes("RADYOLOJ") || (d.group||"")==="Hekimler");
console.log("RADYOLOJI/Hekimler kayit:", rad.length);
for (const n of names) {
  const hit = c.directory.filter(d => (d.name||"").toUpperCase().includes(n));
  console.log("  " + n + " -> " + hit.map(h => h.name + " [" + h.group + "|" + h.unit + "|hücre:" + h.phone + "|mobil:" + h.hasMobile + "]").join(" ;; "));
}
console.log("--- grup sayilari ---");
const groups = {};
for (const d of c.directory) groups[d.group] = (groups[d.group]||0)+1;
console.log(JSON.stringify(groups));
