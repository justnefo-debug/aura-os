'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aura', {
  submit(goal) {
    return ipcRenderer.invoke('aura:submit', goal);
  },

  respond(runId, actionId, approve) {
    return ipcRenderer.invoke('aura:respond', runId, actionId, approve);
  },

  onEvent(cb) {
    if (typeof cb !== 'function') {
      throw new TypeError('onEvent callback must be a function');
    }
    const handler = (_event, payload) => {
      cb(payload);
    };
    ipcRenderer.on('aura:event', handler);
    return () => {
      ipcRenderer.removeListener('aura:event', handler);
    };
  },

  onTelemetry(cb) {
    if (typeof cb !== 'function') {
      throw new TypeError('onTelemetry callback must be a function');
    }
    const handler = (_event, payload) => {
      cb(payload);
    };
    ipcRenderer.on('aura:telemetry', handler);
    return () => {
      ipcRenderer.removeListener('aura:telemetry', handler);
    };
  },
});
