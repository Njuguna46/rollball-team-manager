/* Firebase-backed shared storage */
(function (global) {
  "use strict";

  const POSITIONS = ["Right Wing", "Left Wing", "Center", "Breaker", "Keeper 1", "Keeper 2"];
  const NODES = ["players", "teams", "captains", "whatsapp", "leagues", "payments", "settings"];

  let fb = null;

  function waitForFirebase() {
    return new Promise((resolve) => {
      if (global.FirebaseDB) return resolve(global.FirebaseDB);
      global.addEventListener("firebase-ready", () => resolve(global.FirebaseDB), { once: true });
    });
  }
  async function F() { return (fb = fb || await waitForFirebase()); }

  function defaultState() {
    return {
      players: [],
      teams: [],
      captains: { boys: [null, null], girls: [null, null] },
      whatsapp: "",
      leagues: [],
      payments: {},
      settings: { registrationOpen: true }
    };
  }

  function toArray(obj) {
    if (!obj) return [];
    return Object.keys(obj).map(key => ({ id: key, ...obj[key] }));
  }

  function normCaptains(c) {
    const out = { boys: [null, null], girls: [null, null] };
    ["boys", "girls"].forEach(g => {
      const v = c && c[g];
      if (!v) return;
      [0, 1].forEach(i => { out[g][i] = v[i] || null; });
    });
    return out;
  }

  function playedCount(p) {
    return POSITIONS.filter(pos => p.played && p.played[pos]).length;
  }
  function hasPlayedAll(p) { return playedCount(p) === POSITIONS.length; }

  /* ---------- Real-time listeners ---------- */
  async function listen(callback, onError) {
    const { db, ref, onValue } = await F();
    const raw = {};
    const loaded = new Set();

    const emit = () => {
      if (loaded.size < NODES.length) return;
      callback({
        players: toArray(raw.players),
        teams: toArray(raw.teams),
        captains: normCaptains(raw.captains),
        whatsapp: raw.whatsapp || "",
        leagues: toArray(raw.leagues),
        payments: raw.payments || {},
        settings: { registrationOpen: !(raw.settings && raw.settings.registrationOpen === false) }
      });
    };

    NODES.forEach(n => {
      onValue(ref(db, n), snap => {
        raw[n] = snap.val();
        loaded.add(n);
        emit();
      }, err => onError && onError(err));
    });

    onValue(ref(db, ".info/connected"), snap => {
      if (listen.onConn) listen.onConn(!!snap.val());
    });
  }

  /* ---------- Auth / admins ---------- */
  async function watchAuth(cb) {
    const { auth, onAuthStateChanged } = await F();
    onAuthStateChanged(auth, cb);
  }
  async function signIn(email, password) {
    const { auth, signInWithEmailAndPassword } = await F();
    return signInWithEmailAndPassword(auth, email, password);
  }
  async function signOutUser() {
    const { auth, signOut } = await F();
    return signOut(auth);
  }
  function watchAdmin(uid, cb) {
    const { db, ref, onValue } = fb;
    return onValue(ref(db, "admins/" + uid), s => cb(s.exists()), () => cb(false));
  }
  function watchAdminList(cb, onError) {
    const { db, ref, onValue } = fb;
    return onValue(ref(db, "admins"), s => {
      const v = s.val() || {};
      cb(Object.keys(v).map(uid => ({ uid, email: typeof v[uid] === "string" ? v[uid] : "" })));
    }, err => onError && onError(err));
  }
  async function addAdmin(uid, email) {
    const { db, ref, set } = await F();
    await set(ref(db, "admins/" + uid), email || "admin");
  }
  async function removeAdmin(uid) {
    const { db, ref, remove } = await F();
    await remove(ref(db, "admins/" + uid));
  }

  /* ---------- Players ---------- */
  async function addPlayer(player) {
    const { db, ref, push, set } = await F();
    const newRef = push(ref(db, "players"));
    await set(newRef, {
      name: player.name,
      gender: player.gender,
      position: player.position,
      createdAt: Date.now()
    });
  }

  async function updatePlayer(id, fields, state) {
    const { db, ref, update } = await F();
    const old = state.players.find(p => p.id === id);
    const updates = {};
    Object.keys(fields).forEach(k => { updates[`players/${id}/${k}`] = fields[k]; });
    if (old && fields.gender && fields.gender !== old.gender) {
      updates[`players/${id}/teamId`] = null;
      ["boys", "girls"].forEach(g => {
        [0, 1].forEach(i => {
          if (state.captains[g][i] === id) updates[`captains/${g}/${i}`] = null;
        });
      });
    }
    await update(ref(db), updates);
  }

  /* Deletes the player plus any captain slot / league payments pointing at them */
  async function deletePlayer(playerId, state) {
    const { db, ref, update } = await F();
    const updates = { ["players/" + playerId]: null };
    ["boys", "girls"].forEach(g => {
      [0, 1].forEach(i => {
        if (state.captains[g][i] === playerId) updates[`captains/${g}/${i}`] = null;
      });
    });
    Object.keys(state.payments || {}).forEach(lid => {
      if (state.payments[lid] && state.payments[lid][playerId]) {
        updates[`payments/${lid}/${playerId}`] = null;
      }
    });
    await update(ref(db), updates);
  }

  async function setPlayed(playerId, position, value) {
    const { db, ref, set } = await F();
    await set(ref(db, `players/${playerId}/played/${position}`), value ? true : null);
  }

  /* ---------- Teams ---------- */
  async function addTeam(team) {
    const { db, ref, push, set } = await F();
    const newRef = push(ref(db, "teams"));
    await set(newRef, { name: team.name, gender: team.gender });
    return newRef.key;
  }

  async function deleteTeam(teamId, playerIds) {
    const { db, ref, update } = await F();
    const updates = { ["teams/" + teamId]: null };
    (playerIds || []).forEach(pid => { updates[`players/${pid}/teamId`] = null; });
    await update(ref(db), updates);
  }

  async function clearAllTeams(state) {
    const { db, ref, update } = await F();
    const updates = {};
    state.teams.forEach(t => { updates["teams/" + t.id] = null; });
    state.players.forEach(p => { if (p.teamId) updates[`players/${p.id}/teamId`] = null; });
    if (Object.keys(updates).length) await update(ref(db), updates);
  }

  async function movePlayer(playerId, newTeamId) {
    const { db, ref, set } = await F();
    await set(ref(db, `players/${playerId}/teamId`), newTeamId);
  }

  async function removePlayerFromTeam(playerId) {
    const { db, ref, set } = await F();
    await set(ref(db, `players/${playerId}/teamId`), null);
  }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---------- Auto-split (single batch write) ---------- */
  async function autoSplit(count) {
    const { db, ref, push, update, get } = await F();

    const [pSnap, tSnap] = await Promise.all([get(ref(db, "players")), get(ref(db, "teams"))]);
    const players = toArray(pSnap.val());
    const oldTeams = tSnap.val() || {};
    const updates = {};

    // Remove old teams one by one (a parent path and its children can't be in the same update)
    Object.keys(oldTeams).forEach(id => { updates["teams/" + id] = null; });
    players.forEach(p => { updates[`players/${p.id}/teamId`] = null; });

    ["boys", "girls"].forEach(gender => {
      const group = players.filter(p => p.gender === gender);
      if (!group.length) return;

      const buckets = {};
      POSITIONS.forEach(pos => { buckets[pos] = []; });
      group.forEach(p => {
        (buckets[p.position] = buckets[p.position] || []).push(p);
      });

      const teamIds = [];
      for (let i = 0; i < count; i++) {
        const key = push(ref(db, "teams")).key;
        teamIds.push(key);
        updates[`teams/${key}`] = {
          name: (gender === "boys" ? "Boys" : "Girls") + " Team " + (i + 1),
          gender
        };
      }

      let cursor = 0;
      Object.keys(buckets).forEach(pos => {
        shuffle(buckets[pos].slice()).forEach(p => {
          updates[`players/${p.id}/teamId`] = teamIds[cursor % teamIds.length];
          cursor++;
        });
      });
    });

    await update(ref(db), updates);
  }

  /* ---------- Captains / WhatsApp / settings ---------- */
  async function saveCaptain(gender, slot, playerId) {
    const { db, ref, set } = await F();
    await set(ref(db, `captains/${gender}/${slot}`), playerId || null);
  }

  async function saveWhatsapp(url) {
    const { db, ref, set } = await F();
    await set(ref(db, "whatsapp"), url || null);
  }

  async function setRegistrationOpen(open) {
    const { db, ref, set } = await F();
    await set(ref(db, "settings/registrationOpen"), !!open);
  }

  /* ---------- Leagues & payments ---------- */
  async function addLeague({ name, fee }) {
    const { db, ref, push, set } = await F();
    const r = push(ref(db, "leagues"));
    await set(r, { name, fee, createdAt: Date.now() });
    return r.key;
  }

  async function updateLeague(id, fields) {
    const { db, ref, update } = await F();
    await update(ref(db, "leagues/" + id), fields);
  }

  async function deleteLeague(id) {
    const { db, ref, update } = await F();
    await update(ref(db), { ["leagues/" + id]: null, ["payments/" + id]: null });
  }

  async function setPayment(leagueId, playerId, amount) {
    const { db, ref, set } = await F();
    await set(ref(db, `payments/${leagueId}/${playerId}`),
      amount ? { amount, paidAt: Date.now() } : null);
  }

  /* ---------- Export ---------- */
  function csvCell(v) {
    const s = String(v == null ? "" : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(rows) {
    return "\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\r\n");
  }
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

  function buildTeamsCsv(state) {
    const cap = new Set([...state.captains.boys, ...state.captains.girls].filter(Boolean));
    const rows = [["Team", "Gender", "Player", "Position", "Captain", "Positions played"]];
    const add = (teamName, gender, p) => rows.push([
      teamName, gender, p.name, p.position, cap.has(p.id) ? "Yes" : "",
      playedCount(p) + "/" + POSITIONS.length
    ]);

    state.teams.slice().sort((a, b) => a.gender.localeCompare(b.gender) || byName(a, b)).forEach(t => {
      state.players.filter(p => p.teamId === t.id).sort(byName).forEach(p => add(t.name, t.gender, p));
    });
    const teamIds = new Set(state.teams.map(t => t.id));
    state.players.filter(p => !p.teamId || !teamIds.has(p.teamId)).sort(byName)
      .forEach(p => add("Unassigned", p.gender, p));
    return toCsv(rows);
  }

  function buildPaymentsCsv(state, leagueId) {
    const lg = state.leagues.find(l => l.id === leagueId);
    if (!lg) return "";
    const pays = state.payments[leagueId] || {};
    const rows = [["League", "Fee (Sh)", "Player", "Gender", "Status", "Amount paid (Sh)", "Date paid"]];
    state.players.slice().sort(byName).forEach(p => {
      const pay = pays[p.id];
      rows.push([
        lg.name, lg.fee, p.name, p.gender, pay ? "Paid" : "Not paid",
        pay ? pay.amount : "", pay ? new Date(pay.paidAt).toLocaleDateString() : ""
      ]);
    });
    return toCsv(rows);
  }

  function buildExport(state) {
    const teams = state.teams.map(t => ({
      id: t.id, name: t.name, gender: t.gender,
      players: state.players
        .filter(p => p.teamId === t.id)
        .map(p => ({ id: p.id, name: p.name, position: p.position }))
    }));

    const cap = g => state.captains[g].map(id => {
      const p = state.players.find(x => x.id === id);
      return p ? { id: p.id, name: p.name, position: p.position } : null;
    });

    return {
      exportedAt: new Date().toISOString(),
      club: "Karatina University Rollball",
      whatsapp: state.whatsapp,
      players: state.players.map(p => ({
        id: p.id, name: p.name, gender: p.gender,
        position: p.position, teamId: p.teamId || null,
        positionsPlayed: POSITIONS.filter(pos => p.played && p.played[pos])
      })),
      teams,
      captains: { boys: cap("boys"), girls: cap("girls") },
      leagues: state.leagues.map(l => ({
        id: l.id, name: l.name, fee: l.fee,
        payments: Object.keys(state.payments[l.id] || {}).map(pid => ({
          playerId: pid, ...state.payments[l.id][pid]
        }))
      }))
    };
  }

  global.RollballStorage = {
    POSITIONS, defaultState, listen, playedCount, hasPlayedAll,
    watchAuth, signIn, signOutUser, watchAdmin, watchAdminList, addAdmin, removeAdmin,
    addPlayer, updatePlayer, deletePlayer, setPlayed,
    addTeam, deleteTeam, clearAllTeams, movePlayer, removePlayerFromTeam, autoSplit,
    saveCaptain, saveWhatsapp, setRegistrationOpen,
    addLeague, updateLeague, deleteLeague, setPayment,
    buildExport, buildTeamsCsv, buildPaymentsCsv
  };
})(window);