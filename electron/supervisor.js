'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8765;
const MAX_RESTARTS = 3;
const SHUTDOWN_GRACE_MS = 3000;
const HEALTH_POLL_INTERVAL_MS = 250;
const HEALTH_REQUEST_TIMEOUT_MS = 1500;
const STARTUP_READY_TIMEOUT_MS = 20000;

function resolvePythonExecutable(repoRoot) {
  const venvPython = path.join(repoRoot, '.venv', 'bin', 'python');
  if (fs.existsSync(venvPython)) {
    return venvPython;
  }
  return 'python3';
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function httpGetJson(url, token, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      {
        method: 'GET',
        headers: {
          'X-Aura-Token': token,
        },
        timeout: timeoutMs,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          let parsed = null;
          if (body) {
            try {
              parsed = JSON.parse(body);
            } catch {
              parsed = null;
            }
          }
          resolve({ statusCode: res.statusCode || 0, body: parsed });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`GET ${url} timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

class BackendSupervisor {
  constructor(options) {
    if (!options || typeof options.token !== 'string' || !options.token) {
      throw new Error('BackendSupervisor requires a non-empty token string');
    }

    this.repoRoot = options.repoRoot || path.resolve(__dirname, '..');
    this.token = options.token;
    this.host = options.host || DEFAULT_HOST;
    this.port = Number(options.port || DEFAULT_PORT);
    this.maxRestarts = Number.isInteger(options.maxRestarts) ? options.maxRestarts : MAX_RESTARTS;
    this.shutdownGraceMs = Number.isInteger(options.shutdownGraceMs)
      ? options.shutdownGraceMs
      : SHUTDOWN_GRACE_MS;
    this.onReady = typeof options.onReady === 'function' ? options.onReady : () => {};
    this.onFatal = typeof options.onFatal === 'function' ? options.onFatal : () => {};
    this.onLog = typeof options.onLog === 'function' ? options.onLog : () => {};

    this.child = null;
    this.restartCount = 0;
    this.stopping = false;
    this.ready = false;
    this.restartTimer = null;
    this.stopPromise = null;
  }

  getBaseUrl() {
    return `http://${this.host}:${this.port}`;
  }

  start() {
    if (this.stopping) {
      return Promise.reject(new Error('Supervisor is shutting down'));
    }
    if (this.child) {
      return this.waitForHealth(STARTUP_READY_TIMEOUT_MS);
    }

    this._spawnChild();
    return this.waitForHealth(STARTUP_READY_TIMEOUT_MS).then((health) => {
      this.ready = true;
      this.onReady(health);
      return health;
    });
  }

  _spawnChild() {
    const pythonExe = resolvePythonExecutable(this.repoRoot);
    const args = [
      '-m',
      'uvicorn',
      'backend.app:app',
      '--host',
      this.host,
      '--port',
      String(this.port),
    ];

    const env = {
      ...process.env,
      AURA_TOKEN: this.token,
      AURA_ELECTRON_PID: String(process.pid),
    };

    this.onLog(`[supervisor] starting ${pythonExe} ${args.join(' ')}`);

    const child = spawn(pythonExe, args, {
      cwd: this.repoRoot,
      env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.child = child;
    this.ready = false;

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const text = chunk.trim();
      if (text) {
        this.onLog(`[backend] ${text}`);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      const text = chunk.trim();
      if (text) {
        this.onLog(`[backend] ${text}`);
      }
    });

    child.on('error', (err) => {
      this.onLog(`[supervisor] failed to spawn backend: ${err.message}`);
    });

    child.on('exit', (code, signal) => {
      if (this.child === child) {
        this.child = null;
      }
      this.ready = false;

      if (this.stopping) {
        this.onLog(`[supervisor] backend exited during shutdown (code=${code}, signal=${signal})`);
        return;
      }

      this.onLog(`[supervisor] backend exited unexpectedly (code=${code}, signal=${signal})`);
      this._scheduleRestart(code, signal);
    });
  }

  _scheduleRestart(code, signal) {
    if (this.restartCount >= this.maxRestarts) {
      const err = new Error(
        `Backend crashed and exceeded max restarts (${this.maxRestarts}); last exit code=${code}, signal=${signal}`
      );
      this.onLog(`[supervisor] ${err.message}`);
      this.onFatal(err);
      return;
    }

    this.restartCount += 1;
    const backoffMs = 500 * this.restartCount;
    this.onLog(
      `[supervisor] scheduling restart ${this.restartCount}/${this.maxRestarts} in ${backoffMs}ms`
    );

    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.stopping) {
        return;
      }
      this._spawnChild();
      this.waitForHealth(STARTUP_READY_TIMEOUT_MS)
        .then((health) => {
          this.ready = true;
          this.onReady(health);
        })
        .catch((err) => {
          this.onLog(`[supervisor] health check failed after restart: ${err.message}`);
        });
    }, backoffMs);
  }

  async waitForHealth(timeoutMs = STARTUP_READY_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    const healthUrl = `${this.getBaseUrl()}/health`;
    let lastError = null;

    while (!this.stopping && Date.now() < deadline) {
      try {
        const res = await httpGetJson(healthUrl, this.token, HEALTH_REQUEST_TIMEOUT_MS);
        if (res.statusCode === 200) {
          return res.body;
        }
        lastError = new Error(`GET /health returned HTTP ${res.statusCode}`);
      } catch (err) {
        lastError = err;
      }
      await delay(HEALTH_POLL_INTERVAL_MS);
    }

    if (this.stopping) {
      throw new Error('Supervisor stopped before backend became healthy');
    }
    throw lastError || new Error(`Backend did not become healthy within ${timeoutMs}ms`);
  }

  stop() {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    this.stopping = true;
    this.ready = false;

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      this.stopPromise = Promise.resolve();
      return this.stopPromise;
    }

    this.stopPromise = new Promise((resolve) => {
      let settled = false;
      let killTimer = null;

      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (killTimer) {
          clearTimeout(killTimer);
          killTimer = null;
        }
        resolve();
      };

      child.once('exit', finish);

      try {
        child.kill('SIGTERM');
      } catch {
        finish();
        return;
      }

      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          this.onLog('[supervisor] backend did not exit after SIGTERM; sending SIGKILL');
          try {
            child.kill('SIGKILL');
          } catch {
            finish();
            return;
          }
          setTimeout(finish, 1000);
        } else {
          finish();
        }
      }, this.shutdownGraceMs);
    });

    return this.stopPromise;
  }
}

module.exports = {
  BackendSupervisor,
  DEFAULT_HOST,
  DEFAULT_PORT,
  MAX_RESTARTS,
  SHUTDOWN_GRACE_MS,
  resolvePythonExecutable,
};
