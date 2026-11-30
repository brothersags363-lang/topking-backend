// plugins/withLivePip.js
// MainActivity par Picture-in-Picture (live ka chhota window app ke bahar) chalu karta hai.
const { withAndroidManifest } = require("@expo/config-plugins");

const NEED = ["keyboard", "keyboardHidden", "orientation", "screenSize", "screenLayout", "smallestScreenSize", "uiMode"];

module.exports = function withLivePip(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const acts = (app && app.activity) || [];
    const main = acts.find((a) => a.$ && /\.MainActivity$/.test(a.$["android:name"] || "")) || acts[0];
    if (main) {
      main.$["android:supportsPictureInPicture"] = "true";
      main.$["android:resizeableActivity"] = "true";
      const have = String(main.$["android:configChanges"] || "").split("|").filter(Boolean);
      NEED.forEach((k) => { if (!have.includes(k)) have.push(k); });
      main.$["android:configChanges"] = have.join("|");
    }
    return cfg;
  });
};
