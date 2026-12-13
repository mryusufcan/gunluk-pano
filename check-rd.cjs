
const fs = require("fs");
const app = fs.readFileSync("app.js", "utf8");
const i = app.indexOf("function renderDoctor");
console.log(app.slice(i - 60, i + 1500));
