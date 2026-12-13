
const fs = require("fs");
const { JSDOM, VirtualConsole } = require("jsdom");
const html = fs.readFileSync("index.html", "utf8");
const app = fs.readFileSync("app.js", "utf8");
const inline = html.replace('<script src="./app.js"></script>', "<script>" + app + "</script>");
const content = fs.readFileSync("content.json", "utf8");
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => console.log("JSDOM ERROR:", e.message, "\n", (e.detail && e.detail.stack) || ""));
const dom = new JSDOM(inline, {
  url: "http://localhost/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    w.fetch = async (url) => {
      if (String(url).includes("phones.enc")) return { ok: false, status: 404 };
      return { ok: true, status: 200, json: async () => JSON.parse(content), text: async () => content };
    };
  },
});
setTimeout(() => {
  const d = dom.window.document;
  console.log("team-list len:", d.getElementById("team-list").innerHTML.length);
  console.log("meal-body len:", d.getElementById("meal-body").innerHTML.length);
  console.log("doctor-card:", d.getElementById("doctor-card").innerHTML.slice(0, 80));
  console.log("hero-title:", d.querySelector("#hero-title") ? d.querySelector("#hero-title").textContent : "yok");
  process.exit(0);
}, 1500);
