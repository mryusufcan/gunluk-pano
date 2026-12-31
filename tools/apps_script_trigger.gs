/**
 * Günün Panosu — 15 dakikalık harici senkron tetikleyicisi.
 *
 * Kurulum:
 * 1. Google E-Tablo → Uzantılar → Apps Script
 * 2. Bu dosyayı projeye ekleyip yapıştırın.
 * 3. Proje Ayarları → Script özellikleri → GITHUB_TOKEN ekleyin.
 *    Token: fine-grained, yalnızca mryusufcan/gunluk-pano, Actions: Read and write.
 * 4. kurPanoTetikleyicisi() fonksiyonunu bir kez çalıştırın.
 */

const GH_OWNER = "mryusufcan";
const GH_REPO = "gunluk-pano";
const GH_WORKFLOW = "sync-schedule.yml";
const GH_REF = "main";

function panoSenkronTetikle() {
  const token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) throw new Error("GITHUB_TOKEN script özelliği eksik");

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
  console.log("Pano senkronu tetiklendi.");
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
