/**
 * tools/apps_script_trigger.gs içindeki site ↔ tablo eşitlemesinin sahte
 * Google E-Tablo ortamında testi.
 *
 * Çalıştırma: node tests/apps_script_sync.test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const script = fs.readFileSync(path.join(__dirname, "..", "tools", "apps_script_trigger.gs"), "utf8");

function clone(value) {
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(clone);
  return value;
}
function colToIndex(letters) {
  let n = 0;
  for (const char of letters) n = n * 26 + (char.charCodeAt(0) - 64);
  return n - 1;
}
function parseA1(a1) {
  const match = a1.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
  if (!match) throw new Error(`Geçersiz aralık: ${a1}`);
  return {
    r1: Number(match[2]) - 1,
    c1: colToIndex(match[1]),
    r2: match[4] ? Number(match[4]) - 1 : Number(match[2]) - 1,
    c2: match[3] ? colToIndex(match[3]) : colToIndex(match[1]),
  };
}

class Sheet {
  constructor(name, rows, maxCols) {
    this.name = name;
    this.values = rows.map((row) => row.map(clone));
    this.maxCols = maxCols || Math.max(2, ...this.values.map((row) => row.length));
  }
  getName() { return this.name; }
  getDataRange() { return this.range(0, 0, this.values.length, this.maxCols); }
  getRange(a, b, c, d) {
    if (typeof a === "string") {
      const p = parseA1(a);
      return this.range(p.r1, p.c1, p.r2 - p.r1 + 1, p.c2 - p.c1 + 1);
    }
    return this.range(a - 1, b - 1, c || 1, d || 1);
  }
  range(row, col, rows, cols) {
    const sheet = this;
    return {
      getValues() {
        const out = [];
        for (let i = 0; i < rows; i += 1) {
          const line = [];
          for (let j = 0; j < cols; j += 1) {
            const src = sheet.values[row + i] || [];
            line.push(clone(src[col + j] === undefined ? "" : src[col + j]));
          }
          out.push(line);
        }
        return out;
      },
      setValues(next) {
        if (next.length !== rows || next.some((line) => line.length !== cols)) {
          throw new Error("Aralık boyutu uyuşmuyor");
        }
        for (let i = 0; i < rows; i += 1) {
          while (sheet.values.length <= row + i) sheet.values.push([]);
          for (let j = 0; j < cols; j += 1) sheet.values[row + i][col + j] = clone(next[i][j]);
        }
      },
      setValue(value) { this.setValues([[value]]); },
    };
  }
}

const date = (month, day) => new Date(Date.UTC(2026, month - 1, day));
const baseTeam = () => [
  { name: "Ali Veli", shift: "08–16", note: "MR" },
  { name: "Ayşe Kaya", shift: "08–16", note: "BT" },
  { name: "Mehmet Can", shift: "16–24", note: "" },
  { name: "Zeynep Ak", shift: "24–08", note: "" },
];
const content = {
  updatedAt: "2026-12-01T12:00:00.000Z",
  days: {
    "2026-12-01": { team: baseTeam(), meal: { text: "", updatedAt: 0 } },
    "2026-12-02": { team: baseTeam(), meal: { text: "", updatedAt: 0 } },
    "2026-12-03": { team: baseTeam(), meal: { text: "", updatedAt: 0 } },
  },
};

function createSheet(name) {
  const rows = Array.from({ length: 14 }, () => []);
  rows[0] = ["Vardiya", "Cihaz", date(12, 1), date(12, 2), date(12, 3)];
  rows[1] = ["08:00 - 16:00", "MR", "ALİ VELİ", "ALİ VELİ", "ALİ VELİ"];
  rows[2] = ["", "BT", "AYŞE KAYA", "AYŞE KAYA", "AYŞE KAYA"];
  rows[3] = ["", "RÖNT-PORT"];
  rows[4] = ["", "RÖNTGEN"];
  rows[5] = ["", "RÖNT-MAMO"];
  rows[6] = ["08:00-16:00"];
  rows[7] = ["16:00 - 24:00", "", "MEHMET CAN", "MEHMET CAN", "MEHMET CAN"];
  rows[8] = [""];
  rows[9] = ["24:00 - 08:00", "", "ZEYNEP AK", "ZEYNEP AK", "ZEYNEP AK"];
  rows[12] = ["Vardiya", "Cihaz"]; // sonraki (tarihsiz) şablon bloğu
  return new Sheet(name, rows, 9);
}

const sheets = [
  new Sheet("_senkron", [["sheetUpdatedAtMs", 1000]], 2),
  createSheet("2026 ARALIK"),
];
const spreadsheet = {
  getSheets() { return sheets; },
  getSheetByName(name) { return sheets.find((sheet) => sheet.name === name) || null; },
  insertSheet(name) { const sheet = new Sheet(name, [[]], 2); sheets.push(sheet); return sheet; },
  getSpreadsheetTimeZone() { return "UTC"; },
};

let currentContent = content;
let dispatchCalls = 0;
let now = new Date("2026-12-02T12:00:00Z");
const context = {
  console: { log() {}, error: console.error },
  Date, Math, JSON, Set, Map, Error, Object, Array, String, Number, Boolean, RegExp,
  SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet, openById: () => spreadsheet },
  Utilities: {
    DigestAlgorithm: { SHA_256: "SHA_256" },
    Charset: { UTF_8: "UTF-8" },
    formatDate(value, tz, format) {
      if (format !== "yyyy-MM-dd") throw new Error(`Beklenmeyen tarih biçimi: ${format}`);
      return value.toISOString().slice(0, 10);
    },
    computeDigest(algorithm, value) {
      return Array.from(crypto.createHash("sha256").update(value, "utf8").digest());
    },
  },
  UrlFetchApp: {
    fetch(url) {
      if (url.includes("content.json")) {
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(currentContent) };
      }
      if (url.includes("/dispatches")) {
        dispatchCalls += 1;
        return { getResponseCode: () => 204, getContentText: () => "" };
      }
      throw new Error(`Beklenmeyen URL: ${url}`);
    },
  },
  PropertiesService: {
    getScriptProperties: () => ({ getProperty: (key) => (key === "GITHUB_TOKEN" ? "test" : null) }),
  },
  ScriptApp: {
    getProjectTriggers: () => [],
    deleteTrigger() {},
    newTrigger: () => ({ timeBased() { return this; }, everyMinutes() { return this; }, create() {} }),
  },
};
vm.createContext(context);
vm.runInContext(script, context, { filename: "apps_script_trigger.gs" });
context.panoNow_ = () => now;

const aralik = () => sheets.find((sheet) => sheet.name === "2026 ARALIK");
const cell = (row, col) => aralik().values[row - 1][col - 1];
const sync = () => sheets.find((sheet) => sheet.name === "_senkron").values;
const setCell = (row, col, value) => { aralik().values[row - 1][col - 1] = value; };
function deepClone(value) { return JSON.parse(JSON.stringify(value)); }

const checks = [];
function check(name, condition, detail) {
  checks.push(Boolean(condition));
  if (!condition) console.error(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
}

// 1) Eşit içerik: yalnızca özet (B2) yazılır, ekip hücreleri değişmez.
const before = JSON.stringify(aralik().values);
context.panoSenkronTetikle();
check("eşit: GitHub tetiklendi", dispatchCalls === 1, String(dispatchCalls));
check("eşit: ekip hücreleri değişmedi", JSON.stringify(aralik().values) === before);
check("eşit: B2 özeti yazıldı", /^[0-9a-f]{64}$/.test(String(sync()[1][1])), String(sync()[1][1]));
const baseline1 = String(sync()[1][1]);

// 2) Sitede 2 Aralık ekibi değişti: tabloya yazılmalı.
const siteChanged = deepClone(content);
siteChanged.days["2026-12-02"].team[0].name = "Veli Deneme";
siteChanged.updatedAt = "2026-12-02T13:00:00.000Z";
currentContent = siteChanged;
context.panoSenkronTetikle();
check("site değişikliği: MR hücresi yazıldı", cell(2, 4) === "VELİ DENEME", String(cell(2, 4)));
check("site değişikliği: diğer gün korundu", cell(2, 3) === "ALİ VELİ", String(cell(2, 3)));
check("site değişikliği: B2 güncellendi", String(sync()[1][1]) !== baseline1);
check("site değişikliği: B3 sürüm zamanı yazıldı", Number(sync()[2][1] || 0) > 0, String(sync()[2][1]));

// 3) Tabloda elle değişiklik: site eski olsa bile üzerine yazılmamalı.
setCell(3, 5, "SHEET EDİT");
const baselineBeforeSheet = String(sync()[1][1]);
context.panoSenkronTetikle();
check("tablo değişikliği: hücre korundu", cell(3, 5) === "SHEET EDİT", String(cell(3, 5)));
check("tablo değişikliği: özet değişmedi", String(sync()[1][1]) === baselineBeforeSheet);

// 4) Tablo değişikliği geri alınıp eşitlenince yalnızca yemek/not değişimi tabloyu yazmamalı.
setCell(3, 5, "AYŞE KAYA");
context.panoSenkronTetikle();
const baselineMeal = String(sync()[1][1]);
const b3Meal = Number(sync()[2][1] || 0);
const beforeMeal = JSON.stringify(aralik().values);
const mealOnly = deepClone(siteChanged);
mealOnly.updatedAt = "2026-12-02T14:00:00.000Z";
mealOnly.days["2026-12-02"].meal = { text: "Mercimek", updatedAt: 1 };
currentContent = mealOnly;
context.panoSenkronTetikle();
check("yemek değişikliği: tablo hücreleri değişmedi", JSON.stringify(aralik().values) === beforeMeal);
check("yemek değişikliği: özet değişmedi", String(sync()[1][1]) === baselineMeal);
check("yemek değişikliği: B3 değişmedi", Number(sync()[2][1] || 0) === b3Meal);

const failed = checks.filter((ok) => !ok).length;
if (failed) {
  console.error(`${failed}/${checks.length} kontrol başarısız`);
  process.exit(1);
}
console.log(`Apps Script eşitleme testleri: ${checks.length}/${checks.length} OK`);
