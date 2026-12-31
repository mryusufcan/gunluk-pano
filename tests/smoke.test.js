const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(root, "app.js"), "utf8");
const contentJson = JSON.parse(fs.readFileSync(path.join(root, "content.json"), "utf8"));
const robotsTxt = fs.readFileSync(path.join(root, "robots.txt"), "utf8");
const inline = html.replace('<script src="./app.js"></script>', `<script>${appJs}</script>`);

const failures = [];
function check(name, condition, extra = "") {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name} ${extra}`);
  }
}

const pad = (value) => String(value).padStart(2, "0");
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const DAY_MS = 86400000;
function shiftKey(amount) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + amount);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function trDate(key) {
  const [year, month, day] = key.split("-");
  return `${day}.${month}.${year}`;
}

function baseContent() {
  return {
    version: 1,
    updatedAt: "2026-11-15T18:00:00.000Z",
    settings: { title: "Radyoloji Panosu", dept: "Görüntüleme" },
    directory: [
      { id: "d1", name: "Radyoloji Sekreterliği", phone: "1234", unit: "Sekreterya" },
      { id: "d2", name: "Uzm. Dr. Ece Kaya", phone: "8278", unit: "Radyoloji", hasMobile: true },
      { id: "d3", name: "dr.ayşe  yılmaz", phone: "", unit: "Radyoloji", hasMobile: true },
    ],
    days: {
      [TODAY]: {
        team: [
          { id: "a1", name: "Uzm. Dr. Ece Kaya", role: "Radyolog", shift: "08–16", phone: "1234", note: "MR" },
          { id: "a2", name: "Murat Demir", role: "Teknisyen", shift: "16–24", phone: "", note: "BT" },
        ],
        meal: { text: "Mercimek çorbası\nIzgara tavuk\nPilav", updatedAt: 0, img: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" },
      },
    },
    notes: [
      { id: "n1", text: "Saat 15:00 toplantı", author: "Başhekimlik", ts: Date.parse("2026-11-15T12:00:00Z"), pinned: true, done: false },
    ],
    notice: { text: "BT 14:00–16:00 arası bakımda", tone: "warn", updatedAt: Date.parse("2026-11-15T10:00:00Z") },
  };
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

const { webcrypto } = require("crypto");
const PHONE_PASS = "test-sifre";
const PHONE_MAP = { d2: "0532 111 22 33", d3: "0532 111 22 33" };
const b64 = (bytes) => Buffer.from(bytes).toString("base64");

async function encryptFixture(pass) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const base = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await webcrypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const data = await webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(PHONE_MAP)));
  return { v: 1, iterations: 100000, salt: b64(salt), iv: b64(iv), data: b64(data) };
}

let phonesFixture = null;
const getPhonesFixture = () => (phonesFixture = phonesFixture || encryptFixture(PHONE_PASS));

function makeDom({ content = baseContent(), mode = "viewer", failContent = false, github = null, publish = null, draft = null, hour = null, phones = true, shiftPlan = null } = {}) {
  const store = {
    content: JSON.parse(JSON.stringify(content)),
    fail: failContent,
    puts: [],
    github: github || {
      repo: true,
      sha: "sha-123",
      putOk: true,
      putStatus: 200,
    },
  };
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => errors.push(String(error && error.stack ? error.stack : error)));
  virtualConsole.on("error", (...args) => errors.push(args.join(" ")));

  const dom = new JSDOM(inline, {
    url: `http://localhost/gunluk-pano/${mode === "admin" ? "?admin=1" : ""}`,
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      if (hour !== null) {
        const RealDate = window.Date;
        const now = new RealDate(RealDate.now());
        now.setHours(hour, 30, 0, 0);
        class FixedDate extends RealDate {
          constructor(...args) {
            if (args.length) super(...args);
            else super(now.getTime());
          }
        }
        FixedDate.now = () => now.getTime();
        window.Date = FixedDate;
      }
      window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
      window.HTMLElement.prototype.scrollIntoView = function () {};
      window.TextEncoder = TextEncoder;
      window.TextDecoder = TextDecoder;
      window.DecompressionStream = DecompressionStream;
      Object.defineProperty(window, "crypto", { value: webcrypto, configurable: true });
      if (publish) window.localStorage.setItem("pano-publish", JSON.stringify(publish));
      if (draft) window.localStorage.setItem("pano-draft", JSON.stringify(draft));
      if (phones) window.localStorage.setItem("pano-phones", PHONE_PASS);
      if (shiftPlan) window.localStorage.setItem("nobet-listesi-static-v1", JSON.stringify(shiftPlan));
      window.fetch = async (input, init = {}) => {
        const url = String(input);
        if (url.startsWith("https://api.github.com/repos/")) {
          const method = String(init.method || "GET").toUpperCase();
          if (url.includes("/contents/")) {
            if (method === "PUT") {
              store.puts.push({ headers: init.headers || {}, body: JSON.parse(init.body || "{}") });
              return jsonResponse({ content: { path: "content.json" } }, store.github.putOk ? 200 : store.github.putStatus);
            }
            if (!store.github.sha) return jsonResponse({ message: "Not Found" }, 404);
            return jsonResponse({
              sha: store.github.sha,
              ...(store.github.content ? { content: store.github.content } : {}),
            });
          }
          if (!store.github.repo) return jsonResponse({ message: "Not Found" }, 404);
          return jsonResponse({ full_name: "test/repo" });
        }
        if (url.includes("content.json")) {
          if (store.fail) throw new TypeError("ağ yok");
          return jsonResponse(store.content);
        }
        if (url.includes("phones.enc")) {
          return { ok: true, status: 200, json: async () => getPhonesFixture() };
        }
        return jsonResponse({ message: "yok" }, 404);
      };
    },
  });
  return { dom, errors, store };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(condition, timeout = 3000) {
  const started = Date.now();
  while (!condition() && Date.now() - started < timeout) await wait(20);
  return condition();
}

async function boot(options = {}) {
  const instance = makeDom(options);
  await wait(180);
  return instance;
}

function q(doc, selector) {
  return doc.querySelector(selector);
}

function swipe(dom, element, fromX, toX, fromY = 200, toY = 200) {
  const start = new dom.window.Event("touchstart", { bubbles: true });
  Object.defineProperty(start, "touches", { value: [{ clientX: fromX, clientY: fromY }] });
  element.dispatchEvent(start);
  const end = new dom.window.Event("touchend", { bubbles: true });
  Object.defineProperty(end, "changedTouches", { value: [{ clientX: toX, clientY: toY }] });
  element.dispatchEvent(end);
}

async function main() {
  /* ---------- 1. Görüntüleme modu ---------- */
  console.log("\n1) Görüntüleme modu (ekip)");
  let { dom, errors } = await boot({ hour: 12 });
  let doc = dom.window.document;
  check("sayfa hatasız yüklendi", errors.length === 0, errors.join(" | "));
  check("robots.txt arama motorlarını engeller", /User-agent:\s*\*/.test(robotsTxt) && /Disallow:\s*\/gunluk-pano\//.test(robotsTxt));
  check("sayfada noindex meta var", /<meta name="robots" content="noindex, nofollow"/.test(html));
  check("menü fotoğrafı arayüzü kaldırıldı", !html.includes("meal-photo") && !html.includes("Fotoğraf seç"));
  check("veride DECK/DECT telefon etiketi kalmadı", !contentJson.directory.some((item) => /deck|dect/i.test(item.phone || "")));
  check("görüntüleme modu", doc.documentElement.dataset.admin === "0");
  check("tarih başlığı dolu", doc.getElementById("date-title").textContent.trim().length > 5);
  check("hafta şeridi kaldırıldı", !doc.querySelector("#weekstrip"));
  check("hero tarih başlığı", doc.getElementById("date-title").textContent.length > 3);
  check("hero güncelleme satırı ekipte", !doc.getElementById("updated-line").hidden);
  check("ekip içerikten geldi", doc.getElementById("team-list").textContent.includes("Ece Kaya"));
  check("vardiya grubu", doc.querySelectorAll("#team-list details.shift").length === 2);
  check("telefon bağlantısı", Boolean(q(doc, '#team-list a[href^="tel:"]')));
  check("ekip düzenleme düğmesi yok", doc.querySelectorAll("#team-list [data-edit-member]").length === 0);
  check("görev rozeti yok", doc.querySelectorAll("#team-list .role").length === 0);
  check("ekip ekle düğmesi gizli", doc.getElementById("team-actions").hidden);
  check("not formu gizli", doc.querySelector(".composer").hidden);
  check("not işlem düğmesi yok", doc.querySelectorAll("#note-list .note-actions").length === 0);
  check("başlık içerikten", doc.getElementById("brand-title").textContent === "Radyoloji Panosu");
  check("bölüm içerikten", doc.getElementById("brand-dept").textContent === "Görüntüleme");
  check("rehber kaydı var", doc.getElementById("directory-list").textContent.includes("RADYOLOJİ SEKRETERLİĞİ"));
  check("rehber ünvanı sıyrıldı", !doc.getElementById("directory-list").textContent.includes("UZM. DR.") && doc.getElementById("directory-list").textContent.includes("ECE KAYA"));
  check("rehber telefon bağlantısı", Boolean(q(doc, '#directory-list a[href^="tel:"]')));
  check("rehber sayacı", doc.getElementById("directory-count").textContent.includes("3 kişi"));
  check("rehber adı düzenlendi", doc.getElementById("directory-list").textContent.includes("AYŞE YILMAZ"));
  check("rehber telefonu düzenlendi", doc.getElementById("directory-list").textContent.includes("0532 111 22 33"));
  check("kategori çipleri", doc.querySelectorAll("#directory-chips button").length === 19);
  check("kategori bölümleri", doc.querySelectorAll("#directory-list details.directory-group").length === 2);
  doc.querySelector('#directory-chips button[data-group="Hekimler"]').click();
  check("kategori filtresi", doc.querySelectorAll("#directory-list .directory-row").length === 2 && doc.getElementById("directory-list").textContent.includes("AYŞE YILMAZ"));
  check("yönetici çubuğu gizli", doc.getElementById("admin-bar").hidden);
  check("duyuru şeridi görünür", !doc.getElementById("notice").hidden);
  check("duyuru metni", doc.getElementById("notice-text").textContent.includes("bakımda"));
  check("duyuru uyarı tonu", doc.getElementById("notice").classList.contains("notice-warn"));
  check("duyuru düzenle gizli", doc.getElementById("notice-edit").hidden);
  check("son güncelleme satırı", doc.getElementById("updated-line").textContent.includes("Son güncelleme"));
  check("önbellek uyarısı gizli", doc.getElementById("offline-note").hidden);
  check("ayarlarda okuma bilgisi", doc.getElementById("view-title").textContent === "Radyoloji Panosu");
  check("yayın bölümü gizli", doc.getElementById("pub-repo").closest(".panel").hidden);

  /* Yetkisiz düzenleme denemesi */
  doc.getElementById("add-member").click();
  await wait(30);
  check("görüntüleyici ekip ekleyemiyor", !doc.getElementById("member-dialog").hasAttribute("open"));

  doc = dom.window.document;

  /* ---------- 2. Yemek, rehber ve notlar (görüntüleme) ---------- */
  console.log("\n2) Yemek, rehber ve notlar (görüntüleme)");
  doc.querySelector('.tab[data-view="rehber"]').click();
  check("rehber sekmesi", doc.querySelector('.view[data-view="rehber"]').classList.contains("is-active"));
  check("rehber araması başlıkta", !doc.getElementById("hero-search").hidden);
  check("arama kutusu başlık içinde", Boolean(doc.querySelector(".hero #directory-search")));
  check("arama düğmesi sonuçta", Boolean(q(doc, "#directory-list .call-btn[href^='tel:']")));
  const dirSearch = doc.getElementById("directory-search");
  dirSearch.value = "kaya ece";
  dirSearch.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  check("kelime kelime arama", doc.getElementById("directory-list").textContent.includes("ECE KAYA"));
  dirSearch.value = "";
  dirSearch.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  check("çift numara iki arama düğmesi", doc.querySelectorAll("#directory-list .directory-calls .call-btn").length >= 2);
  const favBtn = doc.querySelector('#directory-list [data-local-fav="d2"]');
  check("rehber satırında sık kullanılan düğmesi", Boolean(favBtn));
  favBtn.click();
  check("sık kullanılan cihaza yazıldı", JSON.parse(dom.window.localStorage.getItem("pano-favs")).includes("d2"));
  check("sık kullanılan kutucuğu görünür", doc.querySelectorAll("#favorites .fav-tile").length === 1 && !doc.getElementById("favorites-head").hidden);
  doc.querySelector('#directory-list [data-local-fav="d2"]').click();
  check("sık kullanılan çıkarılabilir", doc.querySelectorAll("#favorites .fav-tile").length === 0 && doc.getElementById("favorites-head").hidden);
  doc.querySelector('.tab[data-view="modalite"]').click();
  check("modalite sekmesi", doc.querySelector('.view[data-view="modalite"]').classList.contains("is-active"));
  const modalityText = doc.getElementById("modality-summary").textContent;
  check("modalite tablosu", modalityText.includes("Ece Kaya") && modalityText.includes("MR") && modalityText.includes("Akşam"));
  check("modalite bu ay", doc.getElementById("modality-hint").textContent.includes(String(new Date().getFullYear())));
  doc.querySelector('.tab[data-view="ekip"]').click();
  check("ekip sekmesi", doc.querySelector('.view[data-view="ekip"]').classList.contains("is-active"));
  check("menü ekip ekranında", doc.getElementById("meal-body").textContent.includes("Izgara tavuk"));
  check("menü başlığı", doc.getElementById("team-hint").textContent.includes("kişi"));
  const mealLines = doc.querySelector("#meal-body .meal-text").textContent.split("\n").length;
  check("menü satırları korundu", mealLines === 3);
  check("menü fotoğrafı gösterilmez", !q(doc, "#meal-body img.meal-photo"));
  check("DECK/DECT etiketi telefondan ayıklanır", dom.window.formatPhone("DECK 8476") === "8476" && dom.window.formatPhone("DECT 5421") === "5421");
  const norm = dom.window.normalizeState({
    days: {
      [TODAY]: { meal: { text: "a", img: "data:image/jpeg;base64,AA" } },
      [shiftKey(-1)]: { meal: { text: "b", img: "data:image/jpeg;base64,AA" } },
    },
  });
  check("eski menü fotoğrafı verisi yüklenmez", !("img" in norm.days[TODAY].meal) && !("img" in norm.days[shiftKey(-1)].meal));
  doc.querySelector('.tab[data-view="notlar"]').click();
  check("not listede", doc.getElementById("note-list").textContent.includes("toplantı"));
  check("not durum noktası", Boolean(q(doc, "#note-list .note-status")));
  check("sabitlenen filtresi", (doc.querySelector('.filter[data-filter="pinned"]').click(), doc.querySelectorAll("#note-list .note.is-pinned").length === 1));
  dom.window.close();

  /* ---------- 3. Tarih gezinme ---------- */
  console.log("\n3) Tarih gezinme");
  ({ dom } = await boot({ hour: 12 }));
  doc = dom.window.document;
  const firstDate = doc.getElementById("date-title").textContent;
  check("bugün düğmesi bugün gizli", doc.getElementById("today-btn").hidden);
  doc.getElementById("next-day").click();
  await wait(20);
  check("sonraki gün boş", doc.getElementById("team-list").textContent.includes("yayınladığında"));
  check("sonraki gün veri yok mesajı", doc.getElementById("team-list").textContent.includes("veri yok") && doc.getElementById("team-hint").textContent.includes("veri yok"));
  check("tarih değişti", doc.getElementById("date-title").textContent !== firstDate);
  check("bugün düğmesi görünür", !doc.getElementById("today-btn").hidden);
  doc.getElementById("today-btn").click();
  await wait(20);
  check("bugün düğmesi bugüne döndürür", doc.getElementById("date-input").value === TODAY && doc.getElementById("today-btn").hidden);
  swipe(dom, doc.getElementById("main"), 220, 80);
  await wait(20);
  check("mobil kaydırma sonraki gün", doc.getElementById("date-input").value === shiftKey(1));
  swipe(dom, doc.getElementById("main"), 80, 220);
  await wait(20);
  check("mobil kaydırma önceki gün", doc.getElementById("date-input").value === TODAY);
  check("geri dönünce ekip", doc.getElementById("team-list").textContent.includes("Ece Kaya"));
  dom.window.close();

  /* ---------- 4. Yönetici modu: ekip düzenleme ---------- */
  console.log("\n4) Yönetici modu: düzenleme");
  ({ dom } = await boot({ mode: "admin", hour: 12 }));
  doc = dom.window.document;
  check("yönetici modu", doc.documentElement.dataset.admin === "1");
  check("yönetici çubuğu görünür", !doc.getElementById("admin-bar").hidden);
  check("durum: yayınlanmış", doc.getElementById("admin-status").textContent.includes("Yayınlandı"));
  check("ekip ekle görünür", !doc.getElementById("add-member").hidden);
  check("icap vardiyası yok", ![...doc.getElementById("m-shift").options].some((option) => option.value === "İcap"));
  check("depo önceden dolu", doc.getElementById("pub-repo").value === "mryusufcan/gunluk-pano");
  check("rehber düzenleyicisi satırları", doc.querySelectorAll("#directory-editor .directory-edit-row").length === 3);
  const editSearch = doc.getElementById("directory-edit-search");
  editSearch.value = "#eksik";
  editSearch.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  check("birimsiz filtresi", doc.getElementById("directory-editor").textContent.includes("Eşleşen kayıt yok"));
  editSearch.value = "";
  editSearch.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  const directoryPhone = doc.querySelector('#directory-editor input[data-directory="phone"]');
  check("rehber giriş alanı", Boolean(directoryPhone));
  check("rehber ad alanı", doc.querySelector('#directory-editor input[data-directory="name"]').value.includes("SEKRETERLİĞİ"));
  directoryPhone.value = "9999";
  directoryPhone.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(600);
  check("rehber taslağa yazıldı", JSON.parse(dom.window.localStorage.getItem("pano-draft")).directory[0].phone === "9999");
  const groupSelect = doc.querySelector('#directory-editor select[data-directory="group"]');
  check("kategori seçici", Boolean(groupSelect) && groupSelect.options.length === 18);
  groupSelect.value = "İdari İşler";
  groupSelect.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await wait(600);
  check("kategori taslağa yazıldı", JSON.parse(dom.window.localStorage.getItem("pano-draft")).directory[0].group === "İdari İşler");
  doc.querySelector("[data-fav-directory]").click();
  await wait(40);
  check("sık kullanılan kutucuğu", doc.querySelectorAll("#favorites .fav-tile").length === 1);
  check("sık kullanılan taslağa yazıldı", JSON.parse(dom.window.localStorage.getItem("pano-draft")).directory.some((item) => item.fav));
  check("duyuru alanı dolu", doc.getElementById("notice-input").value.includes("bakımda"));
  doc.getElementById("notice-input").value = "MR cihazı arızalı";
  doc.getElementById("notice-input").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(550);
  check("duyuru şeridi güncellendi", doc.getElementById("notice-text").textContent === "MR cihazı arızalı");
  check("duyuru taslağa yazıldı", JSON.parse(dom.window.localStorage.getItem("pano-draft")).notice.text === "MR cihazı arızalı");
  check("GitHub düzenleme bağlantısı", doc.getElementById("pub-github-edit").href.includes("/mryusufcan/gunluk-pano/edit/main/content.json"));
  doc.getElementById("add-member").click();
  check("üye diyaloğu açıldı", doc.getElementById("member-dialog").hasAttribute("open"));
  doc.getElementById("m-name").value = "Yeni Teknisyen";
  doc.getElementById("m-shift").value = "24–08";
  doc.getElementById("member-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  check("yeni kişi listede", doc.getElementById("team-list").textContent.includes("Yeni Teknisyen"));
  check("durum: taslak", doc.getElementById("admin-status").textContent.includes("Yayınlanmamış"));
  const draft = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("taslak kaydedildi", JSON.stringify(draft).includes("Yeni Teknisyen"));
  doc.getElementById("admin-discard").click();
  await wait(40);
  check("taslak düğmesi görünür", doc.getElementById("admin-discard").hidden === false);
  const confirmOk = doc.getElementById("confirm-ok");
  confirmOk.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await wait(40);
  const draftDiscarded = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("taslak atıldı", !draftDiscarded || !JSON.stringify(draftDiscarded).includes("Yeni Teknisyen"));

  doc.querySelector('.tab[data-view="ekip"]').click();
  doc.getElementById("edit-meal").click();
  doc.getElementById("meal-textarea").value = "Ezogelin\nKuru fasulye";
  doc.getElementById("meal-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  check("menü düzenlendi", doc.getElementById("meal-body").textContent.includes("Kuru fasulye"));
  check("menüde fotoğraf kalmadı", !q(doc, "#meal-body img.meal-photo") && !doc.getElementById("meal-body").innerHTML.includes("data:image"));

  doc.querySelector('.tab[data-view="notlar"]').click();
  doc.getElementById("note-text").value = "Cihaz bakımı yarın";
  doc.getElementById("note-author").value = "Teknisyen Ali";
  doc.getElementById("note-tag").value = "ariza";
  doc.getElementById("note-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  check("not eklendi", doc.getElementById("note-list").textContent.includes("Cihaz bakımı"));
  check("not etiketi", Boolean(q(doc, "#note-list .note.tag-ariza .note-tag")));
  const draft2 = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("taslakta not var", draft2.notes.some((note) => note.text.includes("Cihaz bakımı")));
  dom.window.close();

  /* ---------- 5. Yönetici modu: içe aktarma ---------- */
  console.log("\n5) Yönetici modu: liste içe aktarma");
  ({ dom } = await boot({ mode: "admin", hour: 12 }));
  doc = dom.window.document;
  // Ayın son gününde yarın sonraki aya taşar; modalite özeti geçerli ayı gösterdiği için
  // içe aktarmayı aynı ay içinde kalan boş bir güne yap.
  const importKey = shiftKey(1).slice(0, 7) === TODAY.slice(0, 7) ? shiftKey(1) : shiftKey(-1);
  doc.getElementById("import-team").click();
  check("içe aktarma diyaloğu", doc.getElementById("import-dialog").hasAttribute("open"));
  doc.getElementById("import-text").value = [
    `${trDate(importKey)} Pazartesi`,
    "08:00-16:00  Dr. Ayşe Yılmaz (MR), Murat Demir (BT)",
    "16:00-24:00  Ali Şahin",
  ].join("\n");
  doc.getElementById("import-text").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(450);
  check("önizleme kişi sayısı", doc.getElementById("import-preview").textContent.includes("3 kişi"));
  doc.getElementById("import-apply").click();
  await wait(60);
  const draft3 = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  const imported = draft3.days[importKey];
  check("içe aktarma yazıldı", Boolean(imported) && imported.team.length === 3);
  check("cihaz notu", imported.team.some((member) => member.name.includes("Ayşe") && member.note === "MR"));

  doc.getElementById("import-team").click();
  doc.getElementById("import-text").value = [
    `${trDate(importKey)} Pazartesi`,
    "08:00-16:00  MURAT DEMİR (BT)",
    "16:00-24:00  ALİ ŞAHİN",
  ].join("\n");
  doc.getElementById("import-text").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(450);
  doc.getElementById("import-apply").click();
  await wait(60);
  const draft3b = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("büyük/küçük harf çift kayıt yapmıyor", draft3b.days[importKey].team.length === 3, JSON.stringify(draft3b.days[importKey].team.map((m) => [m.name, m.shift])));
  doc.querySelector('.tab[data-view="modalite"]').click();
  const modalityText2 = doc.getElementById("modality-summary").textContent.toLocaleLowerCase("tr");
  check("modalite harf farkını tek satırda topluyor", modalityText2.split("murat demir").length - 1 === 1);
  doc.getElementById("import-team").click();
  doc.getElementById("import-text").value = [
    `${trDate(importKey)} Pazartesi`,
    "08:00-16:00  HAZAL KAŞIKÇI (MR)",
    "16:00-24:00  Hazal Kaşıkcı",
    "08:00-16:00  Mert Arslan (MR)",
    "16:00-24:00  MERT ASLAN",
  ].join("\n");
  doc.getElementById("import-text").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(450);
  doc.getElementById("import-apply").click();
  await wait(60);
  const modalityRows = [...doc.querySelectorAll("#modality-summary tbody tr")];
  const hazalRows = modalityRows.filter((row) => row.textContent.toLocaleLowerCase("tr").includes("hazal"));
  check("modalite Türkçe harf farkını tek satırda topluyor", hazalRows.length === 1 && hazalRows[0].textContent.includes("2"), hazalRows.map((row) => row.textContent).join(" | "));
  const mertRows = modalityRows.filter((row) => row.textContent.toLocaleLowerCase("tr").includes("mert"));
  check("modalite yazım farklı aynı adı tek satırda topluyor", mertRows.length === 1 && mertRows[0].textContent.includes("Mert Aslan") && mertRows[0].textContent.includes("2"), mertRows.map((row) => row.textContent).join(" | "));
  dom.window.close();

  /* ---------- 5b. Nöbet listesinden al ---------- */
  console.log("\n5b) Nöbet listesinden al");
  const [planYear, planMonth] = TODAY.split("-").map(Number);
  const shiftPlan = {
    staff: [
      { id: "s1", name: "Plan Bir" },
      { id: "s2", name: "Plan İki" },
    ],
    plan: {
      year: planYear,
      month: planMonth,
      days: [{ date: TODAY, weekday: 6, morning: ["s1", "s2"], evening: ["s1"], night: ["s2"] }],
    },
  };
  ({ dom } = await boot({ mode: "admin", shiftPlan, hour: 12 }));
  doc = dom.window.document;
  check("nöbet düğmesi görünür", doc.getElementById("sync-shift").hidden === false);
  doc.getElementById("sync-shift").click();
  await wait(40);
  check("değiştirme onayı açıldı", doc.getElementById("confirm-dialog").hasAttribute("open"));
  doc.getElementById("confirm-ok").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await wait(60);
  const replacedText = doc.getElementById("team-list").textContent;
  check("nöbet listesi ekibi değiştirdi", replacedText.includes("Plan Bir") && replacedText.includes("Plan İki"));
  check("eski kişiler silindi", !replacedText.includes("Ece Kaya") && !replacedText.includes("Murat Demir"));
  dom.window.close();

  /* ---------- 5c. Nöbet listesi Google Sheet'ten okunur ---------- */
  console.log("\n5c) Nöbet listesi Google Sheet");
  const [sheetYear, sheetMonth, sheetDay] = TODAY.split("-").map(Number);
  const monthNames = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
  const stamp = `${String(sheetDay).padStart(2, "0")}.${String(sheetMonth).padStart(2, "0")}.${sheetYear}`;
  const sheetHtml = `items.push({name: "${sheetYear} ${monthNames[sheetMonth - 1].toLocaleUpperCase("tr")}", pageUrl: "https://docs.google.com/spreadsheets/d/x/htmlview/sheet?gid=42", gid: "42",initialSheet: false});`;
  const sheetCsv = [
    `"Vardiya","Cihaz","Cumartesi ${stamp}"`,
    `"08:00 - 16:00","MR","FATİH KARABULUT"`,
    `"","BT","MERT ASLAN"`,
    `"","RÖNT-PORT","ABDULLAH TECEN"`,
    `"","RÖNTGEN",""`,
    `"","RÖNT-MAMO","SEDANUR DEMİR"`,
    `"08:00-16:00","",""`,
    `"16:00-24:00","","BAHAR YARENOĞLU"`,
    `"","","YUSUF CAN ÖZDEMİR"`,
    `"24:00-08:00","","ERCAN KURT"`,
    `"Vardiya","Cihaz","Pazartesi ${stamp}"`,
    `"08:00 - 16:00","MR","SONRAKI HAFTA"`,
  ].join("\n");
  const sheetContent = baseContent();
  sheetContent.days[TODAY].team = [
    { id: "x1", name: "Uzm. Dr. Ece Kaya", shift: "08-16", phone: "1234", note: "MR" },
    { id: "x2", name: "Mert Aslan", shift: "08–16", phone: "", note: "BT" },
    { id: "x3", name: "Bahar Yarenoğlu", shift: "16-24", phone: "", note: "" },
  ];
  ({ dom } = await boot({ mode: "admin", content: sheetContent, hour: 12 }));
  doc = dom.window.document;
  dom.window.fetch = async (input) => {
    const url = String(input);
    if (url.includes("htmlview")) return { ok: true, status: 200, text: async () => sheetHtml };
    if (url.includes("gviz")) return { ok: true, status: 200, text: async () => sheetCsv };
    return { ok: false, status: 404, text: async () => "" };
  };
  doc.getElementById("sync-shift").click();
  await wait(60);
  const previewText = doc.getElementById("confirm-text").textContent;
  check("onayda eklenecekler görünüyor", previewText.includes("Eklenecekler") && previewText.includes("Sabah · Fatih Karabulut · MR") && previewText.includes("Gece · Ercan Kurt"), previewText);
  check("onayda silinecekler görünüyor", previewText.includes("Silinecekler") && previewText.includes("Ece Kaya"), previewText);
  check("değişmeyen ayrı listede", previewText.includes("Değişmeyenler") && previewText.indexOf("Sabah · Mert Aslan · BT") > previewText.indexOf("Değişmeyenler"), previewText);
  check("akşam aynı kişi değişmeyende", previewText.indexOf("Akşam · Bahar Yarenoğlu") > previewText.indexOf("Değişmeyenler"), previewText);
  doc.getElementById("confirm-ok").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await wait(60);
  const sheetText = doc.getElementById("team-list").textContent;
  check("sheet ekibi 7 kişi", ["Fatih Karabulut", "Mert Aslan", "Abdullah Tecen", "Sedanur Demir", "Bahar Yarenoğlu", "Yusuf Can Özdemir", "Ercan Kurt"].every((name) => sheetText.includes(name)), sheetText);
  check("sheet boş RÖNTGEN atlandı", !sheetText.includes("RÖNTGEN"), sheetText);
  check("sonraki hafta karışmadı", !sheetText.includes("Sonraki Hafta"), sheetText);
  dom.window.close();

  /* ---------- 6. Excel ve Word dosyası ---------- */
  console.log("\n6) Excel ve Word dosyası");
  ({ dom } = await boot({ mode: "admin", hour: 12 }));
  doc = dom.window.document;
  doc.getElementById("import-team").click();
  const xlsx = fs.readFileSync(path.join(root, "tests/fixtures/ekip-listesi.xlsx"));
  const xlsxFile = {
    name: "ekip-listesi.xlsx",
    arrayBuffer: async () => xlsx.buffer.slice(xlsx.byteOffset, xlsx.byteOffset + xlsx.byteLength),
    text: async () => "",
  };
  const fileInput = doc.getElementById("import-file");
  Object.defineProperty(fileInput, "files", { value: [xlsxFile], configurable: true });
  fileInput.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await wait(500);
  check("xlsx metne çevrildi", doc.getElementById("import-text").value.includes("Ece Kaya"));
  check("xlsx tarih okundu", doc.getElementById("import-text").value.includes("16.11.2026"));
  doc.getElementById("import-apply").click();
  await wait(60);
  const draft4 = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  const importedTeam = (draft4.days["2026-11-16"] && draft4.days["2026-11-16"].team) || [];
  const importedNext = (draft4.days["2026-11-17"] && draft4.days["2026-11-17"].team) || [];
  check(
    "xlsx aktarıldı",
    importedTeam.some((member) => member.name === "Ali Şahin") &&
      importedTeam.some((member) => member.name === "Emre Yıldız") &&
      importedNext.some((member) => member.name === "Zeynep Ak"),
    JSON.stringify([importedTeam.map((m) => m.name), importedNext.map((m) => m.name)]),
  );
  dom.window.close();

  ({ dom } = await boot({ mode: "admin", hour: 12 }));
  doc = dom.window.document;
  doc.getElementById("import-meal").click();
  const docx = fs.readFileSync(path.join(root, "tests/fixtures/yemek-listesi.docx"));
  const docxFile = {
    name: "yemek-listesi.docx",
    arrayBuffer: async () => docx.buffer.slice(docx.byteOffset, docx.byteOffset + docx.byteLength),
    text: async () => "",
  };
  const docxInput = doc.getElementById("import-file");
  Object.defineProperty(docxInput, "files", { value: [docxFile], configurable: true });
  docxInput.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  await wait(500);
  check("docx okundu", doc.getElementById("import-text").value.includes("Mercimek"));
  doc.getElementById("import-apply").click();
  await wait(60);
  const draft5 = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("docx menüsü", draft5.days["2026-11-16"].meal.text.split("\n").length === 3);
  dom.window.close();

  /* ---------- 7. GitHub yayını ---------- */
  console.log("\n7) GitHub yayını");
  ({ dom } = await boot({
    mode: "admin",
    hour: 12,
    publish: { repo: "mryusufcan/gunluk-pano", branch: "main", path: "content.json", token: "test-token" },
  }));
  doc = dom.window.document;
  doc.getElementById("add-member").click();
  doc.getElementById("m-name").value = "Yayın Testi Kişi";
  doc.getElementById("m-shift").value = "08–16";
  doc.getElementById("member-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  doc.getElementById("admin-publish").click();
  await wait(250);
  check("yayın isteği gönderildi", dom.window.localStorage.getItem("pano-draft") === null);
  check("durum: yayınlandı", doc.getElementById("admin-status").textContent.includes("Yayınlandı"));
  dom.window.close();

  /* ---------- 8. Yayın isteği içeriği ---------- */
  console.log("\n8) Yayın isteği içeriği");
  const pubInstance = await boot({
    mode: "admin",
    hour: 12,
    publish: { repo: "mryusufcan/gunluk-pano", branch: "main", path: "content.json", token: "test-token" },
  });
  const pdoc = pubInstance.dom.window.document;
  pdoc.getElementById("add-member").click();
  pdoc.getElementById("m-name").value = "İçerik Kontrol";
  pdoc.getElementById("member-form").dispatchEvent(new pubInstance.dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  pdoc.getElementById("admin-publish").click();
  await wait(250);
  const put = pubInstance.store.puts[0];
  check("PUT isteği var", Boolean(put));
  check("yetki başlığı", put && put.headers.Authorization === "Bearer test-token");
  check("sha gönderildi", put && put.body.sha === "sha-123");
  const decoded = put ? JSON.parse(Buffer.from(put.body.content, "base64").toString("utf8")) : {};
  check("yayınlanan içerik", JSON.stringify(decoded).includes("İçerik Kontrol"));
  check("yayın zamanı", typeof decoded.updatedAt === "string" && !Number.isNaN(Date.parse(decoded.updatedAt)));
  check("tema yayınlanmıyor", !decoded.theme && !(decoded.settings && decoded.settings.theme));
  pubInstance.dom.window.close();

  /* ---------- 9. Yayın hatası ---------- */
  console.log("\n9) Yayın hatası");
  const failInstance = await boot({
    mode: "admin",
    hour: 12,
    github: { repo: true, sha: "sha-123", putOk: false, putStatus: 500 },
    publish: { repo: "mryusufcan/gunluk-pano", branch: "main", path: "content.json", token: "test-token" },
  });
  const fdoc = failInstance.dom.window.document;
  fdoc.getElementById("add-member").click();
  fdoc.getElementById("m-name").value = "Taslak Kişi";
  fdoc.getElementById("member-form").dispatchEvent(new failInstance.dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  fdoc.getElementById("pub-publish").click();
  await wait(200);
  check("hata bildirildi", fdoc.getElementById("pub-status").classList.contains("is-warn"));
  check("taslak korundu", failInstance.dom.window.localStorage.getItem("pano-draft") !== null);
  failInstance.dom.window.close();

  /* ---------- 10. Görüntüleyici yenileme ve önbellek ---------- */
  console.log("\n10) Görüntüleyici yenileme ve önbellek");
  const liveInstance = await boot({ hour: 12 });
  const ldoc = liveInstance.dom.window.document;
  liveInstance.store.content.days[TODAY].team.push({
    id: "a9",
    name: "Sonradan Eklenen",
    role: "Radyolog",
    shift: "08–16",
    phone: "",
    note: "",
  });
  ldoc.getElementById("refresh-btn").click();
  await wait(250);
  check("yenileme yeni veriyi getirdi", ldoc.getElementById("team-list").textContent.includes("Sonradan Eklenen"));
  liveInstance.store.fail = true;
  ldoc.getElementById("refresh-btn").click();
  await wait(1100);
  check("çevrimdışı uyarısı", ldoc.getElementById("offline-note").hidden === false);
  check("önbellek gösterildi", ldoc.getElementById("team-list").textContent.includes("Ece Kaya"));
  liveInstance.dom.window.close();

  console.log("\n10b) Yönetici çevrimdışı: taslak korunuyor");
  const draftBase = baseContent();
  draftBase.days[TODAY].team.push({ id: "a7", name: "Taslaktan Gelen", shift: "08–16", phone: "", note: "" });
  draftBase.updatedAt = Date.now() + 5000;
  const offlineAdmin = makeDom({ mode: "admin", failContent: true, draft: draftBase, hour: 12 });
  await wait(1100);
  const odoc = offlineAdmin.dom.window.document;
  check("taslak yüklendi", odoc.getElementById("team-list").textContent.includes("Taslaktan Gelen"));
  check("yönetici durumu çevrimdışı", odoc.getElementById("admin-status").textContent.includes("Çevrimdışı"));
  check("yayın düğmesi kapalı", odoc.getElementById("admin-publish").disabled === true);
  check("yönetici yeniden dene görünür", odoc.getElementById("admin-retry").hidden === false);
  check("çevrimdışı bant yöneticide gizli", odoc.getElementById("offline-note").hidden === true);
  check("çevrimdışı hata yok", offlineAdmin.errors.length === 0, offlineAdmin.errors.join(" | "));
  offlineAdmin.dom.window.close();

  /* ---------- 11. Bozuk içerik ---------- */
  console.log("\n11) Bozuk içerik");
  const brokenInstance = await boot({ content: { days: { "bozuk": { team: [{ name: 5 }] } }, notes: "yok" }, hour: 12 });
  check("bozuk içerik çökertmiyor", brokenInstance.errors.length === 0, brokenInstance.errors.join(" | "));
  check("sayfa yine açıldı", brokenInstance.dom.window.document.getElementById("date-title").textContent.trim().length > 5);
  brokenInstance.dom.window.close();

  /* ---------- 12. Tema, paylaşım, aylık tablo ---------- */
  console.log("\n12) Tema ve paylaşım");
  ({ dom } = await boot({ hour: 12 })); // öğlen: otomatik gece teması karışmasın
  doc = dom.window.document;
  doc.getElementById("theme-toggle").click();
  check("gece teması", doc.documentElement.dataset.theme === "dark");
  check("tema cihazda", dom.window.localStorage.getItem("pano-theme") === "dark");
  doc.getElementById("share-btn").click();
  await wait(60);
  check("paylaşım diyaloğu", doc.getElementById("share-dialog").hasAttribute("open"));
  check("paylaşım metni", doc.getElementById("share-text").value.includes("GÜNÜN EKİBİ"));
  check("paylaşımda duyuru", doc.getElementById("share-text").value.includes("DUYURU:"));
  dom.window.close();

  console.log("\n13) Aylık ızgara (yönetici)");
  ({ dom } = await boot({ mode: "admin", hour: 12 }));
  doc = dom.window.document;
  doc.getElementById("import-team").click();
  doc.getElementById("import-text").value = [
    "KASIM 2026",
    "Vardiya\t1\t2\t3\t4\t5",
    "08-16\tAyşe Kaya\tMehmet Demir\tAli Vural\tAyşe Kaya\tMehmet Demir",
    "16-24\tZeynep Ak\tAli Vural\tEmre Yıldız\tZeynep Ak\tAli Vural",
  ].join("\n");
  doc.getElementById("import-text").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(450);
  check("aylık önizleme", doc.getElementById("import-preview").textContent.includes("10 kişi"));
  doc.getElementById("import-apply").click();
  await wait(60);
  const draft6 = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("aylık günler yazıldı", draft6.days["2026-11-01"] && draft6.days["2026-11-05"]);
  check("başlık isim sanılmadı", !Object.values(draft6.days).some((day) => day.team.some((member) => member.name.includes("Kasım 2026"))));
  dom.window.close();

  console.log("\n14) Eski günler kırpılıyor (yönetici)");
  const oldContent = baseContent();
  const oldKey = shiftKey(-120);
  oldContent.days[oldKey] = {
    team: [{ id: "a9", name: "Eski Kişi", shift: "08–16", phone: "", note: "" }],
    meal: { text: "Eski menü", updatedAt: 0 },
  };
  ({ dom } = await boot({ mode: "admin", content: oldContent, hour: 12 }));
  doc = dom.window.document;
  const directoryName = doc.querySelector('#directory-editor input[data-directory="name"]');
  directoryName.value = "Sekreterya";
  directoryName.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(700);
  const rawDraft = dom.window.localStorage.getItem("pano-draft");
  check("taslak yazıldı", Boolean(rawDraft));
  const draft7 = rawDraft ? JSON.parse(rawDraft) : { days: {} };
  check("eski gün taslaktan düştü", !draft7.days[oldKey]);
  check("bugünkü gün duruyor", Boolean(draft7.days[TODAY]));
  dom.window.close();

  console.log("\n15) Araya giren yayın uyarısı");
  const newer = baseContent();
  newer.updatedAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const conflict = await boot({
    mode: "admin",
    hour: 12,
    github: { repo: true, sha: "sha-999", content: Buffer.from(JSON.stringify(newer)).toString("base64") },
    publish: { repo: "mryusufcan/gunluk-pano", branch: "main", path: "content.json", token: "test-token" },
  });
  const cdoc = conflict.dom.window.document;
  cdoc.getElementById("add-member").click();
  cdoc.getElementById("m-name").value = "Çakışma Kişi";
  cdoc.getElementById("member-form").dispatchEvent(new conflict.dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  cdoc.getElementById("admin-publish").click();
  await wait(300);
  check("yeni sürüm uyarısı", cdoc.getElementById("confirm-dialog").hasAttribute("open"));
  check("onaydan önce yazılmadı", conflict.store.puts.length === 0);
  cdoc.getElementById("confirm-ok").click();
  await wait(300);
  check("onaydan sonra yayınlandı", conflict.store.puts.length === 1);
  conflict.dom.window.close();

  console.log("\n16) Gece vardiyasi hangi gune ait");
  const yesterday = shiftKey(-1);
  function nightContent() {
    const content = baseContent();
    content.days[yesterday] = {
      team: [{ id: "g1", name: "Dun Gececisi", shift: "24\u201308", phone: "", note: "" }],
      meal: { text: "", updatedAt: 0 },
    };
    content.days[TODAY].team.push({ id: "g2", name: "Yarin Gececisi", shift: "24\u201308", phone: "", note: "" });
    return content;
  }
  const night = await boot({ content: nightContent(), hour: 3 });
  const ndoc = night.dom.window.document;
  check("gece 03:00 dunun panosu acilir", ndoc.getElementById("date-input").value === yesterday);
  check("gece 03:00 dunun gececisi gorunur", ndoc.getElementById("team-list").textContent.includes("Dun Gececisi"));
  const nightChip = ndoc.querySelector("#team-list .chip-now");
  check("gece 03:00 su an cipi 24-08 grubunda", Boolean(nightChip) && nightChip.closest("details").dataset.shift.replace(/\D/g, "") === "2408");
  check("gece 03:00 yarinin gececisi gorunmez", !ndoc.getElementById("team-list").textContent.includes("Yarin Gececisi"));
  night.dom.window.close();

  const morning = await boot({ content: nightContent(), hour: 10 });
  const mdoc = morning.dom.window.document;
  check("sabah 10:00 bugunun panosu acilir", mdoc.getElementById("date-input").value === TODAY);
  const morningChip = mdoc.querySelector("#team-list .chip-now");
  check("sabah 10:00 su an cipi 08-16 grubunda", Boolean(morningChip) && morningChip.closest("details").dataset.shift.replace(/\D/g, "") === "0816");
  morning.dom.window.close();

  /* ---------- 17. Cep numaralari sifre kilidi ---------- */
  console.log("\n17) Cep numaralari kilidi");
  const lockInst = await boot({ phones: false, hour: 12 });
  const lockDoc = lockInst.dom.window.document;
  check("kilitli: cep numarasi gizli", !lockDoc.getElementById("directory-list").textContent.includes("0532 111 22 33"));
  check("kilitli: maskeli cep dugmesi", Boolean(q(lockDoc, "#directory-list .call-btn.is-locked")));
  check("kilitli: dahili numara gorunur", lockDoc.getElementById("directory-list").textContent.includes("8278"));
  check("kilitli: sifre cubugu gorunur", !lockDoc.getElementById("phone-lock").hidden);

  lockDoc.getElementById("phone-pass").value = "yanlis";
  lockDoc.getElementById("phone-unlock").dispatchEvent(new lockInst.dom.window.Event("submit", { bubbles: true, cancelable: true }));
  // PBKDF2 yanlış şifre denemesi bitmeden pencereyi kapatma; geç gelen toast zamanlayıcısı çökmeye yol açar.
  await waitFor(() => lockDoc.getElementById("toast").classList.contains("is-visible"));
  check("yanlis sifre: hala kilitli", Boolean(q(lockDoc, "#directory-list .call-btn.is-locked")));
  check("yanlis sifre: uyari", lockDoc.getElementById("toast").textContent.includes("Şifre yanlış"));

  lockDoc.getElementById("phone-pass").value = PHONE_PASS;
  lockDoc.getElementById("phone-unlock").dispatchEvent(new lockInst.dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await waitFor(() => lockDoc.getElementById("directory-list").textContent.includes("0532 111 22 33"));
  check("dogru sifre: cep numarasi acilir", lockDoc.getElementById("directory-list").textContent.includes("0532 111 22 33"));
  check("dogru sifre: kilit cubugu gizlenir", lockDoc.getElementById("phone-lock").hidden);
  check("dogru sifre: cep tel: baglantisi", Boolean(q(lockDoc, '#directory-list a[href^="tel:"]')));
  lockInst.dom.window.close();

  /* ---------- 18. Fotografdan cizelge metni ---------- */
  console.log("\n18) Fotograftan cizelge okuma");
  const ocrInst = await boot({ hour: 12 });
  const ocrData = {
    days: [
      {
        date: "2026-11-23",
        lines: [
          { shift: "08:00-16:00", name: "KUTAY HOŞ", device: "MR" },
          { shift: "08:00-16:00", name: "DAMLANUR KÖKSALAN", device: "BT" },
          { shift: "16:00-24:00", name: "SEDANUR DEMİR", device: "" },
          { shift: "16:00-24:00", name: "MERT ASLAN", device: "" },
          { shift: "24:00-08:00", name: "ABDULLAH TECEN", device: "" },
        ],
      },
      { date: "2026-11-24", lines: [] },
    ],
  };
  const ocrValue = ocrInst.dom.window.ocrText(ocrData);
  check("fotograf metni gun basligi", ocrValue.includes("23.11.2026"));
  check("fotograf metni cihaz", ocrValue.includes("KUTAY HOŞ (MR)"));
  check("fotograf metni bos gun atlanir", !ocrValue.includes("24.11.2026"));
  const ocrParsed = ocrInst.dom.window.parseImport(ocrValue, "team", "2026-11-23", 0);
  const ocrMembers = ocrParsed.groups.get("2026-11-23") || [];
  const ocrFind = (name) => ocrMembers.find((member) => member.name === name) || {};
  check(
    "fotograf metni vardiyalara ayrilir",
    ocrFind("KUTAY HOŞ").shift === "08–16" &&
      ocrFind("SEDANUR DEMİR").shift === "16–24" &&
      ocrFind("ABDULLAH TECEN").shift === "24–08",
  );
  check("fotograf metni cihaz notu", ocrFind("KUTAY HOŞ").note === "MR" && ocrFind("SEDANUR DEMİR").note === "");
  check("fotograf metni kisi sayisi", ocrMembers.length === 5, `(${ocrMembers.length})`);
  check("fotograf icin anahtar alani var", Boolean(ocrInst.dom.window.document.getElementById("ocr-key")));
  check(
    "fotograf okuma durumu gorunur",
    Boolean(ocrInst.dom.window.document.getElementById("import-status")) &&
      Boolean(ocrInst.dom.window.document.getElementById("import-file-text")),
  );
  ocrInst.dom.window.close();

  /* ---------- 19. Nöbetçi radyolog ---------- */
  console.log("\n19) Nöbetçi radyolog (görüntüleme)");
  const doctorContent = baseContent();
  doctorContent.days[TODAY].doctor = { name: "Cahit", note: "16:00 sonrası konsültasyon" };
  ({ dom } = await boot({ content: doctorContent, hour: 12 }));
  doc = dom.window.document;
  check("nöbetçi doktor kartı dolu", doc.getElementById("doctor-card").textContent.includes("Cahit"));
  {
    // Yerleşim: teknikerler solda, sağ kolonda yemek + nöbetçi radyolog.
    const cols = [...doc.querySelectorAll('.view[data-view="ekip"] .view-col')];
    const heads = cols.map((col) => [...col.querySelectorAll(":scope > .section-head h2")].map((h) => h.textContent.trim()));
    check("ekip ekranı iki kolon", cols.length === 2);
    check("teknikerler solda", heads[0].length === 1 && heads[0][0] === "Günün ekibi");
    check("sağ kolonda yemek ve doktor", heads[1].join("|") === "Günün yemeği|Nöbetçi radyolog");
  }
  check("nöbetçi doktor rozeti", Boolean(q(doc, "#doctor-card .doctor-badge")));
  check("nöbetçi doktor notu", doc.getElementById("doctor-card").textContent.includes("16:00 sonrası"));
  check("nöbetçi doktor rozeti başlıkta", !doc.getElementById("doctor-pill").hidden);
  check("teknikerler hâlâ listede", doc.getElementById("team-list").textContent.includes("Murat Demir"));
  check("doktor düzenleme düğmesi yok", doc.querySelectorAll("#doctor-card [data-edit-doctor]").length === 0);
  check("doktor ekle düğmesi gizli", doc.getElementById("add-doctor").hidden);
  doc.getElementById("next-day").click();
  await wait(20);
  check("doktorsuz gün bilgi verir", doc.getElementById("doctor-card").textContent.includes("yayınladığında"));
  check("doktor rozeti gizli", doc.getElementById("doctor-pill").hidden);
  doc.getElementById("prev-day").click();
  await wait(20);
  doc.getElementById("share-btn").click();
  await wait(60);
  check("paylaşımda nöbetçi radyolog", doc.getElementById("share-text").value.includes("NÖBETÇİ RADYOLOG") && doc.getElementById("share-text").value.includes("Cahit"));
  dom.window.close();

  console.log("\n20) Nöbetçi radyolog listesi (yönetici)");
  ({ dom } = await boot({ mode: "admin", hour: 12 }));
  doc = dom.window.document;
  check("aylık liste paneli görünür", !doc.getElementById("doctor-list-panel").hidden);
  doc.querySelector('.tab[data-view="ayarlar"]').click();
  const doctorText = doc.getElementById("doctor-list-text");
  doctorText.value = [
    "ARALIK 2026",
    "1. Cahit",
    "2. Mehmethan",
    "3.Ayça",
    "4 Burhan",
    "5: Ömer Faruk",
    "6.  Mehmet",
    "31. Burhan",
  ].join("\n");
  doctorText.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(350);
  check("aylık önizleme ay adı", doc.getElementById("doctor-list-month").textContent === "Aralık 2026");
  check("aylık önizleme gün sayısı", doc.getElementById("doctor-list-apply").textContent.includes("7 gün"));
  doc.getElementById("doctor-list-apply").click();
  await wait(80);
  const doctorDraft = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("doktor listesi 1 Aralık", doctorDraft.days["2026-12-01"] && doctorDraft.days["2026-12-01"].doctor.name === "Cahit");
  check("doktor listesi nokta/boşluk/tire biçimleri", ["Ayça", "Burhan", "Ömer Faruk", "Mehmet"].every((name) => ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"].some((key) => doctorDraft.days[key].doctor.name === name)));
  check("doktor listesi teknikerleri silmedi", (doctorDraft.days[TODAY].team || []).length === 2);
  check("doktor listesi yeni gün oluşturdu", doctorDraft.days["2026-12-31"] && doctorDraft.days["2026-12-31"].doctor.name === "Burhan");
  check("doktor listesi ilk güne gitti", doc.getElementById("date-input").value === "2026-12-01");
  check("ekip ekranında doktor kartı", doc.getElementById("doctor-card").textContent.includes("Cahit"));

  // Tek satırlık liste ("1: Cahit, 2: Mehmethan") ve ay yoksa seçili günün ayı
  doc.querySelector('.tab[data-view="ayarlar"]').click();
  doc.getElementById("doctor-list-text").value = "1: Cahit, 2: Mehmethan";
  doc.getElementById("doctor-list-text").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(350);
  check("tek satır liste ayrıştırıldı", doc.getElementById("doctor-list-apply").textContent.includes("2 gün"));
  check("tek satır liste isimleri", doc.getElementById("doctor-list-preview").textContent.includes("Cahit") && doc.getElementById("doctor-list-preview").textContent.includes("Mehmethan"));
  doc.getElementById("doctor-list-text").value = "10.Burhan";
  doc.getElementById("doctor-list-text").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(350);
  check("nokta sonrası boşluksuz liste", doc.getElementById("doctor-list-preview").textContent.includes("Burhan"));
  doc.getElementById("doctor-list-text").value = "1. Cahit\n2. Mehmethan";
  doc.getElementById("doctor-list-text").dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  await wait(350);
  doc.getElementById("doctor-list-replace").checked = false;
  doc.getElementById("doctor-list-replace").dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  doc.getElementById("doctor-list-apply").click();
  await wait(80);
  const keepDraft = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("kutu boşken diğer günler korunur", keepDraft.days["2026-12-31"] && keepDraft.days["2026-12-31"].doctor.name === "Burhan");
  dom.window.close();

  console.log("\n21) Nöbetçi radyolog tek gün düzenleme");
  ({ dom } = await boot({ mode: "admin", hour: 12 }));
  doc = dom.window.document;
  check("doktor ekle görünür", !doc.getElementById("add-doctor").hidden);
  doc.getElementById("add-doctor").click();
  check("doktor diyaloğu açıldı", doc.getElementById("doctor-dialog").hasAttribute("open"));
  doc.getElementById("doctor-name").value = "Burcu";
  doc.getElementById("doctor-note").value = "MR konsültasyon";
  doc.getElementById("doctor-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  check("doktor kaydedildi", doc.getElementById("doctor-card").textContent.includes("Burcu"));
  const singleDraft = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("doktor taslağa yazıldı", singleDraft.days[TODAY].doctor.name === "Burcu" && singleDraft.days[TODAY].doctor.note === "MR konsültasyon");
  check("doktor düzenle düğmesi", Boolean(doc.getElementById("edit-doctor")));
  doc.getElementById("edit-doctor").click();
  check("düzenlemede isim dolu", doc.getElementById("doctor-name").value === "Burcu");
  doc.getElementById("doctor-name").value = "Halit";
  doc.getElementById("doctor-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(40);
  check("doktor güncellendi", doc.getElementById("doctor-card").textContent.includes("Halit"));
  doc.getElementById("delete-doctor").click();
  await wait(40);
  check("silme onayı", doc.getElementById("confirm-dialog").hasAttribute("open"));
  doc.getElementById("confirm-ok").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await wait(60);
  check("doktor silindi", doc.getElementById("doctor-card").textContent.includes("girilmemiş"));
  const afterDelete = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("teknikerler silinmedi", (afterDelete.days[TODAY].team || []).length === 2);
  dom.window.close();

  console.log("\n22) Nöbetçi radyolog cep numarası (kilitli/açık)");
  const doctorPhoneContent = baseContent();
  doctorPhoneContent.days[TODAY].doctor = { name: "Ece K.", note: "" };
  ({ dom } = await boot({ content: doctorPhoneContent, hour: 12, phones: false }));
  doc = dom.window.document;
  const lockedDoctor = doc.querySelector("#doctor-card .call-btn.is-locked");
  check("nöbetçi numara kilitli maskeli", Boolean(lockedDoctor) && lockedDoctor.textContent.includes("•••"));
  check("nöbetçi maskeli düğme isimli", Boolean(lockedDoctor) && lockedDoctor.getAttribute("aria-label").toUpperCase().includes("ECE"));
  check("kilitliyken tel: bağlantısı yok", doc.querySelectorAll("#doctor-card a[href^='tel:']").length === 0);
  doc.getElementById("phone-pass").value = PHONE_PASS;
  doc.getElementById("phone-unlock").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(80);
  const openDoctor = doc.querySelector("#doctor-card a.call-btn[href^='tel:']");
  check("şifre girilince nöbetçi numara açılır", Boolean(openDoctor) && openDoctor.getAttribute("href").includes("05321112233"));
  check("şifre girilince maskeli düğme kalkar", !doc.querySelector("#doctor-card .call-btn.is-locked"));
  dom.window.close();

  const noDoctorMatch = baseContent();
  noDoctorMatch.days[TODAY].doctor = { name: "Halit", note: "" };
  ({ dom } = await boot({ content: noDoctorMatch, hour: 12, phones: false }));
  doc = dom.window.document;
  check("rehberde olmayan doktorda arama düğmesi yok", !doc.querySelector("#doctor-card .call-btn"));
  dom.window.close();

  console.log("\n23) İzin takvimi (yıllık izin · şua izni)");
  const monthKey = TODAY.slice(0, 7);
  const leaveContent = baseContent();
  leaveContent.leaves = [
    { id: "l1", name: "Ayşe Yılmaz", type: "yillik", start: `${monthKey}-10`, days: 2, note: "yaz izni" },
    { id: "l2", name: "Murat Demir", type: "sua", start: `${monthKey}-10`, days: 1, note: "" },
  ];
  ({ dom } = await boot({ content: leaveContent, hour: 12 }));
  doc = dom.window.document;
  check("takvim sekmesi var", Boolean(doc.querySelector('.tab[data-view="takvim"]')));
  check("izin ekle gizli (görüntüleyici)", doc.getElementById("add-leave").hidden);
  doc.querySelector('.tab[data-view="takvim"]').click();
  check("takvim görünümü açıldı", doc.querySelector('.view[data-view="takvim"]').classList.contains("is-active"));
  check("takvim başlığı", doc.getElementById("date-title").textContent === "İzin takvimi");
  check("ay başlığı", doc.getElementById("cal-month").textContent.includes(String(new Date().getFullYear())));
  check("takvim ızgarası", doc.querySelectorAll("#calendar-grid .calendar-cell:not(.is-out)").length >= 28);
  const leaveCell = doc.querySelector(`#calendar-grid [data-cal-day="${monthKey}-10"]`);
  check("izinli gün işaretli", Boolean(leaveCell) && leaveCell.classList.contains("has-yillik") && leaveCell.classList.contains("has-sua"));
  check("izin günü iki nokta", Boolean(leaveCell) && leaveCell.querySelectorAll(".cal-dot").length === 2);
  check("izinli gün etiketi", Boolean(leaveCell) && leaveCell.getAttribute("aria-label").includes("Ayşe Yılmaz"));
  leaveCell.click();
  check("seçilen gün işaretli", doc.querySelector(`#calendar-grid [data-cal-day="${monthKey}-10"]`).classList.contains("is-selected"));
  const monthListText = doc.getElementById("calendar-month-list").textContent;
  check("aylık listede kişiler", monthListText.includes("Ayşe Yılmaz") && monthListText.includes("Murat Demir"));
  check("izin türleri yazıldı", monthListText.includes("Yıllık izin") && monthListText.includes("Şua izni"));
  check("izin aralığı ve gün sayısı", monthListText.includes("10–11") && monthListText.includes("2 gün"));
  check("izin notu", monthListText.includes("yaz izni"));
  check("görüntüleyicide düzenleme yok", doc.querySelectorAll("#calendar-month-list [data-edit-leave]").length === 0);
  check("izin sayacı", doc.getElementById("leave-count").textContent.includes("2"));
  const emptyCell = doc.querySelector(`#calendar-grid [data-cal-day="${monthKey}-15"]`);
  emptyCell.click();
  check("boş gün seçildi", doc.querySelector(`#calendar-grid [data-cal-day="${monthKey}-15"]`).classList.contains("is-selected"));
  const prevMonthLabel = doc.getElementById("cal-month").textContent;
  doc.getElementById("cal-prev").click();
  check("önceki ay", doc.getElementById("cal-month").textContent !== prevMonthLabel);
  doc.getElementById("cal-month").click();
  check("bu aya dönüş", doc.getElementById("cal-month").textContent === prevMonthLabel);
  swipe(dom, doc.getElementById("main"), 220, 80);
  check("takvimde mobil kaydırma sonraki ay", doc.getElementById("cal-month").textContent !== prevMonthLabel);
  check("takvimde bugün düğmesi görünür", !doc.getElementById("today-btn").hidden);
  doc.getElementById("today-btn").click();
  check("takvimde bugün düğmesi geri döndürür", doc.getElementById("cal-month").textContent === prevMonthLabel && doc.getElementById("today-btn").hidden);
  const normLeaves = dom.window.normalizeState({
    leaves: [
      { id: "x1", name: "Ali Veli", type: "sua", start: `${monthKey}-05`, days: 99 },
      { name: "", start: `${monthKey}-05`, days: 1 },
      { name: "Veli", start: "yanlış", days: 1 },
    ],
  });
  check(
    "izin normalize",
    normLeaves.leaves.length === 1 && normLeaves.leaves[0].type === "sua" && normLeaves.leaves[0].days === 60,
  );
  dom.window.close();

  console.log("\n24) İzin takvimi yönetici düzenleme");
  ({ dom } = await boot({ mode: "admin", hour: 12 }));
  doc = dom.window.document;
  doc.querySelector('.tab[data-view="takvim"]').click();
  check("izin ekle görünür (yönetici)", !doc.getElementById("add-leave").hidden);
  doc.getElementById("add-leave").click();
  check("izin diyaloğu açıldı", doc.getElementById("leave-dialog").hasAttribute("open"));
  check("başlangıç seçili gün", doc.getElementById("leave-start").value === TODAY);
  doc.getElementById("leave-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(30);
  check("boş isim uyarısı", !doc.getElementById("leave-error").hidden);
  doc.getElementById("leave-name").value = "Ayşe Yılmaz";
  doc.getElementById("leave-type").value = "sua";
  doc.getElementById("leave-days").value = "3";
  doc.getElementById("leave-note").value = "BT odası";
  doc.getElementById("leave-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(50);
  check("izin diyaloğu kapandı", !doc.getElementById("leave-dialog").hasAttribute("open"));
  const leaveDraft = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check(
    "izin taslağa yazıldı",
    Array.isArray(leaveDraft.leaves) &&
      leaveDraft.leaves.length === 1 &&
      leaveDraft.leaves[0].name === "Ayşe Yılmaz" &&
      leaveDraft.leaves[0].type === "sua" &&
      leaveDraft.leaves[0].days === 3 &&
      leaveDraft.leaves[0].note === "BT odası",
  );
  check("izin takvimde göründü", doc.getElementById("calendar-month-list").textContent.includes("Ayşe Yılmaz"));
  check("izin türü şua", doc.getElementById("calendar-month-list").textContent.includes("Şua izni"));
  check("izin düzenle düğmesi", Boolean(doc.querySelector("#calendar-month-list [data-edit-leave]")));
  doc.querySelector("#calendar-month-list [data-edit-leave]").click();
  check("düzenlemede isim dolu", doc.getElementById("leave-name").value === "Ayşe Yılmaz");
  doc.getElementById("leave-name").value = "Ayşe Kaya";
  doc.getElementById("leave-type").value = "yillik";
  doc.getElementById("leave-days").value = "2";
  doc.getElementById("leave-form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(50);
  const editedDraft = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check(
    "izin güncellendi",
    editedDraft.leaves.length === 1 && editedDraft.leaves[0].name === "Ayşe Kaya" && editedDraft.leaves[0].type === "yillik" && editedDraft.leaves[0].days === 2,
  );
  check("güncellenen izin listede", doc.getElementById("calendar-month-list").textContent.includes("Ayşe Kaya"));
  doc.querySelector("#calendar-month-list [data-delete-leave]").click();
  await wait(40);
  check("izin silme onayı", doc.getElementById("confirm-dialog").hasAttribute("open"));
  doc.getElementById("confirm-ok").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await wait(80);
  const deletedDraft = JSON.parse(dom.window.localStorage.getItem("pano-draft"));
  check("izin silindi", Array.isArray(deletedDraft.leaves) && deletedDraft.leaves.length === 0);
  check("silme sonrası ay boş", doc.getElementById("calendar-month-list").textContent.includes("Bu ay izin yok"));
  dom.window.close();

  console.log("\n25) İzin takvimi yayını");
  const leavePubInstance = await boot({
    mode: "admin",
    hour: 12,
    publish: { repo: "mryusufcan/gunluk-pano", branch: "main", path: "content.json", token: "test-token" },
  });
  const lvDoc = leavePubInstance.dom.window.document;
  lvDoc.querySelector('.tab[data-view="takvim"]').click();
  lvDoc.getElementById("add-leave").click();
  lvDoc.getElementById("leave-name").value = "Yayın İzni";
  lvDoc.getElementById("leave-type").value = "yillik";
  lvDoc.getElementById("leave-days").value = "2";
  lvDoc.getElementById("leave-form").dispatchEvent(new leavePubInstance.dom.window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(60);
  lvDoc.getElementById("admin-publish").click();
  await wait(250);
  const leavePut = leavePubInstance.store.puts[0];
  const leaveDecoded = leavePut ? JSON.parse(Buffer.from(leavePut.body.content, "base64").toString("utf8")) : {};
  check(
    "yayında izinler var",
    Array.isArray(leaveDecoded.leaves) && leaveDecoded.leaves.length === 1 && leaveDecoded.leaves[0].name === "Yayın İzni" && leaveDecoded.leaves[0].type === "yillik",
  );
  leavePubInstance.dom.window.close();

  const exitCode = failures.length ? 1 : 0;
  console.log("\n" + (failures.length ? `BAŞARISIZ: ${failures.length} kontrol` : "TÜM KONTROLLER GEÇTİ"));
  process.exitCode = exitCode;
  // jsdom zamanlayıcıları süreci askıda bırakmasın
  setTimeout(() => process.exit(exitCode), 200);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

