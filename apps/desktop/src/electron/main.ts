import { join } from "node:path";

import { app, BrowserWindow, shell } from "electron";

import appIcon from "../../../../assets/icons/512x512.png?asset";
import { registerDocumentsFolder } from "./documents-folder";
import { registerDocxExport } from "./docx-export";
import { queueExternalFiles, registerExternalFiles } from "./external-files";
import { registerImageScheme } from "./images";
import { registerPdfExport } from "./pdf-export";
import { registerUpdates } from "./updates";
import { loadWindowState, trackWindowState } from "./window-state";

const hasInstanceLock = app.requestSingleInstanceLock();

registerImageScheme();

if (!hasInstanceLock) {
  app.quit();
}

// macOS can deliver these requests before app.whenReady resolves.
app.on("open-file", (event, path) => {
  event.preventDefault();
  queueExternalFiles([path], process.cwd());
  showEditor();
});

app.on("open-url", (event, url) => {
  event.preventDefault();
  queueExternalFiles([url], process.cwd());
  showEditor();
});

app.on("second-instance", (_event, arguments_, workingDirectory) => {
  queueExternalFiles(arguments_.slice(1), workingDirectory);
  showEditor();
});

/** Reuses the editor window for file associations and deep links. */
function showEditor() {
  if (!app.isReady()) {
    return;
  }

  const window = BrowserWindow.getAllWindows()[0];

  if (!window) {
    createWindow();

    return;
  }

  if (window.isMinimized()) {
    window.restore();
  }

  window.show();
  window.focus();
}

// Memory trims. GPU acceleration stays on: the drawing canvas is unusably slow when
// Chromium rasterizes it in software.

// Runs the network service inside the main process instead of a utility process.
app.commandLine.appendSwitch("enable-features", "NetworkServiceInProcess2");

/** Opens the editor window and loads the renderer from Vite in dev or disk in production. */
function createWindow() {
  const windowState = loadWindowState();

  const window = new BrowserWindow({
    ...windowState.options,
    minWidth: 640,
    minHeight: 420,
    show: false,
    icon: appIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "../preload/preload.cjs"),
      sandbox: true,
    },
  });

  trackWindowState(window);

  const showWindow = () => {
    window.off("ready-to-show", showWindow);
    window.webContents.off("did-finish-load", showWindow);

    if (window.isDestroyed()) {
      return;
    }

    if (windowState.maximized) {
      window.maximize();
    }

    window.show();
  };

  window.once("ready-to-show", showWindow);

  // Wayland can defer the first paint until the hidden window is shown.
  if (process.platform === "linux") {
    window.webContents.once("did-finish-load", showWindow);
  }

  window.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url);

    return { action: "deny" };
  });

  // Section links push history entries; mouse Back/Forward buttons (app commands on Linux)
  // and trackpad swipes (macOS) step through them. History steps never leave the page.
  const navigate = (direction: "back" | "forward") => {
    const history = window.webContents.navigationHistory;

    if (direction === "back" && history.canGoBack()) {
      history.goBack();
    } else if (direction === "forward" && history.canGoForward()) {
      history.goForward();
    }
  };

  window.on("app-command", (_event, command) => {
    if (command === "browser-backward") {
      navigate("back");
    } else if (command === "browser-forward") {
      navigate("forward");
    }
  });
  window.on("swipe", (_event, direction) => {
    if (direction === "right") {
      navigate("back");
    } else if (direction === "left") {
      navigate("forward");
    }
  });

  // Any page this window navigates to inherits the preload bridge, so keep the editor loaded.
  window.webContents.on("will-navigate", (event) => event.preventDefault());

  // The guard above also cancels the renderer's own location.reload(), so it asks here.
  window.webContents.ipc.on("app:reload", () => window.webContents.reload());

  window.webContents.ipc.on("spelling:add-word", (_event, word: string) =>
    window.webContents.session.addWordToSpellCheckerDictionary(word),
  );

  const devServerUrl = process.env["ELECTRON_RENDERER_URL"];

  if (!app.isPackaged && devServerUrl) {
    void window.loadURL(devServerUrl);

    return;
  }

  void window.loadFile(join(__dirname, "../renderer/index.html"));
}

void app.whenReady().then(() => {
  if (!hasInstanceLock) {
    return;
  }

  if (!app.isPackaged) {
    app.dock?.setIcon(appIcon);
  }

  registerDocumentsFolder();
  registerExternalFiles();
  registerPdfExport();
  registerDocxExport();
  registerUpdates();
  queueExternalFiles(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd());

  if (app.isPackaged) {
    app.setAsDefaultProtocolClient("lunarscribe");
  }

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
