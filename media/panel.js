(() => {
  const vscode = acquireVsCodeApi();
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const send = (type, data = {}) => vscode.postMessage({ type, ...data });
  const colors = ["", "#ffb413", "#ff344f", "#883aff", "#f4f4f1", "#c2c1c7"];
  const glyphs = new Map([...$("#glyphs").content.children].map(el => [el.dataset.id, el.firstElementChild]));
  const menu = "menu";
  let state;
  let picked = vscode.getState()?.picked;
  let choosing = false;
  let focusAfterMove = false;

  function el(tag, cls, value) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value) node.textContent = value;
    return node;
  }

  function button(cls, label, key, value) {
    const node = el("button", cls);
    node.type = "button";
    node.setAttribute("aria-label", label);
    node.dataset[key] = value;
    return node;
  }

  function icon(id) {
    const svg = (glyphs.get(id) ?? glyphs.get("tasklist")).cloneNode(true);
    svg.classList.add("ico");
    return svg;
  }

  function color(value) {
    if (/^#[\da-f]+$/i.test(value)) return value;
    return value ? "var(--vscode-" + value.replaceAll(".", "-") + ")" : "";
  }

  function pickerValue(value) {
    if (/^#[\da-f]{3,4}$/i.test(value)) return "#" + [...value.slice(1, 4)].map(c => c + c).join("");
    return /^#[\da-f]{6,8}$/i.test(value) ? value.slice(0, 7) : "#888888";
  }

  function bindColor(input, picker, apply) {
    picker.addEventListener("change", () => {
      input.value = picker.value;
      input.setCustomValidity("");
      apply(input.value);
    });
    input.addEventListener("input", () => input.setCustomValidity(""));
    input.addEventListener("change", () => {
      const value = input.value.trim();
      if (!value || /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|[a-z][\w-]*(?:\.[\w-]+)+)$/i.test(value)) {
        apply(value);
      } else {
        input.setCustomValidity("Use a theme color ID or a hex color.");
        input.reportValidity();
      }
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") input.blur();
    });
  }

  function mark(node, active) {
    node.setAttribute("aria-pressed", String(active));
    return node;
  }

  function statusButton({ key, text, color: chosen, highlight }) {
    const isMenu = key === menu;
    const item = button("item", isMenu ? "Edit task menu" : "Edit " + text, "pick", key);
    item.dataset.task = key;
    item.style.setProperty("--chosen", color(chosen));
    if (highlight === "statusBarItem.warningBackground") item.dataset.lit = "";
    if (highlight === "statusBarItem.errorBackground") item.dataset.error = "";
    for (const part of text.split(/(\$\([\w-]+(?:~spin)?\)|🟢)/g).filter(Boolean)) {
      const id = /^\$\(([\w-]+)(~spin)?\)$/.exec(part);
      if (id && glyphs.has(id[1])) {
        const glyph = icon(id[1]);
        if (id[2]) glyph.classList.add("spin");
        item.append(glyph);
      } else if (part === "🟢") item.append(el("i", "on"));
      else if (part.trim()) item.append(el("span", "", part.trim()));
    }
    return mark(item, picked === key);
  }

  function canPin(task) {
    return task.editable && !state.compact && state.bar.buttons.length < 10 &&
      state.bar.available.includes(task.key);
  }

  function waitingTask(task) {
    const row = el("div", "wait");
    row.dataset.task = task.key;
    const name = task.label || task.title;
    const pick = button("inspect", "Edit " + name, "pick", task.key);
    pick.disabled = !task.editable;
    pick.textContent = name;
    pick.title = task.title + " · " + task.source;
    const note = task.problem || (!state.bar.available.includes(task.key)
      ? task.fileGlob ? "Shows up with " + task.fileGlob + " open" : "Unavailable"
      : state.compact ? "Menu only" : state.bar.buttons.length === 10 ? "All ten slots are in use"
      : task.hide ? task.implicitHide ? "Hidden by default" : "Menu only" : "The bar is full");
    const reason = el("small", "", note);
    reason.title = note;
    row.append(task.emoji || icon(task.icon), mark(pick, task.key === picked), reason);
    if (canPin(task)) {
      const up = button("up", "Put " + name + " on the bar", "up", task.key);
      up.append(icon("down"), "Put on bar");
      row.append(up);
    }
    return row;
  }

  function draw() {
    const { buttons } = state.bar;
    const pinned = new Set(buttons.map(b => b.key));
    const waiting = state.tasks.filter(row => !pinned.has(row.key));
    if (!picked || (picked !== menu && !state.tasks.some(row => row.key === picked && row.editable))) {
      picked = buttons[0]?.key || waiting.find(task => task.editable)?.key || menu;
      choosing = false;
    }
    const current = document.activeElement?.dataset;
    const restore = focusAfterMove ? picked : current?.pick ?? current?.up;
    focusAfterMove = false;
    vscode.setState({ picked });
    $("main").hidden = false;
    $("h1").textContent = state.workspaceName;
    $("#line").textContent = !state.hasWorkspace ? "Open a workspace to configure your task buttons."
      : !state.tasks.length ? "Add a task to tasks.json to see it here."
      : state.compact ? "Only the menu is on the bar. Every task is inside it."
      : buttons.length + " of " + state.tasks.length + " tasks on the bar." +
      (waiting.length === 1 ? " " + waiting[0].title + " waits in the menu." : waiting.length ? " The rest wait in the menu." : "");
    const notes = [...state.diagnostics];
    if (state.unsavedTasks) notes.push("Save the task file to keep your edits and refresh VS Code’s task definitions.");
    $("#diagnostics").hidden = !notes.length;
    $("#diagnostics").textContent = notes.join("\n");
    for (const part of $$(".window, .edit, .switches, details")) part.hidden = !state.hasWorkspace;
    if (!state.hasWorkspace) return;
    $(".menu").replaceChildren(...waiting.map(waitingTask));
    if (!waiting.length) $(".menu").append(el("p", "", state.tasks.length ? "Every task is on the bar." : "No tasks yet."));
    const slots = buttons.map(statusButton);
    if (!state.compact) {
      while (slots.length < state.limit) slots.push(el("span", "socket"));
    }
    if (state.bar.menu) slots.push(statusButton({ key: menu, text: state.bar.menu, color: state.selectColor }));
    $("#items").replaceChildren(...slots);
    $(".slots").hidden = state.compact;
    $("output").textContent = state.limit + (state.limit === 1 ? " slot" : " slots");
    $("#less").disabled = state.limit === 0;
    $("#more").disabled = state.limit === 10;

    const isMenu = picked === menu;
    const it = isMenu ? { label: state.selectLabel, icon: state.selectIcon, color: state.selectColor }
      : state.tasks.find(row => row.key === picked);
    const pos = buttons.findIndex(b => b.key === picked);
    const label = $("#label");
    if (document.activeElement !== label) label.value = it.label;
    label.maxLength = isMenu ? 40 : 160;
    label.setAttribute("aria-label", isMenu ? "Menu label" : "Task label");
    const face = $("#face");
    face.replaceChildren(it.emoji || icon(it.icon));
    face.style.color = color(it.color);
    face.setAttribute("aria-label", isMenu ? "Menu icon" : "Emoji");
    face.setAttribute("aria-expanded", String(choosing));
    $(".order").hidden = isMenu || pos < 0 || buttons.length < 2;
    $("#before").disabled = pos <= 0;
    $("#after").disabled = pos === buttons.length - 1;
    $("#toggle").textContent = isMenu ? state.selectShowLabel ? "Hide the label" : "Show the label"
      : pos < 0 ? "Put on bar" : "Take off the bar";
    $("#toggle").hidden = !isMenu && pos < 0 && !canPin(it);
    $("#source").hidden = isMenu;
    $("#source").title = isMenu ? "" : it.title + " · " + it.source;
    $("#details").hidden = isMenu || (!it.problem && !it.fileGlob && it.title === it.label);
    $("#details").textContent = isMenu ? "" : [it.title, it.source, it.problem || it.fileGlob].filter(Boolean).join(" · ");
    $(".faces").hidden = !choosing;
    if (choosing) {
      $(".faces").replaceChildren(...(isMenu ? state.codicons : ["", ...state.emojis]).map(value => {
        const option = button("", value || "Use the task icon", isMenu ? "icon" : "emoji", value);
        option.append(isMenu ? icon(value) : value || icon(it.icon));
        return mark(option, value === (isMenu ? it.icon : it.emoji));
      }));
    }
    for (const swatch of $$("[data-color]")) mark(swatch, swatch.dataset.color === it.color);
    for (const [id, value] of [["custom", it.color], ["defaultColor", state.defaultColor]]) {
      const input = $("#" + id);
      if (document.activeElement !== input) {
        input.value = value;
        input.setCustomValidity("");
        input.previousElementSibling.value = pickerValue(value);
      }
    }
    for (const control of $$("[role=switch]")) {
      const key = control.dataset.key;
      control.setAttribute("aria-checked", String(state[key[0].toLowerCase() + key.slice(1)]));
    }
    if (restore) $$("[data-pick]").find(b => b.dataset.pick === restore)?.focus({ preventScroll: true });
    if (current === $("#before").dataset && $("#before").disabled) $("#after").focus();
    if (current === $("#after").dataset && $("#after").disabled) $("#before").focus();
  }

  function chooseColor(value) {
    if (picked === menu) send("setSelectColor", { color: value });
    else send("setTaskColor", { key: picked, color: value });
  }

  for (const value of colors) {
    const swatch = button(value ? "" : "none", value || "Theme color", "color", value);
    swatch.style.setProperty("--c", value);
    swatch.append(value ? icon("check") : "Theme");
    $(".swatches").append(swatch);
  }
  const fields = el("label");
  const picker = el("input");
  picker.type = "color";
  picker.setAttribute("aria-label", "Pick a color");
  const custom = el("input");
  custom.id = "custom";
  custom.maxLength = 80;
  custom.spellcheck = false;
  custom.placeholder = "#hex";
  custom.setAttribute("aria-label", "Theme color ID or hex color");
  fields.append(picker, custom);
  $(".swatches").append(fields);
  bindColor(custom, picker, chooseColor);
  bindColor($("#defaultColor"), $("#defaultPicker"), value => send("setDefaultColor", { color: value }));

  function putOnBar(key) {
    picked = key;
    choosing = false;
    focusAfterMove = true;
    send("putOnBar", { key });
  }

  document.addEventListener("click", event => {
    const target = event.target.closest("button, a");
    if (!target || !state) return;
    const data = target.dataset;
    if (data.pick) {
      picked = data.pick;
      choosing = false;
      draw();
    } else if (data.up) putOnBar(data.up);
    else if ("color" in data) chooseColor(data.color);
    else if ("emoji" in data || data.icon) {
      choosing = false;
      if (data.icon) send("setSelectIcon", { icon: data.icon });
      else send("setTaskEmoji", { key: picked, emoji: data.emoji });
      $(".faces").hidden = true;
      $("#face").focus();
    } else if (data.key) {
      send("set" + data.key, { enabled: target.getAttribute("aria-checked") !== "true" });
    } else switch (target.id) {
      case "face":
        choosing = !choosing;
        draw();
        if (choosing) ($('.faces [aria-pressed="true"]') || $(".faces button"))?.focus();
        break;
      case "toggle":
        if (picked === menu) send("setSelectShowLabel", { enabled: !state.selectShowLabel });
        else if (state.bar.buttons.some(b => b.key === picked)) send("setTaskHide", { key: picked, hide: true });
        else putOnBar(picked);
        break;
      case "before": send("moveLeft", { key: picked }); break;
      case "after": send("moveRight", { key: picked }); break;
      case "less": send("setLimit", { limit: state.limit - 1 }); break;
      case "more": send("setLimit", { limit: state.limit + 1 }); break;
      case "source": send("openTaskSource", { key: picked }); break;
      case "inherit": send("resetSettings"); break;
      case "factory": send("setDefaults"); break;
      case "supportLink": event.preventDefault(); send("openUrl", { url: target.href }); break;
    }
  });

  $("#label").addEventListener("change", event => {
    const label = event.target.value;
    if (picked === menu) send("setSelectLabel", { label });
    else send("setTaskLabel", { key: picked, label });
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && choosing) {
      choosing = false;
      draw();
      $("#face").focus();
    }
    if (event.key === "Enter" && event.target === $("#label")) event.target.blur();
    if (!event.target.matches(".item") || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const list = $$(".item");
    const dir = event.key === "ArrowLeft" ? -1 : 1;
    list[(list.indexOf(event.target) + dir + list.length) % list.length].focus();
  });

  window.addEventListener("message", event => {
    if (event.data?.type !== "state") return;
    const before = new Map($$("[data-task]").map(node => [node.dataset.task, node.getBoundingClientRect()]));
    state = event.data;
    draw();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const node of $$("[data-task]")) {
      const was = before.get(node.dataset.task);
      if (!was) continue;
      const now = node.getBoundingClientRect();
      const x = was.left - now.left;
      const y = was.top - now.top;
      if (x || y) node.animate([{ transform: "translate(" + x + "px," + y + "px)" }, { transform: "none" }],
        { duration: 260, easing: "cubic-bezier(.2,.74,.27,1)" });
    }
  });
  send("ready");
})();
