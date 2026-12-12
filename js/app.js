(function () {
  "use strict";

  const S = window.RollballStorage;
  const POSITIONS = S.POSITIONS;

  // Group link shown to everyone until an admin saves a different one
  const DEFAULT_WHATSAPP = "https://chat.whatsapp.com/DEy38ARWQqHH8Pbf030lNp";

  let state = S.defaultState();
  let ready = false;
  let user = null;
  let isAdmin = false;
  let adminList = [];
  let unsubAdmin = null;
  let unsubAdminList = null;
  let editingId = null;

  const $ = id => document.getElementById(id);
  const byGender = g => state.players.filter(p => p.gender === g);
  const playerById = id => state.players.find(p => p.id === id);
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const money = n => "Sh " + Number(n || 0).toLocaleString();

  let toastTimer;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function fail(err, fallback) {
    console.error(err);
    if (err && (err.code === "PERMISSION_DENIED" || /permission/i.test(err.message || ""))) {
      toast("Not allowed. This action is for admins only.");
    } else {
      toast(fallback);
    }
  }

  /* Guard for every admin-only action (the database rules enforce this too). */
  function needAdmin() {
    if (isAdmin) return true;
    toast("Admins only. Log in first.");
    return false;
  }
  function needReady() {
    if (ready) return true;
    toast("Still connecting…");
    return false;
  }

  function download(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  const stamp = () => new Date().toISOString().slice(0, 10);

  /* ---------- navigation ---------- */
  const navButtons = document.querySelectorAll("#nav button");

  function showPage(page) {
    if (page === "download" && !isAdmin) page = "join";
    if (!$("page-" + page)) page = "join";
    navButtons.forEach(b => b.classList.toggle("active", b.dataset.page === page));
    document.querySelectorAll("main > section").forEach(s => s.classList.toggle("active", s.id === "page-" + page));
    if (location.hash !== "#" + page) history.replaceState(null, "", "#" + page);
    if (page === "download") refreshJsonPreview();
  }
  const currentPage = () => {
    const s = document.querySelector("main > section.active");
    return s ? s.id.replace("page-", "") : "join";
  };
  navButtons.forEach(btn => btn.addEventListener("click", () => showPage(btn.dataset.page)));

  /* ---------- connection + data ---------- */
  S.listen.onConn = ok => {
    const el = $("conn");
    el.textContent = ok ? "● online" : "● offline";
    el.className = "conn " + (ok ? "on" : "off");
  };

  S.listen(newState => {
    state = newState;
    ready = true;
    renderAll();
  }, err => {
    console.error("Firebase listen failed:", err);
    toast("Could not load data. Check Firebase config and rules.");
  }).catch(err => {
    console.error(err);
    toast("Could not connect to Firebase.");
  });

  /* ---------- auth ---------- */
  S.watchAuth(u => {
    user = u;
    isAdmin = false;
    adminList = [];
    if (unsubAdmin) { unsubAdmin(); unsubAdmin = null; }
    if (unsubAdminList) { unsubAdminList(); unsubAdminList = null; }

    if (!u) { applyAuthUI(); renderAll(); return; }

    unsubAdmin = S.watchAdmin(u.uid, ok => {
      isAdmin = ok;
      if (ok && !unsubAdminList) {
        unsubAdminList = S.watchAdminList(list => { adminList = list; renderAdmin(); }, () => {});
      } else if (!ok && unsubAdminList) {
        unsubAdminList(); unsubAdminList = null; adminList = [];
      }
      applyAuthUI();
      renderAll();
    });
  });

  function applyAuthUI() {
    document.body.classList.toggle("is-admin", isAdmin);
    document.querySelectorAll(".admin-only").forEach(el => { el.hidden = !isAdmin; });

    $("auth-status").textContent = !user ? "Guest" : (isAdmin ? "Admin: " : "Signed in: ") + (user.email || "");
    $("auth-btn").textContent = user ? "Log out" : "Admin login";

    $("login-card").hidden = !!user;
    $("notadmin-card").hidden = !(user && !isAdmin);
    if (user && !isAdmin) {
      $("na-email").textContent = user.email || "";
      $("na-uid").textContent = user.uid;
    }

    if (currentPage() === "download" && !isAdmin) showPage("join");
  }

  $("auth-btn").addEventListener("click", async () => {
    if (user) {
      await S.signOutUser();
      toast("Logged out.");
      showPage("join");
    } else {
      showPage("admin");
    }
  });
  $("na-logout").addEventListener("click", () => S.signOutUser());

  $("login-form").addEventListener("submit", async e => {
    e.preventDefault();
    const err = $("login-error");
    err.textContent = "";
    try {
      await S.signIn($("login-email").value.trim(), $("login-pass").value);
      $("login-pass").value = "";
      toast("Signed in.");
    } catch (ex) {
      console.error(ex);
      err.textContent = /network/i.test(ex.code || "")
        ? "No internet connection. Try again."
        : "Wrong email or password.";
    }
  });

  /* ---------- JOIN ---------- */
  $("player-form").addEventListener("submit", async e => {
    e.preventDefault();
    if (!needReady()) return;
    if (!state.settings.registrationOpen && !isAdmin) return toast("Registration is closed.");

    const name = $("p-name").value.trim().replace(/\s+/g, " ");
    const gender = $("p-gender").value;
    const position = $("p-position").value;

    if (!name) return toast("Enter a name.");
    if (!gender) return toast("Pick Boys or Girls.");
    if (!position) return toast("Pick a position.");

    if (state.players.some(p => p.name.toLowerCase() === name.toLowerCase() && p.gender === gender)) {
      return toast("That name already exists in this category.");
    }

    try {
      await S.addPlayer({ name, gender, position });
      e.target.reset();
      toast(name + " added.");
    } catch (err) {
      fail(err, "Failed to save. Check your connection.");
    }
  });

  $("roster-search").addEventListener("input", renderRoster);

  /* ---------- TEAMS (admin) ---------- */
  $("create-team").addEventListener("click", async () => {
    if (!needAdmin() || !needReady()) return;
    const nameEl = $("manual-team-name");
    const gender = $("manual-team-gender").value;
    const name = nameEl.value.trim();
    if (!name) return toast("Enter a team name.");
    if (state.teams.some(t => t.gender === gender && t.name.toLowerCase() === name.toLowerCase())) {
      return toast("That team name already exists for this gender.");
    }
    try {
      await S.addTeam({ name, gender });
      nameEl.value = "";
      toast("Team created.");
    } catch (err) { fail(err, "Failed to create team."); }
  });

  $("auto-split").addEventListener("click", async () => {
    if (!needAdmin() || !needReady()) return;
    if (!state.players.length) return toast("No players to split.");
    const count = parseInt($("split-count").value, 10);
    if (!confirm("This replaces all existing teams. Continue?")) return;
    try {
      await S.autoSplit(count);
      toast("Auto-split complete.");
    } catch (err) { fail(err, "Auto-split failed."); }
  });

  $("clear-teams").addEventListener("click", async () => {
    if (!needAdmin() || !needReady()) return;
    if (!state.teams.length) return toast("No teams to clear.");
    if (!confirm("Delete all teams? Players will stay on the roster.")) return;
    try {
      await S.clearAllTeams(state);
      toast("All teams cleared.");
    } catch (err) { fail(err, "Failed to clear teams."); }
  });

  /* ---------- POSITIONS ---------- */
  $("pos-search").addEventListener("input", renderPositions);
  $("pos-filter").addEventListener("change", renderPositions);

  $("pos-list").addEventListener("click", async e => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    if (!needAdmin()) return;
    const p = playerById(chip.dataset.pid);
    if (!p) return;
    const pos = chip.dataset.pos;
    const now = !(p.played && p.played[pos]);
    try {
      await S.setPlayed(p.id, pos, now);
      if (now && S.playedCount(p) + 1 === POSITIONS.length) {
        toast("🎉 " + p.name + " has now played all positions!");
      }
    } catch (err) { fail(err, "Failed to update."); }
  });

  /* ---------- LEAGUE ---------- */
  let selectedLeague = "";

  $("league-create").addEventListener("click", async () => {
    if (!needAdmin() || !needReady()) return;
    const name = $("league-name").value.trim();
    const fee = Number($("league-fee").value);
    if (!name) return toast("Enter a league name.");
    if (!Number.isFinite(fee) || fee < 0 || $("league-fee").value === "") return toast("Enter the fee in Sh.");
    if (state.leagues.some(l => l.name.toLowerCase() === name.toLowerCase())) return toast("A league with that name exists.");
    try {
      selectedLeague = await S.addLeague({ name, fee: Math.round(fee) });
      $("league-name").value = "";
      $("league-fee").value = "";
      toast("League created.");
    } catch (err) { fail(err, "Failed to create league."); }
  });

  $("league-select").addEventListener("change", e => { selectedLeague = e.target.value; renderLeague(); });
  $("league-filter").addEventListener("change", renderLeague);

  $("league-edit").addEventListener("click", async () => {
    if (!needAdmin()) return;
    const lg = state.leagues.find(l => l.id === selectedLeague);
    if (!lg) return toast("Pick a league first.");
    const name = prompt("League name", lg.name);
    if (name === null) return;
    const fee = prompt("Fee per player (Sh)", lg.fee);
    if (fee === null) return;
    const feeNum = Number(fee);
    if (!name.trim() || !Number.isFinite(feeNum) || feeNum < 0) return toast("Invalid name or fee.");
    try {
      await S.updateLeague(lg.id, { name: name.trim(), fee: Math.round(feeNum) });
      toast("League updated.");
    } catch (err) { fail(err, "Failed to update league."); }
  });

  $("league-delete").addEventListener("click", async () => {
    if (!needAdmin()) return;
    const lg = state.leagues.find(l => l.id === selectedLeague);
    if (!lg) return toast("Pick a league first.");
    if (!confirm('Delete league "' + lg.name + '" and all its payment records?')) return;
    try {
      await S.deleteLeague(lg.id);
      selectedLeague = "";
      toast("League deleted.");
    } catch (err) { fail(err, "Failed to delete league."); }
  });

  $("league-list").addEventListener("click", async e => {
    const btn = e.target.closest("button[data-pay]");
    if (!btn || !needAdmin()) return;
    const lg = state.leagues.find(l => l.id === selectedLeague);
    const p = playerById(btn.dataset.pay);
    if (!lg || !p) return;
    const paid = state.payments[lg.id] && state.payments[lg.id][p.id];
    try {
      if (paid) {
        if (!confirm("Undo payment for " + p.name + "?")) return;
        await S.setPayment(lg.id, p.id, null);
        toast("Payment removed.");
      } else {
        const input = prompt("Amount paid by " + p.name + " (Sh)", lg.fee);
        if (input === null) return;
        const amt = Math.round(Number(input));
        if (!Number.isFinite(amt) || amt <= 0) return toast("Enter a valid amount.");
        await S.setPayment(lg.id, p.id, amt);
        toast(p.name + " marked as paid (" + money(amt) + ").");
      }
    } catch (err) { fail(err, "Failed to save payment."); }
  });

  /* ---------- CAPTAINS ---------- */
  document.querySelectorAll(".captain-select").forEach(sel => {
    sel.addEventListener("change", async () => {
      if (!needAdmin()) { renderCaptains(); return; }
      const gender = sel.dataset.gender;
      const slot = parseInt(sel.dataset.slot, 10);
      const other = state.captains[gender][1 - slot];
      if (sel.value && sel.value === other) {
        toast("That player is already the other captain.");
        renderCaptains();
        return;
      }
      try {
        await S.saveCaptain(gender, slot, sel.value || null);
        toast("Captain saved.");
      } catch (err) { fail(err, "Failed to save captain."); }
    });
  });

  /* ---------- WHATSAPP ---------- */
  $("wa-save").addEventListener("click", async () => {
    if (!needAdmin()) return;
    const val = $("wa-input").value.trim();
    if (!val) return toast("Paste an invite link first.");
    if (!/^https:\/\/(chat\.whatsapp\.com|wa\.me)\/\S+$/i.test(val)) {
      return toast("Use a WhatsApp link (chat.whatsapp.com/…).");
    }
    try {
      await S.saveWhatsapp(val);
      toast("WhatsApp link saved.");
    } catch (err) { fail(err, "Failed to save link."); }
  });

  $("wa-clear").addEventListener("click", async () => {
    if (!needAdmin()) return;
    if (!state.whatsapp) return toast("Already using the default group link.");
    if (!confirm("Go back to the default WhatsApp group link?")) return;
    try {
      await S.saveWhatsapp("");
      toast("Reset to the default link.");
    } catch (err) { fail(err, "Failed to reset link."); }
  });

  /* ---------- DOWNLOAD (admin) ---------- */
  function refreshJsonPreview() {
    $("json-preview").value = JSON.stringify(S.buildExport(state), null, 2);
  }

  $("download-csv").addEventListener("click", () => {
    if (!needAdmin()) return;
    if (!state.players.length) return toast("No players yet.");
    download("karatina-rollball-teams-" + stamp() + ".csv", S.buildTeamsCsv(state), "text/csv;charset=utf-8");
    toast("Teams CSV downloaded.");
  });

  $("download-json").addEventListener("click", () => {
    if (!needAdmin()) return;
    download("karatina-rollball-" + stamp() + ".json", JSON.stringify(S.buildExport(state), null, 2), "application/json");
    toast("JSON downloaded.");
  });

  $("download-payments").addEventListener("click", () => {
    if (!needAdmin()) return;
    if (!selectedLeague) return toast("Pick a league on the League page first.");
    const csv = S.buildPaymentsCsv(state, selectedLeague);
    if (!csv) return toast("League not found.");
    download("karatina-rollball-league-payments-" + stamp() + ".csv", csv, "text/csv;charset=utf-8");
    toast("Payments CSV downloaded.");
  });

  $("copy-json").addEventListener("click", async () => {
    if (!needAdmin()) return;
    const data = JSON.stringify(S.buildExport(state), null, 2);
    try {
      await navigator.clipboard.writeText(data);
      toast("JSON copied to clipboard.");
    } catch (e) {
      const ta = $("json-preview");
      ta.value = data;
      ta.select();
      document.execCommand("copy");
      toast("JSON copied (fallback).");
    }
  });

  $("print-teams").addEventListener("click", () => {
    if (!needAdmin()) return;
    if (!state.teams.length) return toast("No teams to print. Create teams first.");
    const caps = new Set([...state.captains.boys, ...state.captains.girls].filter(Boolean));
    let html = "<h1>Karatina University Rollball: Teams</h1><p>" + esc(new Date().toLocaleDateString()) + "</p>";
    state.teams.slice().sort((a, b) => a.gender.localeCompare(b.gender) || byName(a, b)).forEach(t => {
      const members = state.players.filter(p => p.teamId === t.id).sort(byName);
      html += "<h2>" + esc(t.name) + " (" + (t.gender === "boys" ? "Boys" : "Girls") + ", " + members.length + ")</h2>" +
        "<table><tr><th>#</th><th>Player</th><th>Position</th><th></th></tr>" +
        members.map((p, i) => "<tr><td>" + (i + 1) + "</td><td>" + esc(p.name) + "</td><td>" +
          esc(p.position) + "</td><td>" + (caps.has(p.id) ? "Captain" : "") + "</td></tr>").join("") +
        "</table>";
    });
    $("print-area").innerHTML = html;
    window.print();
  });

  /* ---------- ADMIN ---------- */
  $("reg-toggle").addEventListener("change", async e => {
    if (!needAdmin()) return;
    try {
      await S.setRegistrationOpen(e.target.checked);
      toast(e.target.checked ? "Registration opened." : "Registration closed.");
    } catch (err) { fail(err, "Failed to update."); renderAdmin(); }
  });

  $("admin-search").addEventListener("input", renderAdmin);
  $("admin-gender").addEventListener("change", renderAdmin);

  $("add-admin").addEventListener("click", async () => {
    if (!needAdmin()) return;
    const uid = $("new-admin-uid").value.trim();
    const email = $("new-admin-email").value.trim();
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(uid)) return toast("That doesn't look like a valid UID.");
    try {
      await S.addAdmin(uid, email);
      $("new-admin-uid").value = "";
      $("new-admin-email").value = "";
      toast("Admin added.");
    } catch (err) { fail(err, "Failed to add admin."); }
  });

  $("admin-list").addEventListener("click", async e => {
    const btn = e.target.closest("button[data-uid]");
    if (!btn || !needAdmin()) return;
    if (adminList.length <= 1) return toast("You can't remove the last admin.");
    if (!confirm("Remove admin access for " + (btn.dataset.email || btn.dataset.uid) + "?")) return;
    try {
      await S.removeAdmin(btn.dataset.uid);
      toast("Admin removed.");
    } catch (err) { fail(err, "Failed to remove admin."); }
  });

  /* Delete / edit players (roster + admin panel share handlers) */
  async function handleDeletePlayer(id) {
    if (!needAdmin()) return;
    const p = playerById(id);
    if (!p) return;
    if (!confirm('Delete "' + p.name + '" permanently? This also removes their team spot, captain role and league payments.')) return;
    try {
      await S.deletePlayer(id, state);
      toast(p.name + " deleted.");
    } catch (err) { fail(err, "Failed to delete."); }
  }

  function openEdit(id) {
    if (!needAdmin()) return;
    const p = playerById(id);
    if (!p) return;
    editingId = id;
    $("e-name").value = p.name;
    $("e-gender").value = p.gender;
    $("e-position").innerHTML = POSITIONS.map(pos => "<option>" + esc(pos) + "</option>").join("");
    $("e-position").value = p.position;
    $("edit-dialog").showModal();
  }

  $("e-cancel").addEventListener("click", () => $("edit-dialog").close());
  $("edit-form").addEventListener("submit", async e => {
    e.preventDefault();
    if (!needAdmin() || !editingId) return;
    const name = $("e-name").value.trim().replace(/\s+/g, " ");
    const gender = $("e-gender").value;
    const position = $("e-position").value;
    if (!name) return toast("Enter a name.");
    if (state.players.some(p => p.id !== editingId && p.gender === gender && p.name.toLowerCase() === name.toLowerCase())) {
      return toast("That name already exists in this category.");
    }
    try {
      await S.updatePlayer(editingId, { name, gender, position }, state);
      $("edit-dialog").close();
      toast("Player updated.");
    } catch (err) { fail(err, "Failed to update."); }
  });

  function playerListClick(e) {
    const del = e.target.closest("button[data-del]");
    if (del) return handleDeletePlayer(del.dataset.del);
    const ed = e.target.closest("button[data-edit]");
    if (ed) return openEdit(ed.dataset.edit);
  }
  ["boys-list", "girls-list", "admin-players"].forEach(id => $(id).addEventListener("click", playerListClick));

  /* ---------- RENDER ---------- */
  function progressBadge(p) {
    const n = S.playedCount(p);
    return n === POSITIONS.length
      ? '<span class="badge-done" title="Has played every position">✓ All positions</span>'
      : '<span class="badge-count">' + n + "/" + POSITIONS.length + " played</span>";
  }

  function renderJoinStatus() {
    const closed = !state.settings.registrationOpen && !isAdmin;
    $("reg-closed").hidden = !closed;
    $("player-form").querySelectorAll("input,select,button").forEach(el => { el.disabled = closed; });
  }

  function renderRoster() {
    const q = $("roster-search").value.trim().toLowerCase();
    ["boys", "girls"].forEach(g => {
      const listEl = $(g + "-list");
      const all = byGender(g);
      const players = all.filter(p => !q || p.name.toLowerCase().includes(q)).sort(byName);
      $(g + "-count").textContent = "(" + all.length + ")";
      if (!players.length) {
        listEl.innerHTML = '<li class="empty">' + (all.length ? "No match." : "No players yet.") + "</li>";
        return;
      }
      listEl.innerHTML = players.map(p =>
        '<li><span><strong>' + esc(p.name) + "</strong> — " + esc(p.position) + " " + progressBadge(p) + "</span>" +
        (isAdmin
          ? '<span class="btns"><button class="btn secondary small" data-edit="' + p.id + '">Edit</button>' +
            '<button class="btn danger small" data-del="' + p.id + '">Delete</button></span>'
          : "") +
        "</li>"
      ).join("");
    });
  }

  function renderTeams() {
    const captainIds = new Set([...state.captains.boys, ...state.captains.girls].filter(Boolean));

    ["boys", "girls"].forEach(g => {
      const container = $(g + "-teams");
      const teams = state.teams.filter(t => t.gender === g).sort(byName);
      container.innerHTML = "";
      if (!teams.length) {
        container.innerHTML = '<p class="empty">No ' + g + " teams yet.</p>";
        return;
      }
      teams.forEach(team => {
        const card = document.createElement("div");
        card.className = "team-card";

        const members = state.players.filter(p => p.teamId === team.id).sort(byName);
        const covered = new Set(members.map(p => p.position));
        const missing = POSITIONS.filter(pos => !covered.has(pos));

        const header = document.createElement("h4");
        header.innerHTML = esc(team.name) +
          ' <span class="tag ' + g + '">' + (g === "boys" ? "Boys" : "Girls") + "</span>" +
          ' <span class="badge-count">(' + members.length + ")</span>";
        card.appendChild(header);

        if (members.length) {
          const cov = document.createElement("p");
          cov.className = "coverage " + (missing.length ? "warn" : "ok");
          cov.textContent = missing.length ? "Missing: " + missing.join(", ") : "✓ Every position covered";
          card.appendChild(cov);
        }

        const ul = document.createElement("ul");
        ul.className = "list";
        if (!members.length) {
          ul.innerHTML = '<li class="empty">No players in this team.</li>';
        }
        members.forEach(p => {
          const li = document.createElement("li");
          li.innerHTML = "<span><strong>" + esc(p.name) + "</strong>" +
            (captainIds.has(p.id) ? ' <span class="cap">C</span>' : "") + " — " + esc(p.position) + "</span>";

          if (isAdmin) {
            const actions = document.createElement("span");
            actions.className = "btns";

            const targets = state.teams.filter(t => t.gender === p.gender && t.id !== team.id);
            if (targets.length) {
              const sel = document.createElement("select");
              sel.className = "mini";
              sel.setAttribute("aria-label", "Move " + p.name + " to another team");
              sel.innerHTML = '<option value="">Move to…</option>' +
                targets.map(t => '<option value="' + t.id + '">' + esc(t.name) + "</option>").join("");
              sel.addEventListener("change", async () => {
                if (!sel.value) return;
                try { await S.movePlayer(p.id, sel.value); toast(p.name + " moved."); }
                catch (err) { fail(err, "Failed to move."); }
              });
              actions.appendChild(sel);
            }

            const rm = document.createElement("button");
            rm.className = "btn secondary small";
            rm.textContent = "Remove";
            rm.addEventListener("click", async () => {
              try { await S.removePlayerFromTeam(p.id); toast(p.name + " removed from team."); }
              catch (err) { fail(err, "Failed to remove."); }
            });
            actions.appendChild(rm);
            li.appendChild(actions);
          }
          ul.appendChild(li);
        });
        card.appendChild(ul);

        if (isAdmin) {
          const actions = document.createElement("div");
          actions.className = "actions";

          const unassigned = state.players.filter(p => p.gender === team.gender && !p.teamId).sort(byName);
          if (unassigned.length) {
            const addSel = document.createElement("select");
            addSel.className = "mini";
            addSel.setAttribute("aria-label", "Add player to " + team.name);
            addSel.innerHTML = '<option value="">Add player…</option>' +
              unassigned.map(p => '<option value="' + p.id + '">' + esc(p.name) + " (" + esc(p.position) + ")</option>").join("");
            addSel.addEventListener("change", async () => {
              if (!addSel.value) return;
              const pl = playerById(addSel.value);
              if (!pl) return;
              try { await S.movePlayer(pl.id, team.id); toast(pl.name + " added to " + team.name + "."); }
              catch (err) { fail(err, "Failed to add."); }
            });
            actions.appendChild(addSel);
          }

          const delBtn = document.createElement("button");
          delBtn.className = "btn danger small";
          delBtn.textContent = "Delete team";
          delBtn.addEventListener("click", async () => {
            if (!confirm('Delete team "' + team.name + '"? Players stay on roster.')) return;
            try { await S.deleteTeam(team.id, members.map(m => m.id)); toast("Team deleted."); }
            catch (err) { fail(err, "Failed to delete team."); }
          });
          actions.appendChild(delBtn);
          card.appendChild(actions);
        }

        container.appendChild(card);
      });
    });
  }

  function renderPositions() {
    const q = $("pos-search").value.trim().toLowerCase();
    const f = $("pos-filter").value;
    const total = state.players.length;
    const done = state.players.filter(S.hasPlayedAll).length;
    $("pos-summary").textContent = total
      ? done + " of " + total + " players have played all " + POSITIONS.length + " positions."
      : "No players yet.";

    let list = state.players.filter(p => !q || p.name.toLowerCase().includes(q));
    if (f === "done") list = list.filter(S.hasPlayedAll);
    if (f === "todo") list = list.filter(p => !S.hasPlayedAll(p));
    if (f === "boys" || f === "girls") list = list.filter(p => p.gender === f);
    list.sort((a, b) => S.playedCount(b) - S.playedCount(a) || byName(a, b));

    if (!list.length) {
      $("pos-list").innerHTML = '<p class="empty">No players match.</p>';
      return;
    }

    $("pos-list").innerHTML = list.map(p => {
      const n = S.playedCount(p);
      const remaining = POSITIONS.filter(pos => !(p.played && p.played[pos]));
      return '<div class="card pos-card">' +
        '<div class="pos-head"><strong>' + esc(p.name) + "</strong> " +
        '<span class="tag ' + p.gender + '">' + (p.gender === "boys" ? "Boys" : "Girls") + "</span> " +
        progressBadge(p) + "</div>" +
        '<div class="progress" aria-hidden="true"><div style="width:' + Math.round(n / POSITIONS.length * 100) + '%"></div></div>' +
        '<div class="chips">' + POSITIONS.map(pos => {
          const on = p.played && p.played[pos];
          return '<button type="button" class="chip' + (on ? " played" : "") + '" data-pid="' + p.id +
            '" data-pos="' + esc(pos) + '" aria-pressed="' + (on ? "true" : "false") + '"' +
            (isAdmin ? "" : " disabled") + ">" + (on ? "✓ " : "") + esc(pos) + "</button>";
        }).join("") + "</div>" +
        (remaining.length ? '<p class="hint">Still to play: ' + remaining.map(esc).join(", ") + "</p>" : "") +
        "</div>";
    }).join("");
  }

  function renderLeague() {
    const sel = $("league-select");
    const leagues = state.leagues.slice().sort(byName);
    if (!leagues.some(l => l.id === selectedLeague)) selectedLeague = leagues.length ? leagues[0].id : "";

    sel.innerHTML = leagues.length
      ? leagues.map(l => '<option value="' + l.id + '">' + esc(l.name) + " — " + money(l.fee) + "</option>").join("")
      : '<option value="">No league yet</option>';
    sel.value = selectedLeague;

    const lg = leagues.find(l => l.id === selectedLeague);
    const summary = $("league-summary");
    const listEl = $("league-list");

    if (!lg) {
      summary.innerHTML = "";
      listEl.innerHTML = '<li class="empty">' + (isAdmin ? "Create a league above to start collecting fees." : "No league has been set up yet.") + "</li>";
      return;
    }

    const pays = state.payments[lg.id] || {};
    const paidPlayers = state.players.filter(p => pays[p.id]);
    const collected = paidPlayers.reduce((s, p) => s + (Number(pays[p.id].amount) || 0), 0);
    const expected = state.players.length * lg.fee;
    const outstanding = Math.max(0, expected - collected);

    summary.innerHTML =
      stat("Fee", money(lg.fee)) +
      stat("Paid", paidPlayers.length + " / " + state.players.length) +
      stat("Collected", money(collected)) +
      stat("Outstanding", money(outstanding));

    const f = $("league-filter").value;
    let players = state.players.slice().sort(byName);
    if (f === "paid") players = players.filter(p => pays[p.id]);
    if (f === "unpaid") players = players.filter(p => !pays[p.id]);

    if (!players.length) { listEl.innerHTML = '<li class="empty">No players to show.</li>'; return; }

    listEl.innerHTML = players.map(p => {
      const pay = pays[p.id];
      return "<li><span><strong>" + esc(p.name) + '</strong> <span class="tag ' + p.gender + '">' +
        (p.gender === "boys" ? "Boys" : "Girls") + "</span></span>" +
        '<span class="btns">' +
        (pay
          ? '<span class="paid">Paid ' + money(pay.amount) + ' <span class="badge-count">' + esc(new Date(pay.paidAt).toLocaleDateString()) + "</span></span>"
          : '<span class="unpaid">Not paid</span>') +
        (isAdmin
          ? '<button class="btn ' + (pay ? "secondary" : "") + ' small" data-pay="' + p.id + '">' + (pay ? "Undo" : "Mark paid") + "</button>"
          : "") +
        "</span></li>";
    }).join("");
  }

  function stat(label, value) {
    return '<div class="stat"><span class="stat-value">' + esc(value) + '</span><span class="stat-label">' + esc(label) + "</span></div>";
  }

  function renderCaptains() {
    document.querySelectorAll(".captain-select").forEach(sel => {
      const gender = sel.dataset.gender;
      const slot = parseInt(sel.dataset.slot, 10);
      const players = byGender(gender).sort(byName);
      const current = state.captains[gender][slot];

      sel.innerHTML = '<option value="">— none —</option>' +
        players.map(p => '<option value="' + p.id + '">' + esc(p.name) + " (" + esc(p.position) + ")</option>").join("");
      sel.value = current && players.some(p => p.id === current) ? current : "";
      sel.disabled = !isAdmin;
    });
  }

  function renderWhatsapp() {
    const link = $("whatsapp-link");
    const status = $("whatsapp-status");
    const input = $("wa-input");
    const url = state.whatsapp || DEFAULT_WHATSAPP;

    if (url && /^https?:\/\//i.test(url)) {
      link.href = url;
      link.classList.remove("disabled");
      status.textContent = "Tap the button to join the team group.";
      if (document.activeElement !== input) input.value = url;
    } else {
      link.href = "#";
      link.classList.add("disabled");
      status.textContent = "No invite link set yet.";
      if (document.activeElement !== input) input.value = "";
    }
  }

  function renderAdmin() {
    if (!isAdmin) return;

    const done = state.players.filter(S.hasPlayedAll).length;
    $("admin-stats").innerHTML =
      stat("Players", state.players.length) +
      stat("Boys", byGender("boys").length) +
      stat("Girls", byGender("girls").length) +
      stat("Teams", state.teams.length) +
      stat("Unassigned", state.players.filter(p => !p.teamId).length) +
      stat("Played all positions", done);

    $("reg-toggle").checked = state.settings.registrationOpen;

    const q = $("admin-search").value.trim().toLowerCase();
    const g = $("admin-gender").value;
    const players = state.players
      .filter(p => (!q || p.name.toLowerCase().includes(q)) && (!g || p.gender === g))
      .sort(byName);
    const teamName = id => { const t = state.teams.find(x => x.id === id); return t ? t.name : "No team"; };

    $("admin-players").innerHTML = players.length
      ? players.map(p =>
        "<li><span><strong>" + esc(p.name) + '</strong> <span class="tag ' + p.gender + '">' +
        (p.gender === "boys" ? "Boys" : "Girls") + "</span><br>" +
        '<span class="badge-count">' + esc(p.position) + " · " + esc(teamName(p.teamId)) + " · " +
        S.playedCount(p) + "/" + POSITIONS.length + " positions</span></span>" +
        '<span class="btns"><button class="btn secondary small" data-edit="' + p.id + '">Edit</button>' +
        '<button class="btn danger small" data-del="' + p.id + '">Delete</button></span></li>'
      ).join("")
      : '<li class="empty">No players match.</li>';

    $("admin-list").innerHTML = adminList.length
      ? adminList.map(a =>
        "<li><span><strong>" + esc(a.email || "Admin") + '</strong><br><span class="badge-count">' + esc(a.uid) + "</span></span>" +
        (user && a.uid === user.uid
          ? '<span class="badge-count">You</span>'
          : '<button class="btn danger small" data-uid="' + esc(a.uid) + '" data-email="' + esc(a.email) + '">Remove</button>') +
        "</li>").join("")
      : '<li class="empty">Loading…</li>';
  }

  function renderAll() {
    renderJoinStatus();
    renderRoster();
    renderTeams();
    renderPositions();
    renderLeague();
    renderCaptains();
    renderWhatsapp();
    renderAdmin();
    if (currentPage() === "download") refreshJsonPreview();
  }

  /* ---------- start ---------- */
  applyAuthUI();
  showPage((location.hash || "#join").slice(1));
  renderAll();
})();