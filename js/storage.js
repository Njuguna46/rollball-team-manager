/* Firebase-backed shared storage */
(function (global) {
  "use strict";

  const POSITIONS = ["Right Wing", "Left Wing", "Center", "Breaker", "Keeper 1", "Keeper 2"];

  let fb = null;

  function waitForFirebase() {
    return new Promise((resolve) => {
      if (global.FirebaseDB) return resolve(global.FirebaseDB);
      global.addEventListener("firebase-ready", () => resolve(global.FirebaseDB), { once: true });
    });
  }

  function defaultState() {
    return {
      players: [],
      teams: [],
      captains: { boys: [null, null], girls: [null, null] },
      whatsapp: ""
    };
  }

  function toArray(obj) {
    if (!obj) return [];
    return Object.keys(obj).map(key => ({ id: key, ...obj[key] }));
  }

  /* ---------- Listen for real-time changes ---------- */
  async function listen(callback) {
    fb = await waitForFirebase();
    const { db, ref, onValue } = fb;

    onValue(ref(db, "/"), (snapshot) => {
      const data = snapshot.val() || {};
      callback({
        players: toArray(data.players),
        teams: toArray(data.teams),
        captains: data.captains || { boys: [null, null], girls: [null, null] },
        whatsapp: data.whatsapp || ""
      });
    });
  }

  /* ---------- Players ---------- */
  async function addPlayer(player) {
    fb = fb || await waitForFirebase();
    const { db, ref, push, set } = fb;
    const newRef = push(ref(db, "players"));
    await set(newRef, {
      name: player.name,
      gender: player.gender,
      position: player.position,
      teamId: null
    });
  }

  async function deletePlayer(playerId) {
    fb = fb || await waitForFirebase();
    const { db, ref, remove } = fb;
    await remove(ref(db, "players/" + playerId));
  }

  /* ---------- Teams ---------- */
  async function addTeam(team) {
    fb = fb || await waitForFirebase();
    const { db, ref, push, set } = fb;
    const newRef = push(ref(db, "teams"));
    await set(newRef, { name: team.name, gender: team.gender });
    return newRef.key;
  }

  async function deleteTeam(teamId, playerIds) {
    fb = fb || await waitForFirebase();
    const { db, ref, update, remove } = fb;

    const updates = {};
    (playerIds || []).forEach(pid => {
      updates[`players/${pid}/teamId`] = null;
    });
    if (Object.keys(updates).length) await update(ref(db), updates);
    await remove(ref(db, "teams/" + teamId));
  }

  async function clearAllTeams(players) {
    fb = fb || await waitForFirebase();
    const { db, ref, update, remove } = fb;

    const updates = {};
    (players || []).forEach(p => {
      updates[`players/${p.id}/teamId`] = null;
    });
    if (Object.keys(updates).length) await update(ref(db), updates);
    await remove(ref(db, "teams"));
  }

  async function movePlayer(playerId, newTeamId) {
    fb = fb || await waitForFirebase();
    const { db, ref, update } = fb;
    await update(ref(db, "players/" + playerId), { teamId: newTeamId });
  }

  async function removePlayerFromTeam(playerId) {
    fb = fb || await waitForFirebase();
    const { db, ref, update } = fb;
    await update(ref(db, "players/" + playerId), { teamId: null });
  }

  /* ---------- Auto-split (single batch write) ---------- */
  async function autoSplit(count) {
    fb = fb || await waitForFirebase();
    const { db, ref, update } = fb;

    const snapshot = await new Promise((resolve) => {
      const unsub = fb.onValue(fb.ref(db, "/"), (snap) => {
        unsub();
        resolve(snap.val() || {});
      });
    });

    const players = toArray(snapshot.players);
    const updates = {};
    updates["teams"] = null;

    ["boys", "girls"].forEach(gender => {
      const group = players.filter(p => p.gender === gender);
      if (!group.length) return;

      const buckets = {};
      POSITIONS.forEach(pos => { buckets[pos] = []; });
      group.forEach(p => {
        if (!buckets[p.position]) buckets[p.position] = [];
        buckets[p.position].push(p);
      });

      const teamIds = [];
      for (let i = 0; i < count; i++) {
        const key = fb.push(fb.ref(db, "teams")).key;
        teamIds.push(key);
        updates[`teams/${key}`] = {
          name: (gender === "boys" ? "Boys" : "Girls") + " Team " + (i + 1),
          gender
        };
      }

      let cursor = 0;
      POSITIONS.forEach(pos => {
        const arr = buckets[pos].slice().sort(() => Math.random() - 0.5);
        arr.forEach(p => {
          updates[`players/${p.id}/teamId`] = teamIds[cursor % teamIds.length];
          cursor++;
        });
      });
    });

    await update(ref(db), updates);
  }

  /* ---------- Captains ---------- */
  async function saveCaptain(gender, slot, playerId) {
    fb = fb || await waitForFirebase();
    const { db, ref, set } = fb;
    await set(ref(db, `captains/${gender}/${slot}`), playerId || null);
  }

  /* ---------- WhatsApp ---------- */
  async function saveWhatsapp(url) {
    fb = fb || await waitForFirebase();
    const { db, ref, set } = fb;
    await set(ref(db, "whatsapp"), url || null);
  }

  /* ---------- Export ---------- */
  function buildExport(state) {
    const teams = state.teams.map(t => ({
      id: t.id, name: t.name, gender: t.gender,
      players: state.players
        .filter(p => p.teamId === t.id)
        .map(p => ({ id: p.id, name: p.name, position: p.position }))
    }));

    const captains = {
      boys: state.captains.boys.map(id => {
        const p = state.players.find(x => x.id === id);
        return p ? { id: p.id, name: p.name, position: p.position } : null;
      }),
      girls: state.captains.girls.map(id => {
        const p = state.players.find(x => x.id === id);
        return p ? { id: p.id, name: p.name, position: p.position } : null;
      })
    };

    return {
      exportedAt: new Date().toISOString(),
      club: "Karatina University Rollball",
      whatsapp: state.whatsapp,
      players: state.players.map(p => ({
        id: p.id, name: p.name, gender: p.gender,
        position: p.position, teamId: p.teamId
      })),
      teams,
      captains
    };
  }

  global.RollballStorage = {
    POSITIONS, defaultState, listen,
    addPlayer, deletePlayer,
    addTeam, deleteTeam, clearAllTeams,
    movePlayer, removePlayerFromTeam,
    autoSplit, saveCaptain, saveWhatsapp, buildExport
  };
})(window);