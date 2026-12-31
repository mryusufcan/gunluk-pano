/**
 * Günün Panosu — 15 dakikalık harici senkron + site → tablo aktarımı.
 *
 * Kurulum:
 * 1. Google E-Tablo → Uzantılar → Apps Script
 * 2. Bu dosyayı projeye ekleyip yapıştırın.
 * 3. Proje Ayarları → Script özellikleri → GITHUB_TOKEN ekleyin.
 *    Token: fine-grained, yalnızca mryusufcan/gunluk-pano, Actions: Read and write.
 * 4. kurPanoTetikleyicisi() fonksiyonunu bir kez çalıştırın.
 *
 * Çalışma biçimi:
 * - Site (content.json) ile tablodaki ekip listesi karşılaştırılır.
 * - Yalnızca sitede değişen günler varsa tabloya yazılır; tabloda yapılan
 *   değişikliklerin üzerine yazılmaz.
 * - Sonra GitHub'daki senkron workflow'u tetiklenir; tablo daha yeniyse
 *   tablodaki ekip siteye aktarılır.
 * - _senkron!B3: bu betiğin yazdığı son tablo sürüm zamanı (ms); sync_schedule.py bunu okur.
 * - _senkron!B2: son eşitlenen ekip özeti (SHA-256).
 *   (B1 eski betikle uyumluluk için okunur ama bu betik tarafından yazılmaz.)
 */

const GH_OWNER = "mryusufcan";
const GH_REPO = "gunluk-pano";
const GH_WORKFLOW = "sync-schedule.yml";
const GH_REF = "main";
const SHEET_ID = "10-i9GBdUwCZ2XWA1IylaA5V5EgxPQG3BzGmemyJT-5I";
const CONTENT_URL = `https://raw.githubusercontent.com/${GH_OWNER}/${GH_REPO}/${GH_REF}/content.json`;
const CONTENT_URL_FALLBACK = `https://${GH_OWNER}.github.io/${GH_REPO}/content.json`;

const DEVICES = ["MR", "BT", "RÖNT-PORT", "RÖNTGEN", "RÖNT-MAMO"];
const MONTHS = {
  OCAK: 1, ŞUBAT: 2, MART: 3, NİSAN: 4, MAYIS: 5, HAZİRAN: 6,
  TEMMUZ: 7, AĞUSTOS: 8, EYLÜL: 9, EKİM: 10, KASIM: 11, ARALIK: 12,
};
const WINDOW_BACK = 10;
const WINDOW_FORWARD = 70;
const SHIFT_ORDER = { "08–16": 0, "16–24": 1, "24–08": 2 };
const NAME_ALIASES = { "mert arslan": "mert aslan" };
const STOP_WORDS = new Set([
  "CUMARTESİ", "PAZAR", "PAZARTESİ", "SALI", "ÇARŞAMBA", "PERŞEMBE", "CUMA",
  "GECE", "SABAH", "AKŞAM", "ÇIKIŞ", "GİRİŞ", "SAAT", "ÇALIŞMA", "GÜN", "SAYISI",
  "YIL", "İSİM", "AYLIK", "TOPLAM", "NOT", "UYARI", "KONTROL", "BAYRAM", "TATİL",
  "İZİN", "RAPOR", "RENKLER", "ANLAMLARI", "CİHAZ", "GECECİ", "SABAHÇI", "AKŞAMCI", "SAATİ",
]);
const BAD_SUBSTR = [
  "ÇIKIŞ", "ÇALIŞMA", "SAAT", "GÜN SAYISI", "YIL", "İSİM", "RENKLER", "BAYRAM",
  "TATİL", "İZİN", "RAPOR", "TOPLAM", "AYLIK", "GECECİ", "SABAHÇI", "AKŞAMCI",
  "KONTROL", "CİHAZ",
];
const TR_LETTERS = /^[abcçdefgğhıijklmnoöprsştuüvyzABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ ]+$/;

function panoSenkronTetikle() {
  const token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) throw new Error("GITHUB_TOKEN script özelliği eksik");

  let message;
  try {
    message = panoSiteyiTabloyaEsitle_();
  } catch (error) {
    message = "Tablo eşitleme hatası: " + (error && error.stack ? error.stack : error);
    console.error(message);
  }

  githubSenkronTetikle_(token);
  console.log(message);
  console.log("Pano senkronu tetiklendi.");
}

function githubSenkronTetikle_(token) {
  const url =
    `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/actions/workflows/${GH_WORKFLOW}/dispatches`;
  const res = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    payload: JSON.stringify({ ref: GH_REF }),
    muteHttpExceptions: true,
  });

  const code = res.getResponseCode();
  if (code !== 204) {
    throw new Error(`GitHub ${code}: ${res.getContentText()}`);
  }
}

/** 15 dakikalık zaman tetikleyicisini kurar; eski tetikleyicileri temizler. */
function kurPanoTetikleyicisi() {
  const token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) {
    throw new Error("Önce Proje Ayarları → Script özellikleri bölümüne GITHUB_TOKEN ekleyin.");
  }
  ScriptApp.getProjectTriggers()
    .filter((trigger) => trigger.getHandlerFunction() === "panoSenkronTetikle")
    .forEach((trigger) => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger("panoSenkronTetikle").timeBased().everyMinutes(15).create();
  console.log("15 dakikalık senkron tetikleyicisi kuruldu.");
}

function panoNow_() {
  return new Date();
}

function openSheet_() {
  return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SHEET_ID);
}

function fetchSiteContent_() {
  const urls = [CONTENT_URL, CONTENT_URL_FALLBACK];
  let lastError;
  for (let index = 0; index < urls.length; index += 1) {
    try {
      const url = `${urls[index]}${urls[index].indexOf("?") >= 0 ? "&" : "?"}t=${Date.now()}`;
      const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      const code = res.getResponseCode();
      if (code !== 200) throw new Error(`HTTP ${code}`);
      return JSON.parse(res.getContentText());
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("content.json okunamadı");
}

/* ---------------- Eşitleme kararı ---------------- */

function panoSiteyiTabloyaEsitle_() {
  const ss = openSheet_();
  const tz = ss.getSpreadsheetTimeZone() || "Europe/Istanbul";
  const todayKey = Utilities.formatDate(panoNow_(), tz, "yyyy-MM-dd");
  const windowStart = minKey_(addDaysKey_(todayKey, -WINDOW_BACK), `${todayKey.slice(0, 8)}01`);
  const windowEnd = addDaysKey_(todayKey, WINDOW_FORWARD);

  const content = fetchSiteContent_();
  const sheetState = parseSheetSchedule_(ss, tz, windowStart, windowEnd);
  const syncSheet = ensureSyncSheet_(ss);
  const info = readSyncInfo_(syncSheet);

  const siteRaw = {};
  const siteNorm = {};
  const sheetNorm = {};
  const skipped = [];
  const days = content && content.days ? content.days : {};

  Object.keys(days).sort().forEach((day) => {
    if (day < windowStart || day > windowEnd) return;
    const location = sheetState.locations[day];
    if (!location) return;
    const team = Array.isArray(days[day] && days[day].team) ? days[day].team : [];
    const site = normalizeTeam_(team, location);
    const sheet = normalizeTeam_(sheetState.days[day] || [], location);
    if (!site || !sheet) {
      skipped.push(day);
      return;
    }
    siteRaw[day] = team;
    siteNorm[day] = site;
    sheetNorm[day] = sheet;
  });

  const siteHash = hashSchedule_(siteNorm);
  const sheetHash = hashSchedule_(sheetNorm);
  const siteMs = Date.parse(content && content.updatedAt) || 0;

  if (siteHash === sheetHash) {
    if (siteHash !== info.baseline) setBaseline_(syncSheet, siteHash);
    return skipped.length
      ? `Site ve tablo eşit; ${skipped.length} gün tabloya sığmadığı için atlandı: ${skipped.join(", ")}`
      : "Site ve tablo eşit.";
  }

  const sheetChanged = Boolean(info.baseline) && sheetHash !== info.baseline;
  const siteChanged = Boolean(info.baseline) && siteHash !== info.baseline;

  let writeSite = false;
  if (!info.baseline) {
    // İlk çalışma: _senkron!B2 henüz yok; zaman damgalarına göre karar ver.
    writeSite = siteMs >= info.updatedMs;
  } else if (siteChanged && !sheetChanged) {
    writeSite = true;
  } else if (sheetChanged && !siteChanged) {
    writeSite = false;
  } else {
    // İkisi de değişti: daha yeni olan kazanır.
    writeSite = siteMs >= info.updatedMs;
  }

  if (writeSite) {
    const changedDays = [];
    Object.keys(siteNorm).sort().forEach((day) => {
      if (JSON.stringify(siteNorm[day]) === JSON.stringify(sheetNorm[day])) return;
      writeDayToSheet_(ss, sheetState.locations[day], siteRaw[day], siteNorm[day]);
      changedDays.push(day);
    });
    setBaseline_(syncSheet, siteHash);
    setSheetMs_(syncSheet, Date.now());
    const note = skipped.length ? `; atlanan: ${skipped.join(", ")}` : "";
    return `Sitedeki ekip tabloya yazıldı (${changedDays.length} gün: ${changedDays.join(", ")}${note}).`;
  }

  // Tablo daha güncel: ekip hâlâ eskiyse GitHub workflow'u tablodan siteye aktaracak.
  setSheetMs_(syncSheet, Date.now());
  const note = skipped.length ? `; atlanan: ${skipped.join(", ")}` : "";
  return `Tablo daha güncel; site tablodan güncellenecek${note}.`;
}

/* ---------------- _senkron sayfası ---------------- */

function ensureSyncSheet_(ss) {
  let sheet = ss.getSheetByName("_senkron");
  if (!sheet) {
    sheet = ss.insertSheet("_senkron");
    sheet.getRange("A1").setValue("sheetUpdatedAtMs");
  }
  return sheet;
}

function readSyncInfo_(sheet) {
  const values = sheet.getRange("A1:B3").getValues();
  const rawMs = values[2][1] !== "" && values[2][1] != null ? values[2][1] : values[0][1];
  let updatedMs = parseMs_(rawMs);
  const baseline = values[1][1] == null ? "" : String(values[1][1]).trim();
  return { updatedMs, baseline };
}

function parseMs_(raw) {
  if (typeof raw === "number") return raw;
  if (isDateValue_(raw)) return raw.getTime();
  if (raw) return Date.parse(String(raw)) || 0;
  return 0;
}

function setSheetMs_(sheet, ms) {
  sheet.getRange("B3").setValue(ms);
}

function setBaseline_(sheet, hash) {
  sheet.getRange("B2").setValue(hash);
}

/* ---------------- Tabloyu okuma ---------------- */

function parseSheetSchedule_(ss, tz, windowStart, windowEnd) {
  const days = {};
  const strengths = {};
  const locations = {};

  ss.getSheets().forEach((sheet) => {
    const name = String(sheet.getName()).trim();
    const match = name.match(/^(\d{4})\s+(\S+)$/);
    if (!match) return;
    const tabYear = Number(match[1]);
    const tabMonth = MONTHS[name.slice(5).trim().toUpperCase()];
    if (!tabMonth) return;

    const values = sheet.getDataRange().getValues();
    const maxRow = values.length;
    if (!maxRow) return;

    const cell = (row, column) => (row >= 0 && row < maxRow && column < values[row].length ? values[row][column] : "");
    const txt = (row, column) => textValue_(cell(row, column));

    const blocks = [];
    for (let row = 0; row < maxRow; row += 1) {
      if (txt(row, 0).toUpperCase() !== "VARDIYA") continue;
      const dates = {};
      for (let column = 2; column <= 8; column += 1) {
        const key = cellDate_(cell(row, column), tz);
        if (key) dates[column] = key;
      }
      if (Object.keys(dates).length >= 3) blocks.push({ headerRow: row, dates });
    }
    if (!blocks.length) return;

    let summaryStart = maxRow;
    for (let row = blocks[0].headerRow + 1; row < maxRow; row += 1) {
      const probe = `${txt(row, 0)} ${txt(row, 1)} ${txt(row, 2)}`.toUpperCase();
      const c = txt(row, 2).toUpperCase();
      if (probe.indexOf("RENKLER") >= 0 || c === "YIL" || c === "İSİM") {
        summaryStart = row;
        break;
      }
    }

    blocks.forEach((block, index) => {
      const nextHeader = index + 1 < blocks.length ? blocks[index + 1].headerRow : maxRow;
      let boundary = Math.min(nextHeader, summaryStart);
      // Aynı sayfadaki tarihsiz şablon başlığı ("Vardiya") da bloğu bitirir.
      for (let row = block.headerRow + 1; row < boundary; row += 1) {
        if (txt(row, 0).toUpperCase() === "VARDIYA") {
          boundary = row;
          break;
        }
      }
      let lastRow = block.headerRow;
      for (let row = block.headerRow + 1; row < boundary; row += 1) {
        for (let column = 0; column <= 8; column += 1) {
          if (txt(row, column) !== "") {
            lastRow = row;
            break;
          }
        }
      }
      if (lastRow <= block.headerRow) return;

      const slots = { "08–16": { devices: {}, extras: [] }, "16–24": [], "24–08": [] };
      const rowsByDate = {};
      Object.keys(block.dates).forEach((column) => {
        rowsByDate[column] = [];
      });

      let currentShift = "";
      for (let row = block.headerRow + 1; row <= lastRow; row += 1) {
        const a = txt(row, 0);
        const b = txt(row, 1);
        const aUpper = a.toUpperCase();
        const bUpper = b.toUpperCase();
        if (["ÇALIŞMA", "GÜN SAYISI", "AYLIK", "TATİL", "BAYRAM"].some((bad) => aUpper.indexOf(bad) >= 0)) continue;
        if (aUpper === "08:00 - 16:00" || aUpper === "08:00-16:00") currentShift = "08–16";
        else if (aUpper === "16:00 - 24:00" || aUpper === "16:00-24:00") currentShift = "16–24";
        else if (aUpper === "24:00 - 08:00" || aUpper === "24:00-08:00") currentShift = "24–08";

        let note = "";
        if (DEVICES.indexOf(bUpper) >= 0) {
          currentShift = "08–16";
          note = bUpper;
        }
        if (!currentShift || !SHIFT_ORDER.hasOwnProperty(currentShift)) continue;

        if (currentShift === "08–16") {
          if (note) slots["08–16"].devices[note] = row;
          else slots["08–16"].extras.push(row);
        } else {
          slots[currentShift].push(row);
        }

        Object.keys(block.dates).forEach((columnText) => {
          const column = Number(columnText);
          const day = block.dates[column];
          if (day < windowStart || day > windowEnd) return;
          const dayDate = parseKey_(day);
          const strength = dayDate.getUTCFullYear() === tabYear && dayDate.getUTCMonth() + 1 === tabMonth ? 1 : 0;
          const rawName = txt(row, column);
          if (!isPerson_(rawName)) return;
          const person = {
            name: canonicalName_(rawName),
            shift: currentShift,
            note,
          };
          const existing = days[day];
          if (!existing || strength > strengths[day]) {
            days[day] = [person];
            strengths[day] = strength;
            locations[day] = {
              sheetName: name,
              column,
              headerRow: block.headerRow,
              endRow: lastRow,
              slots,
              strength,
              ambiguous: false,
            };
          } else if (strength === strengths[day]) {
            if (!existing.some((item) => item.name === person.name && item.shift === person.shift)) {
              existing.push(person);
            }
            if (locations[day] && (
              locations[day].sheetName !== name ||
              locations[day].column !== column ||
              locations[day].headerRow !== block.headerRow
            )) {
              locations[day].ambiguous = true;
            }
          }
        });
      }
    });
  });

  Object.keys(locations).forEach((day) => {
    if (locations[day].ambiguous) delete locations[day];
  });

  return { days, locations };
}

/* ---------------- Tabloya yazma ---------------- */

function normalizeTeam_(team, location) {
  if (!location || location.ambiguous) return null;
  const list = Array.isArray(team) ? team : [];
  const seen = new Set();
  const deviceUsed = new Set();
  let extraUsed = 0;
  const counts = { "08–16": 0, "16–24": 0, "24–08": 0 };
  const normalized = [];

  for (let index = 0; index < list.length; index += 1) {
    const member = list[index] || {};
    const rawName = String(member.name == null ? "" : member.name).replace(/\s+/g, " ").trim();
    if (!isPerson_(rawName)) return null;
    const shift = normalizeShift_(member.shift);
    if (!shift) return null;
    const note = trUpper_(String(member.note == null ? "" : member.note).replace(/\s+/g, " ").trim());
    const key = `${shift}|${normName_(rawName)}`;
    if (seen.has(key)) return null;
    seen.add(key);

    counts[shift] += 1;
    if (shift === "08–16") {
      if (note) {
        if (DEVICES.indexOf(note) < 0 || deviceUsed.has(note)) return null;
        if (location.slots["08–16"].devices[note] == null) return null;
        deviceUsed.add(note);
      } else {
        extraUsed += 1;
        if (extraUsed > location.slots["08–16"].extras.length) return null;
      }
    } else if (note) {
      // Tablodaki 16–24 ve 24–08 satırlarında not alanı yok.
      return null;
    }
    normalized.push([shift, normName_(rawName), note]);
  }

  if (counts["16–24"] > location.slots["16–24"].length) return null;
  if (counts["24–08"] > location.slots["24–08"].length) return null;
  normalized.sort(compareEntries_);
  return normalized;
}

function normalizeShift_(value) {
  const shift = String(value == null ? "" : value).trim().replace(/[-–—~]/g, "-");
  if (shift === "08-16") return "08–16";
  if (shift === "16-24") return "16–24";
  if (shift === "24-08") return "24–08";
  return "";
}

function compareEntries_(a, b) {
  const order = SHIFT_ORDER[a[0]] - SHIFT_ORDER[b[0]];
  if (order) return order;
  if (a[1] < b[1]) return -1;
  if (a[1] > b[1]) return 1;
  if (a[2] < b[2]) return -1;
  if (a[2] > b[2]) return 1;
  return 0;
}

function hashSchedule_(days) {
  const keys = Object.keys(days).sort();
  const lines = keys.map((day) => `${day}|${JSON.stringify(days[day])}`);
  return sha256Hex_(lines.join("\n"));
}

function sha256Hex_(value) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    value,
    Utilities.Charset.UTF_8
  );
  return bytes.map((byte) => {
    const normalized = byte < 0 ? byte + 256 : byte;
    return (normalized < 16 ? "0" : "") + normalized.toString(16);
  }).join("");
}

function writeDayToSheet_(ss, location, rawTeam, normalized) {
  const sheet = ss.getSheetByName(location.sheetName);
  if (!sheet) throw new Error(`Sayfa bulunamadı: ${location.sheetName}`);

  const firstRow = location.headerRow + 1; // 0 tabanlı
  const rowCount = location.endRow - location.headerRow;
  const values = [];
  for (let index = 0; index < rowCount; index += 1) values.push([""]);

  const put = (row0, value) => {
    const offset = row0 - firstRow;
    if (offset < 0 || offset >= rowCount) throw new Error("Satır aralığı dışında");
    values[offset][0] = value;
  };

  const extraRows = location.slots["08–16"].extras.slice();
  let extraIndex = 0;
  const placed = new Set();
  for (let index = 0; index < rawTeam.length; index += 1) {
    const member = rawTeam[index];
    const shift = normalizeShift_(member.shift);
    if (shift === "08–16") {
      const note = trUpper_(member.note);
      let row;
      if (note) row = location.slots["08–16"].devices[note];
      else {
        row = extraRows[extraIndex];
        extraIndex += 1;
      }
      put(row, trUpper_(String(member.name).trim()));
      placed.add(index);
    }
  }

  ["16–24", "24–08"].forEach((shift) => {
    let slotIndex = 0;
    for (let index = 0; index < rawTeam.length; index += 1) {
      if (placed.has(index)) continue;
      if (normalizeShift_(rawTeam[index].shift) !== shift) continue;
      put(location.slots[shift][slotIndex], trUpper_(String(rawTeam[index].name).trim()));
      placed.add(index);
      slotIndex += 1;
    }
  });

  sheet.getRange(firstRow + 1, location.column + 1, rowCount, 1).setValues(values);
}

/* ---------------- Yardımcılar ---------------- */

function textValue_(value) {
  if (value == null) return "";
  if (isDateValue_(value)) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

function isDateValue_(value) {
  return Object.prototype.toString.call(value) === "[object Date]" && !isNaN(value.getTime());
}

function cellDate_(value, tz) {
  if (isDateValue_(value)) {
    return Utilities.formatDate(value, tz, "yyyy-MM-dd");
  }
  const raw = textValue_(value);
  if (!raw) return "";
  let match = raw.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (match) return validDateKey_(Number(match[3]), Number(match[2]), Number(match[1]));
  match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return validDateKey_(Number(match[1]), Number(match[2]), Number(match[3]));
  return "";
}

function validDateKey_(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return "";
  return date.toISOString().slice(0, 10);
}

function parseKey_(key) {
  const parts = key.split("-").map(Number);
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
}

function addDaysKey_(key, delta) {
  const date = parseKey_(key);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function minKey_(a, b) {
  return a < b ? a : b;
}

function trUpper_(value) {
  return String(value == null ? "" : value)
    .replace(/i/g, "İ")
    .replace(/ı/g, "I")
    .toUpperCase();
}

function trLower_(value) {
  return String(value == null ? "" : value)
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLowerCase();
}

function titleTr_(value) {
  return textValue_(value)
    .split(" ")
    .filter((word) => word)
    .map((word) => word[0] + trLower_(word.slice(1)))
    .join(" ");
}

function canonicalName_(value) {
  const titled = titleTr_(value);
  return NAME_ALIASES[trLower_(titled)] || titled;
}

function normName_(value) {
  return trLower_(canonicalName_(value));
}

function isPerson_(name) {
  if (!name || name.length > 45) return false;
  if (/\d/.test(name)) return false;
  const upper = trUpper_(name);
  if (BAD_SUBSTR.some((bad) => upper.indexOf(bad) >= 0)) return false;
  if (!TR_LETTERS.test(name)) return false;
  const words = name.split(" ").filter((word) => word);
  if (words.length < 2 || words.length > 4) return false;
  if (words.some((word) => STOP_WORDS.has(trUpper_(word)))) return false;
  return true;
}
