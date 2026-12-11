(function () {
  "use strict";

  const {
    POSITIONS, defaultState, listen,
    addPlayer, deletePlayer,
    addTeam, deleteTeam, clearAllTeams,
    movePlayer, removePlayerFromTeam,
    autoSplit, saveCaptain, saveWhatsapp, buildExport
  } = window.RollballStorage;

  let state = defaultState();
  let ready = false;

  const byGender = g => state.players.filter(p => p.gender === g);
  const playerById = id => state.players.find(p => p.id === id);

  let toastTimer;
  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  /* ---------- navigation ---------- */
  const navButtons = document.querySelectorAll("#nav button");
  navButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      navButtons.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll("main section").forEach(s => s.classList.remove("active"));
      document.getElementById("page-" + btn.dataset.page).classList.add("active");
      if (btn.dataset.page === "download") refreshJsonPreview();
    });
  });

  /* ---------- live updates from Firebase ---------- */
  listen((newState) => {
    state = newState;
    ready = true;
    renderAll();
  }).catch(err => {
    console.error("Firebase listen failed:", err);
    toast("Could not connect to Firebase. Check config and rules.");
  });

  /* ---------- JOIN ---------- */
  document.getElementById("player-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!ready) return toast("Still connecting…");

    const name = document.getElementById("p-name").value.trim();
    const gender = document.getElementById("p-gender").value;
    const position = document.getElementById("p-position").value;

    if (!name) return toast("Enter a name.");
    if (!gender) return toast("Pick Boys or Girls.");
    if (!position) return toast("Pick a position.");

    if (state.players.some(p =>
      p.name.toLowerCase() === name.toLowerCase() && p.gender === gender
    )) return toast("That name already exists in this category.");

    e.target.reset();
    try {
      await addPlayer({ name, gender, position });
      toast(name + " added.");
    } catch (err) {
      console.error(err);
      toast("Failed to save. Check Firebase rules.");
    }
  });

  /* ---------- TEAMS ---------- */
  document.getElementById("create-team").addEventListener("click", async () => {
    if (!ready) return toast("Still connecting…");
    const nameEl = document.getElementById("manual-team-name");
    const gender = document.getElementById("manual-team-gender").value;
    const name = nameEl.value.trim();
    if (!name) return toast("Enter a team name.");
    if (state.teams.some(t =>
      t.gender === gender && t.name.toLowerCase() === name.toLowerCase()
    )) return toast("That team name already exists for this gender.");

    nameEl.value = "";
    try {
      await addTeam({ name, gender });
      toast("Team created.");
    } catch (err) {
      console.error(err);
      toast("Failed to create team.");
    }
  });

  document.getElementById("auto-split").addEventListener("click", async () => {
    if (!ready) return toast("Still connecting…");
    if (!state.players.length) return toast("No players to split.");
    const count = parseInt(document.getElementById("split-count").value, 10);
    if (!confirm("This replaces all existing teams. Continue?")) return;
    try {
      await autoSplit(count);
      toast("Auto-split complete.");
    } catch (err) {
      console.error(err);
      toast("Auto-split failed.");
    }
  });

  document.getElementById("clear-teams").addEventListener("click", async () => {
    if (!ready) return toast("Still connecting…");
    if (!state.teams.length) return toast("No teams to clear.");
    if (!confirm("Delete all teams? Players will stay on the roster.")) return;
    try {
      await clearAllTeams(state.players);
      toast("All teams cleared.");
    } catch (err) {
      console.error(err);
      toast("Failed to clear teams.");
    }
  });

  /* ---------- CAPTAINS ---------- */
  document.querySelectorAll(".captain-select").forEach(sel => {
    sel.addEventListener("change", async () => {
      const gender = sel.dataset.gender;
      const slot = parseInt(sel.dataset.slot, 10);
      try {
        await saveCaptain(gender, slot, sel.value || null);
        toast("Captain saved.");
      } catch (err) {
        console.error(err);
        toast("Failed to save captain.");
      }
    });
  });

  /* ---------- WHATSAPP ---------- */
  document.getElementById("wa-save").addEventListener("click", async () => {
    const val = document.getElementById("wa-input").value.trim();
    if (!val) return toast("Paste an invite link first.");
    if (!/^https?:\/\/\S+$/i.test(val)) return toast("That doesn't look like a valid URL.");
    try {
      await saveWhatsapp(val);
      toast("WhatsApp link saved.");
    } catch (err) {
      console.error(err);
      toast("Failed to save link.");
    }
  });

  document.getElementById("wa-clear").addEventListener("click", async () => {
    if (!state.whatsapp) return toast("No link to remove.");
    if (!confirm("Remove the saved WhatsApp link?")) return;
    try {
      await saveWhatsapp("");
      toast("Link removed.");
    } catch (err) {
      console.error(err);
      toast("Failed to remove link.");
    }
  });

  /* ---------- DOWNLOAD ---------- */
  function refreshJsonPreview() {
    document.getElementById("json-preview").value =
      JSON.stringify(buildExport(state), null, 2);
  }

  document.getElementById("download-json").addEventListener("click", () => {
    const data = JSON.stringify(buildExport(state), null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = "karatina-rollball-" + stamp + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast("JSON downloaded.");
  });

  document.getElementById("copy-json").addEventListener("click", async () => {
    const data = JSON.stringify(buildExport(state), null, 2);
    try {
      await navigator.clipboard.writeText(data);
      toast("JSON copied to clipboard.");
    } catch (e) {
      const ta = document.getElementById("json-preview");
      ta.value = data;
      ta.select();
      document.execCommand("copy");
      toast("JSON copied (fallback).");
    }
  });

  /* ---------- RENDER ---------- */
  function renderRoster() {
    ["boys", "girls"].forEach(g => {
      const listEl = document.getElementById(g + "-list");
      const countEl = document.getElementById(g + "-count");
      const players = byGender(g);
      countEl.textContent = "(" + players.length + ")";
      listEl.innerHTML = "";
      if (!players.length) {
        listEl.innerHTML = '<li class="empty">No players yet.</li>';
        return;
      }
      players.forEach(p => {
        const li = document.createElement("li");
        li.innerHTML = '<span><strong>' + esc(p.name) + '</strong> — ' + esc(p.position) + '</span>';
        const del = document.createElement("button");
        del.className = "btn danger small";
        del.textContent = "Delete";
        del.addEventListener("click", async () => {
          if (!confirm('Sure? Delete "' + p.name + '" from the roster?')) return;
          try {
            await deletePlayer(p.id);
            toast(p.name + " deleted.");
          } catch (err) {
            console.error(err);
            toast("Failed to delete.");
          }
        });
        li.appendChild(del);
        listEl.appendChild(li);
      });
    });
  }

  function renderTeams() {
    ["boys", "girls"].forEach(g => {
      const container = document.getElementById(g + "-teams");
      const teams = state.teams.filter(t => t.gender === g);
      container.innerHTML = "";
      if (!teams.length) {
        container.innerHTML = '<p class="empty">No ' + g + "' teams yet.</p>";
        return;
      }
      teams.forEach(team => {
        const card = document.createElement("div");
        card.className = "team-card";

        const members = state.players.filter(p => p.teamId === team.id);
        const header = document.createElement("h4");
        header.innerHTML = esc(team.name) +
          ' <span class="tag ' + g + '">' + (g === "boys" ? "Boys" : "Girls") + '</span>' +
          ' <span class="badge-count">(' + members.length + ')</span>';
        card.appendChild(header);

        const ul = document.createElement("ul");
        ul.className = "list";
        if (!members.length) {
          ul.innerHTML = '<li class="empty">No players in this team.</li>';
        } else {
          members.forEach(p => {
            const li = document.createElement("li");
            li.innerHTML = '<span><strong>' + esc(p.name) + '</strong> — ' + esc(p.position) + '</span>';
            const actions = document.createElement("span");
            actions.style.display = "flex";
            actions.style.gap = "4px";
            actions.style.flexWrap = "wrap";

            const targetTeams = state.teams.filter(t => t.gender === p.gender && t.id !== team.id);
            if (targetTeams.length) {
              const sel = document.createElement("select");
              sel.style.width = "auto";
              sel.style.padding = "4px 6px";
              sel.style.fontSize = ".78rem";
              sel.innerHTML = '<option value="">Move to…</option>' +
                targetTeams.map(t => '<option value="' + t.id + '">' + esc(t.name) + '</option>').join("");
              sel.addEventListener("change", async () => {
                if (!sel.value) return;
                try {
                  await movePlayer(p.id, sel.value);
                  toast(p.name + " moved.");
                } catch (err) {
                  console.error(err);
                  toast("Failed to move.");
                }
              });
              actions.appendChild(sel);
            }

            const rm = document.createElement("button");
            rm.className = "btn secondary small";
            rm.textContent = "Remove";
            rm.addEventListener("click", async () => {
              try {
                await removePlayerFromTeam(p.id);
                toast(p.name + " removed from team.");
              } catch (err) {
                console.error(err);
                toast("Failed to remove.");
              }
            });
            actions.appendChild(rm);

            li.appendChild(actions);
            ul.appendChild(li);
          });
        }
        card.appendChild(ul);

        const actions = document.createElement("div");
        actions.className = "actions";

        const unassigned = state.players.filter(p => p.gender === team.gender && !p.teamId);
        if (unassigned.length) {
          const addSel = document.createElement("select");
          addSel.style.width = "auto";
          addSel.style.padding = "4px 6px";
          addSel.style.fontSize = ".8rem";
          addSel.innerHTML = '<option value="">Add player…</option>' +
            unassigned.map(p => '<option value="' + p.id + '">' + esc(p.name) + ' (' + esc(p.position) + ')</option>').join("");
          addSel.addEventListener("change", async () => {
            if (!addSel.value) return;
            const pl = playerById(addSel.value);
            if (!pl) return;
            try {
              await movePlayer(pl.id, team.id);
              toast(pl.name + " added to " + team.name + ".");
            } catch (err) {
              console.error(err);
              toast("Failed to add.");
            }
          });
          actions.appendChild(addSel);
        }

        const delBtn = document.createElement("button");
        delBtn.className = "btn danger small";
        delBtn.textContent = "Delete team";
        delBtn.addEventListener("click", async () => {
          if (!confirm('Delete team "' + team.name + '"? Players stay on roster.')) return;
          const ids = members.map(m => m.id);
          try {
            await deleteTeam(team.id, ids);
            toast("Team deleted.");
          } catch (err) {
            console.error(err);
            toast("Failed to delete team.");
          }
        });
        actions.appendChild(delBtn);

        card.appendChild(actions);
        container.appendChild(card);
      });
    });
  }

  function renderCaptains() {
    document.querySelectorAll(".captain-select").forEach(sel => {
      const gender = sel.dataset.gender;
      const slot = parseInt(sel.dataset.slot, 10);
      const players = byGender(gender);
      const current = state.captains[gender][slot];

      sel.innerHTML = '<option value="">— none —</option>' +
        players.map(p => '<option value="' + p.id + '">' + esc(p.name) + ' (' + esc(p.position) + ')</option>').join("");

      if (current && !players.some(p => p.id === current)) {
        sel.value = "";
      } else {
        sel.value = current || "";
      }
    });
  }

  function renderWhatsapp() {
    const link = document.getElementById("whatsapp-link");
    const status = document.getElementById("whatsapp-status");
    const input = document.getElementById("wa-input");

    if (state.whatsapp && /^https?:\/\//i.test(state.whatsapp)) {
      link.href = state.whatsapp;
      link.classList.remove("disabled");
      status.textContent = "Link is set for everyone.";
      input.value = state.whatsapp;
    } else {
      link.href = "#";
      link.classList.add("disabled");
      status.textContent = "No invite link set yet. Paste one below.";
      if (!state.whatsapp) input.value = "";
    }
  }

  function renderAll() {
    renderRoster();
    renderTeams();
    renderCaptains();
    renderWhatsapp();
    if (document.getElementById("page-download").classList.contains("active")) {
      refreshJsonPreview();
    }
  }

  renderAll();
})();