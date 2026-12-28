// ==UserScript==
// @name         Yu-Gi-Oh! Duel Capture (Dueling Nexus)
// @namespace    https://github.com/K00BR4X/-yugioh-legal-engine
// @version      0.1.0
// @description  Captures public board transitions and visible duel-log text for later analysis.
// @match        https://duelingnexus.com/*
// @match        https://www.duelingnexus.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  "use strict";

  if (window.__ygoDuelCapture?.installed) return;

  const STORAGE_KEY = "ygo-duel-capture-v1";
  const MAX_EVENTS = 5000;
  const MAX_LOG_LINES = 10000;
  const LOG_SELECTOR_CANDIDATES = [
    "#ci-ext-event-log", "#ci-ext-log",
    "[id*='event-log' i]", "[id*='game-log' i]",
    "[class*='event-log' i]", "[class*='game-log' i]"
  ];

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
      diagnostics: []
    };
  };

  let data = safeRead();
  let active = true;
  let boardObserver = null;
  let logObserver = null;
  let debounceTimer = null;
  let lastSnapshot = null;
  const seenLogText = new Map();

  const persist = () => {
    data.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      status.textContent = `CAPTURANDO · ${data.transitions.length} cambios · ${data.logLines.length} líneas`;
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

    return { observedAt: new Date().toISOString(), zones, hands };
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
      persist();
      return;
    }
    const changes = diffSnapshots(lastSnapshot, next);
    if (changes.length) {
      data.transitions.push({ observedAt: next.observedAt, reason, changes });
      if (data.transitions.length > MAX_EVENTS) data.transitions.splice(0, data.transitions.length - MAX_EVENTS);
      data.snapshots.push(next);
      if (data.snapshots.length > 100) data.snapshots.splice(0, data.snapshots.length - 100);
      lastSnapshot = next;
      persist();
    }
  };

  const logCandidates = () => {
    const found = new Set();
    for (const selector of LOG_SELECTOR_CANDIDATES) {
      try {
        document.querySelectorAll(selector).forEach(el => {
          if (el instanceof HTMLElement && el.innerText?.trim()) found.add(el);
        });
      } catch {}
    }
    return [...found];
  };

  const captureLogs = () => {
    if (!active) return;
    const candidates = logCandidates();
    for (const el of candidates) {
      const sourceId = el.id || el.className?.toString?.().slice(0, 100) || el.tagName;
      const text = (el.innerText || el.textContent || "").replace(/\r/g, "").trim();
      if (!text) continue;
      const previous = seenLogText.get(el) || "";
      if (text === previous || text.startsWith(previous + "\n")) {
        const delta = text.slice(previous.length).replace(/^\n+/, "");
        if (delta) {
          const lines = delta.split("\n").map(s => s.trim()).filter(Boolean);
          for (const line of lines) data.logLines.push({
            observedAt: new Date().toISOString(),
            sourceId,
            text: line
          });
          seenLogText.set(el, text);
          if (data.logLines.length > MAX_LOG_LINES) data.logLines.splice(0, data.logLines.length - MAX_LOG_LINES);
          persist();
        }
      } else if (!previous) {
        const lines = text.split("\n").map(s => s.trim()).filter(Boolean);
        for (const line of lines) data.logLines.push({
          observedAt: new Date().toISOString(),
          sourceId,
          text: line
        });
        seenLogText.set(el, text);
        if (lines.length) {
          data.logSources.push({ observedAt: new Date().toISOString(), sourceId, selectorMatched: true });
          persist();
        }
      } else {
        // The panel was replaced, cleared, or virtualized. Preserve a diagnostic
        // instead of pretending the new text is a continuous event stream.
        data.diagnostics.push({
          observedAt: new Date().toISOString(),
          kind: "log_panel_reset_or_rewrite",
          sourceId,
          previousLength: previous.length,
          currentLength: text.length
        });
        seenLogText.set(el, text);
        const lines = text.split("\n").map(s => s.trim()).filter(Boolean);
        for (const line of lines) data.logLines.push({
          observedAt: new Date().toISOString(),
          sourceId,
          text: line,
          certainty: "panel_rewrite_possible_duplicate"
        });
        persist();
      }
    }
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
  console.info("[YGO Capture] Captura automática iniciada. Usa 'Exportar partida' al terminar.", window.__ygoDuelCapture);
})();
