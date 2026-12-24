// Loaded into the app by drive-app.mjs before main.js, so a driven run never appears on the user's screen or takes
// the keyboard: no Dock icon, windows stay hidden, and show/focus do nothing. The app itself doesn't change.
const Module = require("node:module");
const electron = require("electron");

if (process.platform === "darwin") electron.app.setActivationPolicy("prohibited");
electron.app.focus = () => {};

// Keeps the name BrowserWindow: Electron's getAllWindows() finds windows by it.
const QuietWindow = class BrowserWindow extends electron.BrowserWindow {
  constructor(options = {}) {
    super({ ...options, show: false, webPreferences: { ...options.webPreferences, backgroundThrottling: false } });
  }
  show() {}
  showInactive() {}
  focus() {}
};
const quiet = new Proxy(electron, { get: (target, key) => (key === "BrowserWindow" ? QuietWindow : target[key]) });
const load = Module._load;
Module._load = function (request, ...rest) { return request === "electron" ? quiet : load.call(this, request, ...rest); };
