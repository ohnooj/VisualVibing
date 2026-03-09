(function () {
  const MIN_SCALE = 0.35;
  const MAX_SCALE = 2.5;
  const ZOOM_STEP = 0.0018;
  const DRAG_THRESHOLD_PX = 4;
  const CLICK_SUPPRESS_MS = 150;
  const FIT_PADDING = 48;

  const vscode = acquireVsCodeApi();
  const state = {
    payload: null,
    activeNodeId: null,
    activeEdgeId: null,
    viewport: {
      scale: 1,
      translateX: 0,
      translateY: 0,
      hasGraph: false,
      panSession: null,
      suppressClickUntil: 0
    }
  };

  const titleEl = document.getElementById("title");
  const queryEl = document.getElementById("query");
  const summaryTextEl = document.getElementById("summaryText");
  const evidenceListEl = document.getElementById("evidenceList");
  const selectionDetailsEl = document.getElementById("selectionDetails");
  const intentChipEl = document.getElementById("intentChip");
  const timeChipEl = document.getElementById("timeChip");
  const graphCanvasEl = document.getElementById("graphCanvas");
  const graphStageEl = document.getElementById("graphStage");
  const graphViewportEl = document.getElementById("graphViewport");
  const nodesLayerEl = document.getElementById("nodesLayer");
  const edgesSvgEl = document.getElementById("edgesSvg");
  const hoverCardEl = document.getElementById("hoverCard");
  const welcomeStateEl = document.getElementById("welcomeState");
  const fitButtonEl = document.getElementById("fitButton");

  graphCanvasEl.addEventListener("wheel", onWheel, { passive: false });
  graphCanvasEl.addEventListener("mousedown", onMouseDown);
  graphCanvasEl.addEventListener("auxclick", (event) => {
    if (event.button === 1) {
      event.preventDefault();
    }
  });
  fitButtonEl.addEventListener("click", () => {
    fitGraphToViewport();
  });
  window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("mouseup", onMouseUp);
  window.addEventListener("blur", cancelPanSession);

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (message.type === "renderGraph") {
      renderGraph(message.payload);
    }
  });

  vscode.postMessage({ type: "ready" });

  function renderGraph(payload) {
    state.payload = payload;
    state.activeNodeId = null;
    state.activeEdgeId = null;
    state.viewport.hasGraph = true;
    state.viewport.panSession = null;
    state.viewport.suppressClickUntil = 0;
    graphCanvasEl.classList.remove("panning");
    welcomeStateEl.classList.add("hidden");
    hideHoverCard();

    titleEl.textContent = payload.title;
    queryEl.textContent = payload.query;
    summaryTextEl.textContent = payload.summary;
    intentChipEl.textContent = payload.intent;
    timeChipEl.textContent = new Date(payload.generatedAt).toLocaleTimeString();

    graphViewportEl.style.width = `${payload.width}px`;
    graphViewportEl.style.height = `${payload.height}px`;
    nodesLayerEl.replaceChildren();
    edgesSvgEl.replaceChildren();
    edgesSvgEl.setAttribute("viewBox", `0 0 ${payload.width} ${payload.height}`);
    edgesSvgEl.setAttribute("width", String(payload.width));
    edgesSvgEl.setAttribute("height", String(payload.height));

    renderEvidenceList(payload.evidence);
    renderArrowMarker();
    renderEdges(payload);
    renderNodes(payload);
    selectionDetailsEl.textContent = "Hover or click a node or edge to inspect it.";
    requestAnimationFrame(() => {
      fitGraphToViewport();
    });
  }

  function renderEvidenceList(evidence) {
    evidenceListEl.replaceChildren();
    if (!evidence.length) {
      const li = document.createElement("li");
      li.className = "subtle";
      li.textContent = "No evidence references were captured for this selection.";
      evidenceListEl.appendChild(li);
      return;
    }

    evidence.forEach((item) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.className = "evidence-button";
      button.textContent = item.lineHint ? `${item.path}:${item.lineHint}` : item.path;
      button.addEventListener("click", () => openEvidence(item));
      li.appendChild(button);
      if (item.excerpt) {
        const excerpt = document.createElement("div");
        excerpt.className = "subtle";
        excerpt.textContent = item.excerpt;
        li.appendChild(excerpt);
      }
      evidenceListEl.appendChild(li);
    });
  }

  function renderEdges(payload) {
    payload.edges.forEach((edge) => {
      const source = payload.nodes.find((node) => node.id === edge.sourceId);
      const target = payload.nodes.find((node) => node.id === edge.targetId);
      if (!source || !target) {
        return;
      }

      const d = edge.routePoints && edge.routePoints.length > 1
        ? createBezierPath(edge.routePoints)
        : createFallbackPath(source, target);

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      path.setAttribute("class", "edge-path");
      path.dataset.edgeId = edge.id;
      edgesSvgEl.appendChild(path);

      const hitbox = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hitbox.setAttribute("d", d);
      hitbox.setAttribute("class", "edge-hitbox");
      hitbox.dataset.edgeId = edge.id;
      hitbox.addEventListener("mouseenter", (event) => {
        if (isPanActive()) {
          return;
        }
        setHoveredEdge(edge.id, true);
        showHoverCard(event.clientX, event.clientY, `<strong>${edge.label}</strong><br>${edge.payload || edge.kind}`);
      });
      hitbox.addEventListener("mouseleave", () => {
        setHoveredEdge(edge.id, false);
        hideHoverCard();
      });
      hitbox.addEventListener("click", () => {
        if (shouldSuppressClick()) {
          return;
        }
        state.activeNodeId = null;
        state.activeEdgeId = edge.id;
        updateSelectionDetailsForEdge(edge, source, target);
        syncActiveState();
      });
      edgesSvgEl.appendChild(hitbox);
    });
  }

  function renderNodes(payload) {
    payload.nodes.forEach((node) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "node";
      button.dataset.nodeId = node.id;
      button.style.left = `${node.x}px`;
      button.style.top = `${node.y}px`;
      button.innerHTML = `
        <h3 class="node-label">${escapeHtml(node.displayLabel)}</h3>
      `;
      button.addEventListener("mouseenter", (event) => {
        if (isPanActive()) {
          return;
        }
        setHoveredNode(node.id, true);
        showHoverCard(
          event.clientX,
          event.clientY,
          `<strong>${escapeHtml(node.displayLabel)}</strong><br>${escapeHtml(node.responsibility)}${node.path ? `<br><span class="subtle">${escapeHtml(node.path)}</span>` : ""}`
        );
      });
      button.addEventListener("mouseleave", () => {
        setHoveredNode(node.id, false);
        hideHoverCard();
      });
      button.addEventListener("click", () => {
        if (shouldSuppressClick()) {
          return;
        }
        state.activeNodeId = node.id;
        state.activeEdgeId = null;
        updateSelectionDetailsForNode(node, payload.edges.filter((edge) => edge.sourceId === node.id || edge.targetId === node.id));
        syncActiveState();
      });
      nodesLayerEl.appendChild(button);
    });
  }

  function onWheel(event) {
    if (!state.viewport.hasGraph || !state.payload) {
      return;
    }

    event.preventDefault();
    hideHoverCard();

    const canvasRect = graphCanvasEl.getBoundingClientRect();
    const pointerCanvasX = event.clientX - canvasRect.left;
    const pointerCanvasY = event.clientY - canvasRect.top;
    const dominantDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    const graphX = (pointerCanvasX - state.viewport.translateX) / state.viewport.scale;
    const graphY = (pointerCanvasY - state.viewport.translateY) / state.viewport.scale;
    const nextScale = clamp(state.viewport.scale * Math.exp(-dominantDelta * ZOOM_STEP), MIN_SCALE, MAX_SCALE);

    state.viewport.scale = nextScale;
    state.viewport.translateX = pointerCanvasX - graphX * nextScale;
    state.viewport.translateY = pointerCanvasY - graphY * nextScale;
    applyViewportTransform();
  }

  function onMouseDown(event) {
    if (!state.viewport.hasGraph) {
      return;
    }

    const isMiddleButton = event.button === 1;
    const isAltLeftButton = event.button === 0 && event.altKey;
    const isPlainLeftPan = event.button === 0 && !event.altKey && canPanFromTarget(event.target);
    if (!isMiddleButton && !isAltLeftButton && !isPlainLeftPan) {
      return;
    }

    event.preventDefault();
    hideHoverCard();
    state.viewport.panSession = {
      mode: isMiddleButton ? "middle" : isAltLeftButton ? "alt-left" : "left",
      startClientX: event.clientX,
      startClientY: event.clientY,
      startTranslateX: state.viewport.translateX,
      startTranslateY: state.viewport.translateY,
      moved: false
    };
  }

  function onMouseMove(event) {
    const panSession = state.viewport.panSession;
    if (!panSession) {
      return;
    }

    const deltaX = event.clientX - panSession.startClientX;
    const deltaY = event.clientY - panSession.startClientY;
    if (!panSession.moved && Math.hypot(deltaX, deltaY) >= DRAG_THRESHOLD_PX) {
      panSession.moved = true;
      graphCanvasEl.classList.add("panning");
      hideHoverCard();
    }

    if (!panSession.moved) {
      return;
    }

    event.preventDefault();
    state.viewport.translateX = panSession.startTranslateX + deltaX;
    state.viewport.translateY = panSession.startTranslateY + deltaY;
    applyViewportTransform();
  }

  function onMouseUp() {
    const panSession = state.viewport.panSession;
    if (!panSession) {
      return;
    }

    if (panSession.moved) {
      state.viewport.suppressClickUntil = performance.now() + CLICK_SUPPRESS_MS;
    }

    cancelPanSession();
  }

  function cancelPanSession() {
    state.viewport.panSession = null;
    graphCanvasEl.classList.remove("panning");
    hideHoverCard();
  }

  function fitGraphToViewport() {
    if (!state.payload || !state.viewport.hasGraph) {
      return;
    }

    const canvasWidth = graphCanvasEl.clientWidth;
    const canvasHeight = graphCanvasEl.clientHeight;
    if (!canvasWidth || !canvasHeight) {
      return;
    }

    const scaleX = (canvasWidth - FIT_PADDING * 2) / state.payload.width;
    const scaleY = (canvasHeight - FIT_PADDING * 2) / state.payload.height;
    const nextScale = clamp(Math.min(scaleX, scaleY, 1), MIN_SCALE, 1);

    state.viewport.scale = nextScale;
    state.viewport.translateX = (canvasWidth - state.payload.width * nextScale) / 2;
    state.viewport.translateY = (canvasHeight - state.payload.height * nextScale) / 2;
    applyViewportTransform();
  }

  function applyViewportTransform() {
    graphStageEl.style.transform =
      `translate(${state.viewport.translateX}px, ${state.viewport.translateY}px) scale(${state.viewport.scale})`;
  }

  function updateSelectionDetailsForNode(node, connectedEdges) {
    selectionDetailsEl.innerHTML = `
      <strong>${escapeHtml(node.displayLabel)}</strong><br>
      <span class="subtle">${escapeHtml(node.path || "workspace node")}</span><br><br>
      ${escapeHtml(node.responsibility)}<br><br>
      Connected edges: ${connectedEdges.length}
    `;
  }

  function updateSelectionDetailsForEdge(edge, source, target) {
    const evidence = edge.evidence
      .map((item) => item.lineHint ? `${item.path}:${item.lineHint}` : item.path)
      .join(", ");
    selectionDetailsEl.innerHTML = `
      <strong>${escapeHtml(source.displayLabel)} -> ${escapeHtml(target.displayLabel)}</strong><br>
      <span class="subtle">${escapeHtml(edge.label)}</span><br><br>
      Confidence: ${escapeHtml(edge.confidence)}<br>
      ${edge.payload ? `Payload: ${escapeHtml(edge.payload)}<br>` : ""}
      ${evidence ? `<br>Evidence: ${escapeHtml(evidence)}` : ""}
    `;
  }

  function syncActiveState() {
    document.querySelectorAll(".node").forEach((element) => {
      element.classList.toggle("active", element.dataset.nodeId === state.activeNodeId);
    });
    document.querySelectorAll(".edge-path").forEach((element) => {
      element.classList.toggle("active", element.dataset.edgeId === state.activeEdgeId);
    });
  }

  function setHoveredNode(nodeId, hovered) {
    if (!state.payload) {
      return;
    }

    document.querySelectorAll(".node").forEach((element) => {
      if (element.dataset.nodeId === nodeId && hovered) {
        element.classList.add("active");
      } else if (element.dataset.nodeId === nodeId && state.activeNodeId !== nodeId) {
        element.classList.remove("active");
      }
    });
    document.querySelectorAll(".edge-path").forEach((element) => {
      const edge = state.payload.edges.find((item) => item.id === element.dataset.edgeId);
      if (!edge) {
        return;
      }
      const connected = edge.sourceId === nodeId || edge.targetId === nodeId;
      element.classList.toggle("hovered", hovered && connected);
    });
  }

  function setHoveredEdge(edgeId, hovered) {
    document.querySelectorAll(".edge-path").forEach((element) => {
      element.classList.toggle("hovered", hovered && element.dataset.edgeId === edgeId);
    });
  }

  function renderArrowMarker() {
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
    marker.setAttribute("id", "edge-arrow");
    marker.setAttribute("markerWidth", "10");
    marker.setAttribute("markerHeight", "10");
    marker.setAttribute("refX", "8");
    marker.setAttribute("refY", "3");
    marker.setAttribute("orient", "auto");
    marker.setAttribute("markerUnits", "strokeWidth");

    const arrowPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    arrowPath.setAttribute("d", "M 0 0 L 8 3 L 0 6 z");
    arrowPath.setAttribute("class", "arrow-head");

    marker.appendChild(arrowPath);
    defs.appendChild(marker);
    edgesSvgEl.appendChild(defs);
  }

  function createBezierPath(points) {
    if (!points || points.length === 0) {
      return "";
    }
    if (points.length === 1) {
      return `M ${points[0].x} ${points[0].y}`;
    }
    if (points.length === 2) {
      return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
    }

    if ((points.length - 1) % 3 === 0) {
      let path = `M ${points[0].x} ${points[0].y}`;
      for (let index = 1; index < points.length; index += 3) {
        const controlOne = points[index];
        const controlTwo = points[index + 1];
        const end = points[index + 2];
        if (!controlOne || !controlTwo || !end) {
          break;
        }
        path += ` C ${controlOne.x} ${controlOne.y}, ${controlTwo.x} ${controlTwo.y}, ${end.x} ${end.y}`;
      }
      return path;
    }

    let fallbackPath = `M ${points[0].x} ${points[0].y}`;
    for (let index = 1; index < points.length; index += 1) {
      const point = points[index];
      fallbackPath += ` L ${point.x} ${point.y}`;
    }
    return fallbackPath;
  }

  function createFallbackPath(source, target) {
    const verticalOffset = Math.max((target.y - source.y) * 0.35, 34);
    if (Math.abs(target.y - source.y) < 24) {
      const midpointX = (source.x + target.x) / 2;
      return `M ${source.x} ${source.y} C ${midpointX} ${source.y - 28}, ${midpointX} ${target.y + 28}, ${target.x} ${target.y}`;
    }

    return `M ${source.x} ${source.y} C ${source.x} ${source.y + verticalOffset}, ${target.x} ${target.y - verticalOffset}, ${target.x} ${target.y}`;
  }

  function isPanActive() {
    return Boolean(state.viewport.panSession && state.viewport.panSession.moved);
  }

  function shouldSuppressClick() {
    return isPanActive() || performance.now() < state.viewport.suppressClickUntil;
  }

  function showHoverCard(clientX, clientY, html) {
    if (isPanActive()) {
      return;
    }

    const bounds = document.body.getBoundingClientRect();
    hoverCardEl.innerHTML = html;
    hoverCardEl.style.left = `${clientX - bounds.left + 12}px`;
    hoverCardEl.style.top = `${clientY - bounds.top + 12}px`;
    hoverCardEl.classList.remove("hidden");
  }

  function hideHoverCard() {
    hoverCardEl.classList.add("hidden");
  }

  function openEvidence(evidence) {
    vscode.postMessage({
      type: "openEvidence",
      evidence
    });
  }

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function canPanFromTarget(target) {
    return !(target instanceof Element) || !target.closest(".node, .edge-hitbox, .evidence-button, .fit-button");
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }
})();
