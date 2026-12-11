(function () {
  "use strict";

  const { POSITIONS, defaultState, load, save, uid, esc } = window.RollballStorage;

  let state = load();

  const byGender = g => state.players.filter(p => p.gender === g);
  const playerById = id => state.players.find(p => p.id === id);

  /* ---------- toast ---------- */
  let toastTimer;
  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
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

  /* ---------- JOIN: add player ---------- */
  document.getElementById("player-form").addEventListener("submit", e => {
    e.preventDefault();
    const name = document.getElementById("p-name").value.trim();
    const gender = document.getElementById("p-gender").value;
    const position = document.getElementById("p-position").value;

    if (!name) return toast("Enter a name.");
    if (!gender) return toast("Pick Boys or Girls.");
    if (!position) return toast("Pick a position.");

    const dup = state.players.some(
      p => p.name.toLowerCase() === name.toLowerCase() && p.gender === gender
    );
    if (dup) return toast("That name already exists in this category.");

    state.players.push({ id: uid(), name, gender, position, teamId: null });
    save(state);
    e.target.reset();
    renderAll();
    toast(name + " added.");
  });

  /* ---------- JOIN: render rosters ---------- */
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
        del.addEventListener("click", () => {
          if (!confirm('Sure? Delete "' + p.name + '" from the roster?')) return;
          state.players = state.players.filter(x => x.id !== p.id);
          ["boys", "girls"].forEach(gg => {
            state.captains[gg] = state.captains[gg].map(c => c === p.id ? null : c);
          });
          save(state);
          renderAll();
          toast(p.name + " deleted.");
        });
        li.appendChild(del);
        listEl.appendChild(li);
      });
    });
  }

  /* ---------- TEAMS: create manually ---------- */
  document.getElementById("create-team").addEventListener("click", () => {
    const nameEl = document.getElementById("manual-team-name");
    const gender = document.getElementById("manual-team-gender").value;
    const name = nameEl.value.trim();
    if (!name) return toast("Enter a team name.");
    if (state.teams.some(t => t.gender === gender && t.name.toLowerCase() === name.toLowerCase())) {
      return toast("That team name already exists for this gender.");
    }
    state.teams.push({ id: uid(), name, gender });
    save(state);
    nameEl.value = "";
    renderAll();
    toast("Team created.");
  });

  /* ---------- TEAMS: auto-split ---------- */
  document.getElementById("auto-split").addEventListener("click", () => {
    const count = parseInt(document.getElementById("split-count").value, 10);
    if (!confirm("This replaces all existing teams. Continue?")) return;

    state.teams = [];
    state.players.forEach(p => { p.teamId = null; });

    ["boys", "girls"].forEach(gender => {
      const players = byGender(gender);
      if (!players.length) return;

      const buckets = {};
      POSITIONS.forEach(pos => { buckets[pos] = []; });
      players.forEach(p => {
        if (!buckets[p.position]) buckets[p.position] = [];
        buckets[p.position].push(p);
      });

      const newTeams = [];
      for (let i = 0; i < count; i++) {
        newTeams.push({
          id: uid(),
          name: (gender === "boys" ? "Boys" : "Girls") + " Team " + (i + 1),
          gender
        });
      }
      state.teams.push(...newTeams);

      let cursor = 0;
      POSITIONS.forEach(pos => {
        const group = buckets[pos].slice().sort(() => Math.random() - 0.5);
        group.forEach(p => {
          p.teamId = newTeams[cursor % newTeams.length].id;
          cursor++;
        });
      });
    });

    save(state);
    renderAll();
    toast("Auto-split complete into " + count + " teams per gender.");
  });

  /* ---------- TEAMS: clear ---------- */
  document.getElementById("clear-teams").addEventListener("click", () => {
    if (!state.teams.length) return toast("No teams to clear.");
    if (!confirm("Delete all teams? Players will stay on the roster.")) return;
    state.teams = [];
    state.players.forEach(p => { p.teamId = null; });
    save(state);
    renderAll();
    toast("All teams cleared.");
  });

  /* ---------- TEAMS: render ---------- */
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
              sel.addEventListener("change", () => {
                if (!sel.value) return;
                p.teamId = sel.value;
                save(state);
                renderAll();
                toast(p.name + " moved.");
              });
              actions.appendChild(sel);
            }

            const rm = document.createElement("button");
            rm.className = "btn secondary small";
            rm.textContent = "Remove";
            rm.addEventListener("click", () => {
              p.teamId = null;
              save(state);
              renderAll();
              toast(p.name + " removed from team.");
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
          addSel.addEventListener("change", () => {
            if (!addSel.value) return;
            const pl = playerById(addSel.value);
            if (pl) {
              pl.teamId = team.id;
              save(state);
              renderAll();
              toast(pl.name + " added to " + team.name + ".");
            }
          });
          actions.appendChild(addSel);
        }

        const delBtn = document.createElement("button");
        delBtn.className = "btn danger small";
        delBtn.textContent = "Delete team";
        delBtn.addEventListener("click", () => {
          if (!confirm('Delete team "' + team.name + '"? Players stay on roster.')) return;
          state.teams = state.teams.filter(t => t.id !== team.id);
          state.players.forEach(p => { if (p.teamId === team.id) p.teamId = null; });
          save(state);
          renderAll();
          toast("Team deleted.");
        });
        actions.appendChild(delBtn);

        card.appendChild(actions);
        container.appendChild(card);
      });
    });
  }

  /* ---------- CAPTAINS ---------- */
  function renderCaptains() {
    document.querySelectorAll(".captain-select").forEach(sel => {
      const gender = sel.dataset.gender;
      const slot = parseInt(sel.dataset.slot, 10);
      const players = byGender(gender);
      const current = state.captains[gender][slot];

      sel.innerHTML = '<option value="">— none —</option>' +
        players.map(p => '<option value="' + p.id + '">' + esc(p.name) + ' (' + esc(p.position) + ')</option>').join("");

      if (current && !players.some(p => p.id === current)) {
        state.captains[gender][slot] = null;
      }
      sel.value = state.captains[gender][slot] || "";

      sel.onchange = () => {
        state.captains[gender][slot] = sel.value || null;
        save(state);
        toast("Captain saved.");
      };
    });
  }

  /* ---------- WHATSAPP ---------- */
  function renderWhatsapp() {
    const link = document.getElementById("whatsapp-link");
    const status = document.getElementById("whatsapp-status");
    const input = document.getElementById("wa-input");

    if (state.whatsapp && /^https?:\/\//i.test(state.whatsapp)) {
      link.href = state.whatsapp;
      link.classList.remove("disabled");
      status.textContent = "Link is set. Anyone on this device/browser will see this link.";
      input.value = state.whatsapp;
    } else {
      link.href = "#";
      link.classList.add("disabled");
      status.textContent = "No invite link set yet. Paste one below.";
      if (!state.whatsapp) input.value = "";
    }
  }

  document.getElementById("wa-save").addEventListener("click", () => {
    const val = document.getElementById("wa-input").value.trim();
    if (!val) return toast("Paste an invite link first.");
    if (!/^https?:\/\/\S+$/i.test(val)) return toast("That doesn't look like a valid URL.");
    state.whatsapp = val;
    save(state);
    renderWhatsapp();
    toast("WhatsApp link saved.");
  });

  document.getElementById("wa-clear").addEventListener("click", () => {
    if (!state.whatsapp) return toast("No link to remove.");
    if (!confirm("Remove the saved WhatsApp link?")) return;
    state.whatsapp = "";
    save(state);
    renderWhatsapp();
    toast("Link removed.");
  });

  /* ---------- DOWNLOAD / JSON ---------- */
  function buildExport() {
    const teams = state.teams.map(t => ({
      id: t.id,
      name: t.name,
      gender: t.gender,
      players: state.players
        .filter(p => p.teamId === t.id)
        .map(p => ({ id: p.id, name: p.name, position: p.position }))
    }));
    const captains = {
      boys: state.captains.boys.map(id => {
        const p = playerById(id);
        return p ? { id: p.id, name: p.name, position: p.position } : null;
      }),
      girls: state.captains.girls.map(id => {
        const p = playerById(id);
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

  function refreshJsonPreview() {
    document.getElementById("json-preview").value =
      JSON.stringify(buildExport(), null, 2);
  }

  document.getElementById("download-json").addEventListener("click", () => {
    const data = JSON.stringify(buildExport(), null, 2);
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
    const data = JSON.stringify(buildExport(), null, 2);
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

  document.getElementById("import-json").addEventListener("click", () => {
    const raw = document.getElementById("json-import").value.trim();
    if (!raw) return toast("Paste JSON first.");
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return toast("Invalid JSON: " + e.message);
    }
    if (!parsed || !Array.isArray(parsed.players)) {
      return toast("JSON must contain a 'players' array.");
    }
    if (!confirm("Replace ALL current data with this import?")) return;

    const newState = defaultState();
    newState.whatsapp = typeof parsed.whatsapp === "string" ? parsed.whatsapp : "";

    if (Array.isArray(parsed.teams)) {
      newState.teams = parsed.teams.map(t => ({
        id: t.id || uid(),
        name: t.name || "Team",
        gender: t.gender === "girls" ? "girls" : "boys"
      }));
    }

    newState.players = parsed.players.map(p => ({
      id: p.id || uid(),
      name: p.name || "Unnamed",
      gender: p.gender === "girls" ? "girls" : "boys",
      position: POSITIONS.includes(p.position) ? p.position : "Center",
      teamId: p.teamId && newState.teams.some(t => t.id === p.teamId) ? p.teamId : null
    }));

    if (Array.isArray(parsed.teams)) {
      parsed.teams.forEach(t => {
        if (Array.isArray(t.players)) {
          t.players.forEach(tp => {
            const match = newState.players.find(
              p => (tp.id && p.id === tp.id) ||
                   (!tp.id && p.name === tp.name && p.gender === t.gender)
            );
            if (match && !match.teamId) match.teamId = t.id;
          });
        }
      });
    }

    if (parsed.captains) {
      ["boys", "girls"].forEach(g => {
        const slots = Array.isArray(parsed.captains[g]) ? parsed.captains[g] : [];
        for (let i = 0; i < 2; i++) {
          const c = slots[i];
          let pid = null;
          if (c && typeof c === "object") pid = c.id;
          else if (typeof c === "string") pid = c;
          if (pid && newState.players.some(p => p.id === pid && p.gender === g)) {
            newState.captains[g][i] = pid;
          }
        }
      });
    }

    state = newState;
    save(state);
    renderAll();
    document.getElementById("json-import").value = "";
    toast("Data imported successfully.");
  });

  /* ---------- RENDER ALL ---------- */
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