/*
 * Notionlike - a small, dependency-free Obsidian plugin.
 *
 * The plugin intentionally uses the source editor's public-ish CodeMirror
 * EditorView (`MarkdownView.editor.cm`) and event delegation.  This keeps the
 * plugin installable as plain JavaScript, without a build step or npm package.
 */

const obsidian = require("obsidian");
const Plugin = obsidian.Plugin;
const Notice = obsidian.Notice;

const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;
// The visible six dots are deliberately small, but the pointer hit target is
// generous.  This lets a user begin a drag anywhere around the gutter, like
// Notion, and keeps the drag alive when the pointer travels left of the text.
const HANDLE_ZONE_LEFT_PX = 64;
const HANDLE_ZONE_RIGHT_PX = 18;
const MOVE_THRESHOLD_PX = 4;

class NotionlikePlugin extends Plugin {
  async onload() {
    this.rootStates = new WeakMap();
    this.boundRoots = new WeakSet();
    this.drag = null;

    // One delegated listener handles all currently visible source editors.
    this.registerDomEvent(document, "pointerdown", (event) => this.onPointerDown(event), true);
    this.registerDomEvent(document, "pointermove", (event) => this.onPointerMove(event), true);
    this.registerDomEvent(document, "pointerup", (event) => this.onPointerUp(event), true);
    this.registerDomEvent(document, "pointercancel", (event) => this.onPointerCancel(event), true);
    this.registerDomEvent(window, "blur", () => this.cancelDrag());

    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
      this.bindLeaf(leaf);
    }));
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      this.bindAllMarkdownLeaves();
    }));

    this.addCommand({
      id: "clear-selection",
      name: "Clear Notionlike line selection",
      callback: () => this.clearAllSelections()
    });

    this.bindAllMarkdownLeaves();
  }

  onunload() {
    this.cancelDrag();
  }

  bindAllMarkdownLeaves() {
    const leaves = this.app.workspace.getLeavesOfType("markdown");
    for (const leaf of leaves) this.bindLeaf(leaf);
  }

  bindLeaf(leaf) {
    const view = leaf && leaf.view;
    const root = view && view.containerEl;
    if (!root || this.boundRoots.has(root)) return;

    this.boundRoots.add(root);
    const state = {
      root,
      view,
      selectedStart: null,
      selectedEnd: null,
      anchorLine: null,
      hoverLine: null,
      observer: null
    };
    this.rootStates.set(root, state);

    // CodeMirror virtualizes lines.  Repaint classes whenever it creates a
    // visible line, but never alter the editor text or the user's note file.
    const observer = new MutationObserver(() => this.paint(state));
    state.observer = observer;
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    this.register(() => observer.disconnect());
    this.paint(state);
  }

  sourceEditorFor(state) {
    if (!state || !state.view) return null;
    const editor = state.view.editor;
    const cm = editor && editor.cm;
    if (!cm || !cm.state || !cm.state.doc) return null;
    // Reading view does not have a CodeMirror root.  This also makes the
    // plugin quietly inactive for the preview half of a split pane.
    if (!state.root.querySelector(".markdown-source-view .cm-editor, .cm-editor")) return null;
    return { editor, cm };
  }

  lineElementFromTarget(target, root) {
    if (!target || !root || !root.contains(target)) return null;
    const element = target.nodeType === Node.TEXT_NODE ? target.parentElement : target;
    const line = element && element.closest ? element.closest(".cm-line") : null;
    return line && root.contains(line) ? line : null;
  }

  stateFromTarget(target) {
    let element = target && target.nodeType === Node.TEXT_NODE
      ? target.parentElement
      : target;
    while (element) {
      const state = this.rootStates.get(element);
      if (state) return state;
      element = element.parentElement;
    }
    return null;
  }

  lineElementAtPoint(root, clientX, clientY) {
    if (!root) return null;
    const lines = root.querySelectorAll(".cm-line");
    let nearest = null;
    let nearestDistance = Infinity;
    for (const line of lines) {
      const rect = line.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) return line;
      const distance = clientY < rect.top ? rect.top - clientY : clientY - rect.bottom;
      if (distance < nearestDistance) {
        nearest = line;
        nearestDistance = distance;
      }
    }
    // Only snap to the closest visible line when the pointer is near the
    // editor.  Far-away pointers should clear the drop target instead of
    // making a surprising jump to the top or bottom line.
    const lineHeight = nearest ? Math.max(16, nearest.getBoundingClientRect().height) : 16;
    return nearest && nearestDistance <= lineHeight * 1.25 ? nearest : null;
  }

  isHandlePointer(event, line) {
    if (!line) return false;
    const rect = line.getBoundingClientRect();
    // The visible pseudo-element sits to the left of the text.  Include a
    // broad invisible gutter around it so tiny horizontal errors do not make
    // a drag fail.
    return event.clientX >= rect.left - HANDLE_ZONE_LEFT_PX &&
      event.clientX <= rect.left + HANDLE_ZONE_RIGHT_PX;
  }

  lineNumber(cm, line) {
    if (!cm || !line) return null;
    try {
      // In Live Preview, a rendered heading can contain hidden syntax spans;
      // posAtDOM(line, 0) may then resolve to the previous visual line. The
      // viewport coordinate API asks CodeMirror for the document position at
      // the actual row and is more reliable for those rows.
      const rect = line.getBoundingClientRect();
      const y = rect.top + Math.max(1, Math.min(rect.height - 1, rect.height / 2));
      const x = rect.left + 2;
      const visualPosition = cm.posAtCoords?.({ x, y });
      if (typeof visualPosition === "number") {
        return cm.state.doc.lineAt(visualPosition).number;
      }
      const position = cm.posAtDOM(line, 0);
      return cm.state.doc.lineAt(position).number;
    } catch (_error) {
      // Older Obsidian builds exposed a less complete EditorView.  The
      // fallback is correct for the visible viewport and keeps the plugin
      // usable there instead of throwing from a pointer event.
      const lines = Array.from(line.parentElement?.querySelectorAll(".cm-line") || []);
      const index = lines.indexOf(line);
      return index >= 0 ? index + 1 : null;
    }
  }

  textLines(cm) {
    return cm.state.doc.toString().split("\n");
  }

  headingLevel(text) {
    const match = text.match(HEADING_RE);
    return match ? match[1].length : null;
  }

  headingLevels(lines) {
    let fence = null;
    let fenceLength = 0;
    return lines.map((line) => {
      const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1][0];
        if (!fence) {
          fence = marker;
          fenceLength = fenceMatch[1].length;
        } else if (marker === fence && fenceMatch[1].length >= fenceLength) {
          fence = null;
          fenceLength = 0;
        }
        return null;
      }
      return fence ? null : this.headingLevel(line);
    });
  }

  rangeForLine(cm, lineNumber) {
    const lines = this.textLines(cm);
    const levels = this.headingLevels(lines);
    const index = lineNumber - 1;
    if (index < 0 || index >= lines.length) return null;
    const level = levels[index];
    if (!level) return { start: lineNumber, end: lineNumber };

    let end = lines.length - 1;
    for (let i = index + 1; i < lines.length; i += 1) {
      const nextLevel = levels[i];
      if (nextLevel !== null && nextLevel <= level) {
        end = i - 1;
        break;
      }
    }
    return { start: lineNumber, end: end + 1 };
  }

  normalizedRange(start, end) {
    return start <= end ? { start, end } : { start: end, end: start };
  }

  setSelection(state, start, end, anchorLine = start) {
    const range = this.normalizedRange(start, end);
    state.selectedStart = range.start;
    state.selectedEnd = range.end;
    state.anchorLine = anchorLine;
    this.paint(state);
  }

  clearSelection(state) {
    if (!state) return;
    state.selectedStart = null;
    state.selectedEnd = null;
    state.hoverLine = null;
    this.paint(state);
  }

  clearAllSelections() {
    // WeakMaps are not iterable, so ask the workspace for current leaves.
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const root = leaf.view && leaf.view.containerEl;
      const state = root && this.rootStates.get(root);
      if (state) this.clearSelection(state);
    }
  }

  paint(state) {
    if (!state || !state.root || !state.root.isConnected) return;
    const source = this.sourceEditorFor(state);
    if (!source) return;
    const lines = state.root.querySelectorAll(".cm-line");
    for (const line of lines) {
      const number = this.lineNumber(source.cm, line);
      const selected = number !== null && state.selectedStart !== null &&
        number >= state.selectedStart && number <= state.selectedEnd;
      line.classList.toggle("notionlike-selected", !!selected);
      line.classList.toggle("notionlike-drag-source", !!selected && !!this.drag && this.drag.state === state);
      line.classList.toggle("notionlike-drag-target", number !== null && number === state.hoverLine && !!this.drag);
    }
  }

  onPointerDown(event) {
    if (event.button !== 0 || this.drag) return;
    // MarkdownView.containerEl is usually above `.markdown-source-view`, so
    // walk ancestors rather than assuming a particular Obsidian DOM depth.
    let state = this.stateFromTarget(event.target);
    if (!state) {
      // A gutter/pseudo-element hit can report a sibling target. Resolve the
      // editor under the pointer before giving up on the drag start.
      state = this.stateFromTarget(document.elementFromPoint(event.clientX, event.clientY));
    }
    if (!state) return;
    const line = this.lineElementFromTarget(event.target, state.root) ||
      this.lineElementAtPoint(state.root, event.clientX, event.clientY);
    if (!line || !this.isHandlePointer(event, line)) return;
    const source = this.sourceEditorFor(state);
    if (!source) return;
    const lineNumber = this.lineNumber(source.cm, line);
    if (!lineNumber) return;

    const existing = state.selectedStart !== null && lineNumber >= state.selectedStart && lineNumber <= state.selectedEnd;
    let range;
    if (event.shiftKey && state.anchorLine !== null) {
      range = this.normalizedRange(state.anchorLine, lineNumber);
    } else if (existing && (event.metaKey || event.ctrlKey)) {
      // A modifier click on a selected line leaves the current range intact;
      // normal dragging of the selected block starts below.
      range = { start: state.selectedStart, end: state.selectedEnd };
    } else if (existing) {
      range = { start: state.selectedStart, end: state.selectedEnd };
    } else {
      range = this.rangeForLine(source.cm, lineNumber);
    }

    const selectionAnchor = event.shiftKey && state.anchorLine !== null
      ? state.anchorLine
      : range.start;
    this.setSelection(state, range.start, range.end, selectionAnchor);
    this.drag = {
      state,
      cm: source.cm,
      editor: source.editor,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      targetLine: lineNumber,
      start: range.start,
      end: range.end,
      headingSelection: this.headingLevels(this.textLines(source.cm))[lineNumber - 1] !== null
    };
    // Pointer capture keeps receiving move/up events when the pointer passes
    // over the line-number gutter or briefly leaves the editor horizontally.
    try {
      line.setPointerCapture?.(event.pointerId);
      this.drag.captureTarget = line;
    } catch (_error) {
      // Pointer capture is optional in older embedded WebViews.
    }
    document.body.classList.add("notionlike-dragging");
    event.preventDefault();
    event.stopPropagation();
  }

  onPointerMove(event) {
    const drag = this.drag;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.sqrt(dx * dx + dy * dy) < MOVE_THRESHOLD_PX) return;
    drag.moved = true;

    // Pointer capture keeps `event.target` pinned to the starting line.  Read
    // the element currently under the pointer first, otherwise every move
    // would keep targeting the source row and dropping would be a no-op.
    const line = this.lineElementFromTarget(
      document.elementFromPoint(event.clientX, event.clientY),
      drag.state.root
    ) ||
      // Once the pointer is left of the text, elementFromPoint can resolve to
      // the gutter instead of a line.  Use the pointer's Y coordinate to keep
      // the intended line under the drop indicator.
      this.lineElementAtPoint(drag.state.root, event.clientX, event.clientY) ||
      // Older embedded WebViews may not expose elementFromPoint reliably;
      // only then fall back to the captured target.
      this.lineElementFromTarget(event.target, drag.state.root);
    let target = line ? this.lineNumber(drag.cm, line) : null;
    // Allow dropping after the final document line by treating the small
    // empty area below it as a virtual “line N+1” target.
    if (!line) {
      const visible = Array.from(drag.state.root.querySelectorAll(".cm-line"));
      const last = visible[visible.length - 1];
      if (last && event.clientY > last.getBoundingClientRect().bottom) {
        const lastNumber = this.lineNumber(drag.cm, last);
        if (lastNumber === drag.cm.state.doc.lines) target = lastNumber + 1;
      }
    }
    if (!target) return;
    drag.targetLine = target;
    drag.state.hoverLine = target;
    this.paint(drag.state);
    event.preventDefault();
    event.stopPropagation();
  }

  onPointerUp(event) {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    try {
      drag.captureTarget?.releasePointerCapture?.(drag.pointerId);
    } catch (_error) {
      // Ignore browsers that release capture automatically.
    }
    document.body.classList.remove("notionlike-dragging");
    if (drag.moved) {
      const { start, end, targetLine } = drag;
      if (targetLine < start || targetLine > end) {
        this.moveRange(drag, start, end, targetLine);
      }
    }
    drag.state.hoverLine = null;
    this.paint(drag.state);
    event.preventDefault();
    event.stopPropagation();
  }

  onPointerCancel(_event) {
    this.cancelDrag();
  }

  cancelDrag() {
    if (!this.drag) return;
    const state = this.drag.state;
    try {
      this.drag.captureTarget?.releasePointerCapture?.(this.drag.pointerId);
    } catch (_error) {
      // Ignore browsers that release capture automatically.
    }
    this.drag = null;
    document.body.classList.remove("notionlike-dragging");
    if (state) {
      state.hoverLine = null;
      this.paint(state);
    }
  }

  moveRange(drag, start, end, targetLine) {
    const doc = drag.cm.state.doc;
    const lines = doc.toString().split("\n");
    const startIndex = start - 1;
    const endIndex = end - 1;
    const block = lines.slice(startIndex, endIndex + 1);
    if (!block.length) return;

    // The handle means “insert before the line under the pointer.”  Once the
    // selected block is removed, lower targets shift left by its length.
    const remaining = lines.slice(0, startIndex).concat(lines.slice(endIndex + 1));
    let insertion = targetLine - 1;
    if (targetLine > end) insertion -= block.length;
    insertion = Math.max(0, Math.min(insertion, remaining.length));
    const newLines = remaining.slice(0, insertion).concat(block, remaining.slice(insertion));
    const newText = newLines.join("\n");
    const oldText = doc.toString();
    if (newText === oldText) return;

    let cursor = newLines.slice(0, insertion).join("\n").length;
    if (insertion > 0) cursor += 1;
    const head = cursor + block.join("\n").length;
    try {
      drag.cm.dispatch({
        changes: { from: 0, to: doc.length, insert: newText },
        selection: { anchor: cursor, head }
      });
      const newStart = insertion + 1;
      drag.state.selectedStart = newStart;
      drag.state.selectedEnd = newStart + block.length - 1;
      drag.state.anchorLine = newStart;
      this.paint(drag.state);
    } catch (error) {
      console.error("Notionlike: unable to move lines", error);
      new Notice("Notionlike 无法移动这一段内容");
    }
  }
}

module.exports = NotionlikePlugin;
