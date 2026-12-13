
const fs = require("fs");
const raw0 = fs.readFileSync("content.json", "utf8");
console.log("literal non-ascii:", raw0.includes("Ü") || raw0.includes("Ğ"), "| ends nl:", raw0.endsWith("\n"), "| indent2:", raw0.includes('\n  "version"'));

const c = JSON.parse(raw0);
const NEW = [
  { id: "d1356", name: "CAHİT K.", mobile: "0532 410 34 67" },
  { id: "d1357", name: "MEHMETHAN", mobile: "0539 261 60 71" },
  { id: "d1358", name: "ÖMER FARUK", mobile: "0505 145 32 44" },
  { id: "d1359", name: "UMUT", mobile: "0507 150 00 21" },
  { id: "d1360", name: "SAİT", mobile: "0542 767 58 68" },
];
const have = new Set(c.directory.map((d) => d.id));
let added = 0;
for (const n of NEW) {
  if (have.has(n.id)) continue;
  c.directory.push({ id: n.id, name: n.name, phone: "", phone2: "", unit: "RADYOLOJİ", title: "", group: "Hekimler", fav: false, hasMobile: true });
  added++;
}

const NAMES = { Cahit: "Cahit K.", Mehmethan: "MehmetHan", "Ayça": "Ayça G.", Burhan: "Burhan B.", "Ömer Faruk": "Ömer Faruk", Mehmet: "Mehmet Ü.", Burcu: "Burcu Y.", "Hüseyin": "Hüseyin", Halit: "Halit" };
let renamed = 0;
for (const key of Object.keys(c.days)) {
  if (!key.startsWith("2026-12-")) continue;
  const doc = c.days[key].doctor;
  if (doc && NAMES[doc.name]) { doc.name = NAMES[doc.name]; renamed++; }
}
c.updatedAt = new Date().toISOString();
fs.writeFileSync("content.json", JSON.stringify(c, null, 2) + "\n", "utf8");

const y = JSON.parse(fs.readFileSync("tools/cep_yedek.json", "utf8"));
const yHave = new Set(y.map((r) => r.id));
let yAdded = 0;
for (const n of NEW) {
  if (yHave.has(n.id)) continue;
  y.push({ id: n.id, name: n.name, unit: "RADYOLOJİ", group: "Hekimler", mobile: n.mobile, dugme: "phone" });
  yAdded++;
}
fs.writeFileSync("tools/cep_yedek.json", JSON.stringify(y, null, 2) + "\n", "utf8");
console.log("rehber +" + added, "| gun adi " + renamed, "| cep_yedek +" + yAdded + " (toplam " + y.length + ")");
