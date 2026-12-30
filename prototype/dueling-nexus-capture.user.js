// ==UserScript==
// @name         Yu-Gi-Oh! Duel Capture (Dueling Nexus)
// @namespace    https://github.com/K00BR4X/-yugioh-legal-engine
// @version      0.2.0
// @updateURL    https://raw.githubusercontent.com/K00BR4X/-yugioh-legal-engine/main/prototype/dueling-nexus-capture.user.js
// @downloadURL  https://raw.githubusercontent.com/K00BR4X/-yugioh-legal-engine/main/prototype/dueling-nexus-capture.user.js
// @description  Captures public board transitions and visible duel-log text for later analysis.
// @match        https://duelingnexus.com/*
// @match        https://www.duelingnexus.com/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @connect      workers.dev
// ==/UserScript==

(() => {
  "use strict";

  if (window.__ygoDuelCapture?.installed) return;

  const STORAGE_KEY = "ygo-duel-capture-v1";
  const MAX_EVENTS = 5000;
  const MAX_LOG_LINES = 10000;
  // The event log's individual entries are the reliable event units.
  const LOG_ENTRY_SELECTOR = ".game-log-entry";
  const LOG_ROOT_SELECTOR = "#game-event-log-content, #game-event-log";

  const safeRead = () => {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (value && value.version === 1) return value;
    } catch {}
    return {
      version: 1,
      startedAt: new Date().toISOString(),
      updatedAt: null,
      page: location.href,
      snapshots: [],
      transitions: [],
      logSources: [],
      logLines: [],
      diagnostics: [],
      manualFacts: [],
      remoteSync: null,
      snapshotSequence: 0
    };
  };

  let data = safeRead();
  data.manualFacts = Array.isArray(data.manualFacts) ? data.manualFacts : [];
  data.snapshotSequence = Number.isInteger(data.snapshotSequence) ? data.snapshotSequence : (data.snapshots?.length ?? 0);
  data.remoteSync = data.remoteSync && typeof data.remoteSync === "object" ? data.remoteSync : null;
  let active = true;
  let boardObserver = null;
  let logObserver = null;
  let debounceTimer = null;
  let lastSnapshot = null;
  let remoteSyncTimer = null;
  let remoteSyncInFlight = false;
  let remoteSyncAgain = false;
  const seenLogText = new Map();

  const persist = () => {
    data.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      if (!data.remoteSync?.baseUrl) {
        status.textContent = `CAPTURANDO · ${data.transitions.length} cambios · ${data.logLines.length} líneas`;
      }
      scheduleRemoteSync();
    } catch (error) {
      status.textContent = "ALMACENAMIENTO LLENO · exporta el registro";
      console.warn("[YGO Capture] No se pudo guardar en localStorage:", error);
    }
  };

  const getCardCode = card => {
    const image = card?.querySelector(".card-image-element, img");
    const src = image?.getAttribute("src") || "";
    return src.match(/\/(\d+)\.jpg(?:[?#]|$)/i)?.[1] ?? null;
  };

  const readSnapshot = () => {
    const zones = [...document.querySelectorAll("td.game-field-zone[id]")].map(zone => {
      const card = zone.querySelector(":scope > .game-field-zone-content > .game-field-card");
      const descriptor = zone.id.match(/^game-field-(player|opponent)-(monster|spell)(\d+)$/);
      const special = zone.id.match(/^game-field-(player|opponent)-(deck|extra|graveyard|banished)$/);
      const shared = zone.id.match(/^game-field-extra-monster(\d+)$/);
      return {
        id: zone.id,
        side: descriptor?.[1] ?? special?.[1] ?? (shared ? "shared" : null),
        zone: descriptor ? (descriptor[2] === "monster" ? "monster" : "spell_trap")
          : special?.[2] ?? (shared ? "extra_monster" : "unknown"),
        slot: descriptor ? Number(descriptor[3]) : shared ? Number(shared[1]) : null,
        occupied: Boolean(card),
        cardCode: getCardCode(card),
        visualBack: Boolean(card && (card.querySelector("img")?.getAttribute("src") || "").includes("/assets/profile/Sleeves/")),
        presentation: card ? {
          className: typeof card.className === "string" ? card.className : null,
          style: card.getAttribute("style"),
          dataPosition: card.getAttribute("data-position"),
          dataPos: card.getAttribute("data-pos")
        } : null
      };
    }).sort((a, b) => a.id.localeCompare(b.id));

    const hands = ["player", "opponent"].map(side => {
      const root = document.getElementById(`game-field-${side}-hand`);
      const cards = [...(root?.querySelectorAll(":scope .game-field-zone-content > .game-field-card") ?? [])];
      return {
        side,
        count: cards.length,
        visibleCodes: cards.map(getCardCode)
      };
    });

    const lifePoints = [...document.querySelectorAll(".game-life-bar")].map(el => {
      const rawText = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
      const normalized = rawText.replace(/[,_\\s]/g, "");
      const explicitSide = String(el.getAttribute("data-side") || el.getAttribute("data-player") || "").toLowerCase();
      const parsed = /^\\d{1,6}$/.test(normalized) ? Number(normalized) : null;
      return {
        id: el.id || null,
        side: explicitSide === "player" || explicitSide === "opponent" ? explicitSide : null,
        rawText,
        value: Number.isInteger(parsed) ? parsed : null,
        ariaLabel: el.getAttribute("aria-label"),
        title: el.getAttribute("title")
      };
    });
    return { observedAt: new Date().toISOString(), zones, hands, lifePoints };
  };

  const diffSnapshots = (before, after) => {
    const changes = [];
    const oldZones = new Map((before?.zones ?? []).map(z => [z.id, z]));
    const newZones = new Map(after.zones.map(z => [z.id, z]));
    for (const id of new Set([...oldZones.keys(), ...newZones.keys()])) {
      const a = oldZones.get(id) ?? null;
      const b = newZones.get(id) ?? null;
      if (JSON.stringify(a) !== JSON.stringify(b)) changes.push({ zone: id, before: a, after: b });
    }
    const oldHands = new Map((before?.hands ?? []).map(h => [h.side, h]));
    const newHands = new Map(after.hands.map(h => [h.side, h]));
    for (const side of ["player", "opponent"]) {
      const a = oldHands.get(side) ?? null;
      const b = newHands.get(side) ?? null;
      if (JSON.stringify(a) !== JSON.stringify(b)) changes.push({ hand: side, before: a, after: b });
    }
    return changes;
  };

  const captureBoard = (reason = "mutation") => {
    if (!active) return;
    const next = readSnapshot();
    if (!lastSnapshot) {
      lastSnapshot = next;
      data.snapshots.push(next);
      data.snapshotSequence += 1;
      persist();
      return;
    }
    const changes = diffSnapshots(lastSnapshot, next);
    if (changes.length) {
      data.transitions.push({ observedAt: next.observedAt, reason, changes });
      if (data.transitions.length > MAX_EVENTS) data.transitions.splice(0, data.transitions.length - MAX_EVENTS);
      data.snapshots.push(next);
      data.snapshotSequence += 1;
      if (data.snapshots.length > 100) data.snapshots.splice(0, data.snapshots.length - 100);
      lastSnapshot = next;
      persist();
    }
  };

  let previousLogEntries = null;

  const logCandidates = () => [...document.querySelectorAll(LOG_ROOT_SELECTOR)];

  const readLogEntries = () => {
    // The live DOM diagnostic confirmed 68 individual .game-log-entry nodes.
    // Query the document directly: the selected root can be a sibling or an
    // outer panel that does not contain the actual entries in every Nexus view.
    return [...document.querySelectorAll(LOG_ENTRY_SELECTOR)]
      .map(el => (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim())
      .filter(text => text && text !== "Rewind here" && text !== "Jump to live");
  };

  const captureLogs = () => {
    if (!active) return;
    const current = readLogEntries();
    if (!current.length) return;

    if (previousLogEntries === null) {
      previousLogEntries = current;
      for (const line of current) {
        data.logLines.push({
          observedAt: new Date().toISOString(),
          sourceId: "game-log-entry",
          text: line,
          certainty: "initial_visible_log_entry"
        });
      }
      data.logSources = data.logSources || [];
      if (!data.logSources.some(source => source.sourceId === "game-log-entry")) {
        data.logSources.push({
          observedAt: new Date().toISOString(),
          sourceId: "game-log-entry",
          selectorMatched: true
        });
      }
      if (data.logLines.length > MAX_LOG_LINES) {
        data.logLines.splice(0, data.logLines.length - MAX_LOG_LINES);
      }
      persist();
      return;
    }

    if (current.length === previousLogEntries.length &&
        current.every((line, index) => line === previousLogEntries[index])) return;

    // A fresh Nexus duel clears/rebuilds the Event Log, which normally becomes
    // a shorter list beginning with "Duel started". Reset the cloud feed with
    // an explicit reset flag so the same private URL can be reused.
    const previousIsPrefix = previousLogEntries.length <= current.length &&
      previousLogEntries.every((line, index) => current[index] === line);
    const currentIsPrefix = current.length <= previousLogEntries.length &&
      current.every((line, index) => previousLogEntries[index] === line);
    if (current[0] === "Duel started" && !previousIsPrefix && !currentIsPrefix) {
      const baseUrl = data.remoteSync?.baseUrl || null;
      const channel = data.remoteSync?.channel || null;
      data = {
        version: 1,
        startedAt: new Date().toISOString(),
        updatedAt: null,
        page: location.href,
        snapshots: [readSnapshot()],
        snapshotSequence: 1,
        transitions: [],
        logSources: [{ observedAt: new Date().toISOString(), sourceId: "game-log-entry", selectorMatched: true }],
        logLines: current.map(line => ({
          observedAt: new Date().toISOString(),
          sourceId: "game-log-entry",
          text: line,
          certainty: "initial_visible_log_entry"
        })),
        diagnostics: [{ observedAt: new Date().toISOString(), kind: "new_duel_detected_and_capture_reset" }],
        manualFacts: [],
        remoteSync: baseUrl && channel ? {
          baseUrl, channel, logCursor: 0, transitionCursor: 0,
          snapshotCursor: 0, manualFactCursor: 0, resetPending: true
        } : null
      };
      lastSnapshot = data.snapshots[0];
      previousLogEntries = current;
      persist();
      return;
    }

    // Match the longest previous tail against the current head. This handles
    // append-only logs and bounded/virtualized lists without replaying history.
    let overlap = Math.min(previousLogEntries.length, current.length);
    while (overlap > 0) {
      const oldTail = previousLogEntries.slice(-overlap);
      const newHead = current.slice(0, overlap);
      if (oldTail.every((line, index) => line === newHead[index])) break;
      overlap--;
    }

    let additions = [];
    if (overlap > 0) {
      additions = current.slice(overlap);
    } else {
      data.diagnostics.push({
        observedAt: new Date().toISOString(),
        kind: "event_log_sequence_rewritten_without_overlap",
        previousCount: previousLogEntries.length,
        currentCount: current.length
      });
      // A rewind or panel replacement is not a trustworthy new event stream.
      // Do not import the entire list again; retain only a genuinely new tail.
      const newest = current[current.length - 1];
      if (newest && !previousLogEntries.includes(newest)) additions = [newest];
    }

    previousLogEntries = current;
    for (const line of additions) data.logLines.push({
      observedAt: new Date().toISOString(),
      sourceId: "game-log-entry",
      text: line,
      certainty: "incremental_dom_event_entry"
    });
    if (data.logLines.length > MAX_LOG_LINES) {
      data.logLines.splice(0, data.logLines.length - MAX_LOG_LINES);
    }
    if (additions.length || overlap === 0) persist();
  };

  const randomChannel = () => {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
  };

  const remoteReadUrl = () => {
    const remote = data.remoteSync;
    return remote?.baseUrl && remote?.channel
      ? `${remote.baseUrl}/v1/read/${remote.channel}`
      : null;
  };

  const scheduleRemoteSync = () => {
    if (!data.remoteSync?.baseUrl || !data.remoteSync?.channel) return;
    if (remoteSyncTimer) clearTimeout(remoteSyncTimer);
    remoteSyncTimer = setTimeout(pushRemoteSync, 450);
  };

  const pushRemoteSync = () => {
    if (!active || !data.remoteSync?.baseUrl || !data.remoteSync?.channel) return;
    if (remoteSyncInFlight) {
      remoteSyncAgain = true;
      return;
    }

    const remote = data.remoteSync;
    const logStart = Number.isInteger(remote.logCursor) ? remote.logCursor : 0;
    const transitionStart = Number.isInteger(remote.transitionCursor) ? remote.transitionCursor : 0;
    const snapshotSequence = data.snapshotSequence || data.snapshots.length;
    const manualFacts = data.manualFacts || [];
    const hasSnapshotUpdate = snapshotSequence > (remote.snapshotCursor || 0);
    const hasManualUpdate = manualFacts.length > (remote.manualFactCursor || 0);
    const logs = data.logLines.slice(logStart, logStart + 200).map((entry, index) => ({
      seq: logStart + index,
      observedAt: entry.observedAt ?? null,
      text: entry.text,
      certainty: entry.certainty ?? "unspecified"
    }));
    const transitions = data.transitions.slice(transitionStart, transitionStart + 100).map((entry, index) => ({
      seq: transitionStart + index,
      observedAt: entry.observedAt ?? null,
      payload: entry
    }));

    if (!logs.length && !transitions.length && !hasSnapshotUpdate && !hasManualUpdate) return;

    const payload = {
      startedAt: data.startedAt,
      page: data.page,
      reset: remote.resetPending === true,
      snapshotCount: snapshotSequence,
      transitionCount: data.transitions.length,
      latestSnapshot: data.snapshots.at(-1) || lastSnapshot,
      manualFacts,
      logs,
      transitions
    };

    remoteSyncInFlight = true;
    GM_xmlhttpRequest({
      method: "POST",
      url: `${remote.baseUrl}/v1/push/${remote.channel}`,
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify(payload),
      timeout: 10000,
      onload: response => {
        remoteSyncInFlight = false;
        if (response.status >= 200 && response.status < 300) {
          remote.logCursor = logStart + logs.length;
          remote.transitionCursor = transitionStart + transitions.length;
          remote.snapshotCursor = snapshotSequence;
          remote.manualFactCursor = manualFacts.length;
          remote.resetPending = false;
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch {}
          status.textContent = `FEED CONECTADO · ${remote.logCursor} eventos sincronizados`;
          const pending = remote.logCursor < data.logLines.length ||
            remote.transitionCursor < data.transitions.length ||
            remote.snapshotCursor < (data.snapshotSequence || data.snapshots.length) ||
            remote.manualFactCursor < (data.manualFacts || []).length;
          if (pending || remoteSyncAgain) {
            remoteSyncAgain = false;
            scheduleRemoteSync();
          }
        } else {
          status.textContent = `FEED ERROR ${response.status} · reintentando`;
          setTimeout(scheduleRemoteSync, 2500);
        }
      },
      onerror: () => {
        remoteSyncInFlight = false;
        status.textContent = "FEED SIN CONEXIÓN · reintentando";
        setTimeout(scheduleRemoteSync, 2500);
      },
      ontimeout: () => {
        remoteSyncInFlight = false;
        status.textContent = "FEED TIMEOUT · reintentando";
        setTimeout(scheduleRemoteSync, 2500);
      }
    });
  };

  const configureFeed = () => {
    const current = data.remoteSync?.baseUrl || "https://";
    const entered = window.prompt("Pega la URL base de tu Cloudflare Worker (terminada en workers.dev):", current);
    if (!entered) return;
    const baseUrl = entered.trim().replace(/\/+$/, "");
    let parsed;
    try { parsed = new URL(baseUrl); } catch {
      window.alert("La URL no es válida.");
      return;
    }
    if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".workers.dev")) {
      window.alert("Usa la URL HTTPS de Cloudflare workers.dev.");
      return;
    }
    data.remoteSync = {
      baseUrl,
      channel: randomChannel(),
      logCursor: 0,
      transitionCursor: 0,
      snapshotCursor: 0,
      manualFactCursor: 0
    };
    persist();
    window.prompt("Este es tu enlace privado de lectura. Cópialo y envíamelo una sola vez en este chat:", remoteReadUrl());
  };

  const copyFeedUrl = async () => {
    const value = remoteReadUrl();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = "ENLACE DE LECTURA COPIADO";
    } catch {
      window.prompt("Copia este enlace privado y envíamelo en el chat:", value);
    }
  };

  const markNormalSummonUsed = () => {
    const turnLine = [...data.logLines].reverse().find(entry => /^Turn \d+: \[[^\]]+\]$/.test(entry.text || ""))?.text || null;
    const turnMatch = turnLine?.match(/^Turn (\d+): \[(.+)\]$/);
    const turn = turnMatch ? Number(turnMatch[1]) : null;
    const factKey = `normal_summon_used|player|${turn ?? "unknown"}`;
    if (data.manualFacts.some(fact => fact.key === factKey)) {
      status.textContent = "LA INVOCACIÓN NORMAL YA ESTÁ MARCADA EN ESTE TURNO";
      return;
    }
    data.manualFacts.push({
      key: factKey,
      kind: "normal_summon_used",
      side: "player",
      turn,
      turnPlayerLabel: turnMatch?.[2] ?? null,
      observedAt: new Date().toISOString(),
      provenance: "user_confirmed_panel_control"
    });
    persist();
    status.textContent = `NS GASTADA · TURNO ${turn ?? "NO IDENTIFICADO"}`;
  };

  const exportData = () => {
    captureBoard("manual_export");
    captureLogs();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dueling-nexus-capture-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const panel = document.createElement("div");
  panel.id = "ygo-duel-capture-panel";
  panel.style.cssText = "position:fixed;z-index:2147483647;right:12px;bottom:12px;background:#171717;color:#fff;padding:10px 12px;border:1px solid #555;border-radius:9px;font:12px/1.4 Arial,sans-serif;box-shadow:0 2px 12px #0008;max-width:280px";
  const status = document.createElement("div");
  status.style.cssText = "margin-bottom:7px;color:#9ee6a2";
  status.textContent = "INICIANDO CAPTURA…";
  const controls = document.createElement("div");
  controls.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
  const makeButton = (label, action) => {
    const button = document.createElement("button");
    button.textContent = label;
    button.style.cssText = "border:0;border-radius:5px;padding:5px 8px;cursor:pointer;background:#eee;color:#111;font-weight:600";
    button.addEventListener("click", action);
    controls.append(button);
    return button;
  };
  makeButton("Exportar partida", exportData);
  makeButton("Conectar feed", configureFeed);
  makeButton("Copiar enlace IA", copyFeedUrl);
  makeButton("NS gastada", markNormalSummonUsed);
  const toggleButton = makeButton("Pausar", () => {
    active = !active;
    toggleButton.textContent = active ? "Pausar" : "Reanudar";
    status.style.color = active ? "#9ee6a2" : "#ffd27a";
    status.textContent = active ? "CAPTURA REANUDADA" : "CAPTURA PAUSADA";
    if (active) {
      lastSnapshot = readSnapshot();
      captureLogs();
    }
  });
  makeButton("Cerrar", () => {
    active = false;
    boardObserver?.disconnect();
    logObserver?.disconnect();
    if (debounceTimer) clearTimeout(debounceTimer);
    panel.remove();
    window.__ygoDuelCapture.installed = false;
  });
  panel.append(status, controls);
  (document.body || document.documentElement).append(panel);

  const scheduleCapture = () => {
    if (!active) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      captureBoard();
      captureLogs();
    }, 220);
  };

  boardObserver = new MutationObserver(scheduleCapture);
  const board = document.getElementById("game-field") || document.body;
  boardObserver.observe(board, {
    subtree: true, childList: true, attributes: true, characterData: true,
    attributeFilter: ["src", "style", "class", "data-position", "data-pos"]
  });

  logObserver = new MutationObserver(scheduleCapture);
  logObserver.observe(document.body, { subtree: true, childList: true, characterData: true });

  window.__ygoDuelCapture = {
    installed: true,
    export: exportData,
    getData: () => data,
    stop: () => {
      active = false;
      boardObserver?.disconnect();
      logObserver?.disconnect();
      if (debounceTimer) clearTimeout(debounceTimer);
    }
  };

  lastSnapshot = readSnapshot();
  data.snapshots.push(lastSnapshot);
  data.snapshotSequence += 1;
  data.diagnostics.push({
    observedAt: new Date().toISOString(),
    kind: "capture_started",
    detectedLogContainers: logCandidates().map(el => ({
      id: el.id || null,
      className: typeof el.className === "string" ? el.className : null
    }))
  });
  captureLogs();
  persist();
  console.info("[YGO Capture] Captura automática iniciada. Conecta un feed para lectura web sin exportar archivos.", window.__ygoDuelCapture);
})();
