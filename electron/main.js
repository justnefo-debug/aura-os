'use strict';

const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  session,
} = require('electron');

const { BackendSupervisor, DEFAULT_HOST, DEFAULT_PORT } = require('./supervisor');

const REPO_ROOT = path.resolve(__dirname, '..');
const BACKEND_BASE_URL = `http://${DEFAULT_HOST}:${DEFAULT_PORT}`;
const TELEMETRY_INTERVAL_MS = 2000;
const HTTP_TIMEOUT_MS = 10000;
const MAX_GOAL_LENGTH = 2000;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const GLOBAL_HOTKEY = 'CommandOrControl+Shift+Space';

const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const AURA_TOKEN = crypto.randomBytes(32).toString('hex');

let mainWindow = null;
let supervisor = null;
let telemetryTimer = null;
let telemetryInFlight = false;
let activeStreamRequest = null;
let isQuitting = false;

function sendToRenderer(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  const wc = mainWindow.webContents;
  if (!wc || wc.isDestroyed()) {
    return;
  }
  wc.send(channel, payload);
}

function validateGoal(goal) {
  if (typeof goal !== 'string') {
    throw new Error('Goal must be a string');
  }
  const trimmed = goal.trim();
  if (!trimmed || trimmed.length > MAX_GOAL_LENGTH) {
    throw new Error(`Goal must be between 1 and ${MAX_GOAL_LENGTH} characters`);
  }
  return trimmed;
}

function validateId(value, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

function validateApprove(value) {
  if (typeof value !== 'boolean') {
    throw new Error('approve must be a boolean');
  }
  return value;
}

function requestBackendJson(method, urlPath, bodyObj = null, timeoutMs = HTTP_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj === null ? null : Buffer.from(JSON.stringify(bodyObj), 'utf8');
    const headers = {
      'X-Aura-Token': AURA_TOKEN,
    };
    if (payload !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }

    const req = http.request(
      `${BACKEND_BASE_URL}${urlPath}`,
      {
        method,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = null;
          if (raw) {
            try {
              parsed = JSON.parse(raw);
            } catch {
              parsed = { raw };
            }
          }
          resolve({ statusCode: res.statusCode || 0, data: parsed });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Backend request ${method} ${urlPath} timed out`));
    });
    req.on('error', reject);

    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

function abortActiveStream() {
  if (activeStreamRequest) {
    const req = activeStreamRequest;
    activeStreamRequest = null;
    try {
      req.destroy();
    } catch {
      // Ignore cleanup errors.
    }
  }
}

function subscribeRunEvents(runId) {
  abortActiveStream();

  const urlPath = `/runs/${encodeURIComponent(runId)}/events`;
  const req = http.request(
    `${BACKEND_BASE_URL}${urlPath}`,
    {
      method: 'GET',
      headers: {
        'X-Aura-Token': AURA_TOKEN,
        Accept: 'text/event-stream',
      },
    },
    (res) => {
      if (res.statusCode !== 200) {
        sendToRenderer('aura:event', {
          runId,
          event: 'error',
          data: { error: `SSE stream returned HTTP ${res.statusCode}` },
        });
        res.resume();
        return;
      }

      let buffer = '';
      res.setEncoding('utf8');

      res.on('data', (chunk) => {
        buffer += chunk.replace(/\r\n/g, '\n');
        let boundary = buffer.indexOf('\n\n');

        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          boundary = buffer.indexOf('\n\n');

          if (!frame.trim()) {
            continue;
          }

          let eventType = 'message';
          const dataLines = [];

          for (const line of frame.split('\n')) {
            if (line.startsWith(':')) {
              continue;
            }
            if (line.startsWith('event:')) {
              eventType = line.slice(6).trim() || 'message';
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trimStart());
            }
          }

          if (dataLines.length === 0) {
            continue;
          }

          const rawData = dataLines.join('\n');
          let parsed = null;
          try {
            parsed = JSON.parse(rawData);
          } catch {
            parsed = { raw: rawData };
          }

          sendToRenderer('aura:event', {
            runId,
            event: eventType,
            data: parsed,
          });
        }
      });

      res.on('end', () => {
        if (activeStreamRequest === req) {
          activeStreamRequest = null;
        }
      });
    }
  );

  req.on('error', (err) => {
    if (activeStreamRequest === req) {
      activeStreamRequest = null;
    }
    if (!isQuitting && !req.destroyed) {
      sendToRenderer('aura:event', {
        runId,
        event: 'error',
        data: { error: `SSE connection error: ${err.message}` },
      });
    }
  });

  activeStreamRequest = req;
  req.end();
}

function startTelemetryPolling() {
  stopTelemetryPolling();

  const pollOnce = async () => {
    if (telemetryInFlight || isQuitting) {
      return;
    }
    telemetryInFlight = true;
    try {
      const res = await requestBackendJson('GET', '/telemetry', null, 1800);
      if (res.statusCode === 200 && res.data) {
        sendToRenderer('aura:telemetry', res.data);
      }
    } catch {
      // Backend may be restarting; retry on next interval.
    } finally {
      telemetryInFlight = false;
    }
  };

  void pollOnce();
  telemetryTimer = setInterval(() => {
    void pollOnce();
  }, TELEMETRY_INTERVAL_MS);
}

function stopTelemetryPolling() {
  if (telemetryTimer) {
    clearInterval(telemetryTimer);
    telemetryTimer = null;
  }
}

function toggleWindowVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  }
}

function hardenSessionCsp() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = {
      ...details.responseHeaders,
      'Content-Security-Policy': [STRICT_CSP],
    };
    callback({ responseHeaders });
  });
}

function createMainWindow() {
  const win = new BrowserWindow({
    frame: false,
    fullscreen: true,
    alwaysOnTop: false,
    show: false,
    backgroundColor: '#090d16',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  const indexPath = path.join(REPO_ROOT, 'frontend', 'dist', 'index.html');
  void win.loadFile(indexPath);

  mainWindow = win;
  return win;
}

function registerIpcHandlers() {
  ipcMain.handle('aura:submit', async (_event, goal) => {
    const validatedGoal = validateGoal(goal);
    const res = await requestBackendJson('POST', '/runs', { goal: validatedGoal });
    if (res.statusCode !== 200 || !res.data || typeof res.data.run_id !== 'string') {
      const detail = (res.data && res.data.detail) || `HTTP ${res.statusCode}`;
      throw new Error(`Failed to start run: ${detail}`);
    }

    const runId = validateId(res.data.run_id, 'run_id');
    subscribeRunEvents(runId);
    return { run_id: runId };
  });

  ipcMain.handle('aura:respond', async (_event, runId, actionId, approve) => {
    const validatedRunId = validateId(runId, 'runId');
    const validatedActionId = validateId(actionId, 'actionId');
    const validatedApprove = validateApprove(approve);

    const urlPath = `/runs/${encodeURIComponent(validatedRunId)}/actions/${encodeURIComponent(validatedActionId)}`;
    const res = await requestBackendJson('POST', urlPath, { approve: validatedApprove });
    if (res.statusCode !== 200) {
      const detail = (res.data && res.data.detail) || `HTTP ${res.statusCode}`;
      throw new Error(`Failed to submit confirmation decision: ${detail}`);
    }
    return res.data;
  });
}

async function shutdownCleanly() {
  if (isQuitting) {
    return;
  }
  isQuitting = true;
  stopTelemetryPolling();
  abortActiveStream();
  globalShortcut.unregisterAll();
  if (supervisor) {
    await supervisor.stop();
  }
}

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => {
    event.preventDefault();
  });
});

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    hardenSessionCsp();
    registerIpcHandlers();

    supervisor = new BackendSupervisor({
      repoRoot: REPO_ROOT,
      token: AURA_TOKEN,
      onLog: (msg) => {
        console.log(msg);
      },
      onFatal: (err) => {
        console.error(err.message);
        sendToRenderer('aura:event', {
          runId: null,
          event: 'error',
          data: { error: err.message },
        });
      },
    });

    createMainWindow();

    const registered = globalShortcut.register(GLOBAL_HOTKEY, toggleWindowVisibility);
    if (!registered) {
      console.error(`[main] failed to register global shortcut ${GLOBAL_HOTKEY}`);
    }

    try {
      await supervisor.start();
      startTelemetryPolling();
    } catch (err) {
      console.error(`[main] backend startup error: ${err.message}`);
      sendToRenderer('aura:event', {
        runId: null,
        event: 'error',
        data: { error: `Backend startup failed: ${err.message}` },
      });
    }
  });

  app.on('before-quit', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      void shutdownCleanly().finally(() => {
        app.quit();
      });
    }
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      void shutdownCleanly().finally(() => {
        app.exit(0);
      });
    });
  }
}
