/* Shared storage + schema helpers */
(function (global) {
  "use strict";

  const STORAGE_KEY = "karatina_rollball_v1";
  const POSITIONS = ["Right Wing", "Left Wing", "Center", "Breaker", "Keeper 1", "Keeper 2"];

  function defaultState() {
    return {
      players: [],
      teams: [],
      captains: { boys: [null, null], girls: [null, null] },
      whatsapp: ""
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed);
    } catch (e) {
      console.warn("Could not load saved data:", e);
      return defaultState();
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.warn("Save failed:", e);
      return false;
    }
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  global.RollballStorage = { STORAGE_KEY, POSITIONS, defaultState, load, save, uid, esc };
})(window);