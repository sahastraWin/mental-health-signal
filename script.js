(() => {
  "use strict";

  // Where the FastAPI backend lives. Change this when you deploy it.
  const API_BASE = "http://127.0.0.1:2200";

  const $ = (id) => document.getElementById(id);
  const form = $("controls");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  // start: dataset median. seen: range in the training data.
  // share: random forest feature importance, in percent.
  const HABITS = [
    { key: "avg_daily_usage_hours", name: "Screen time", seg: "screen", start: 5, max: 16, limit: 24, step: 0.1, unit: "h", seen: [1, 8.8], share: 68 },
    { key: "sleep_hours_per_night", name: "Sleep", seg: "sleep", start: 6.6, max: 14, limit: 24, step: 0.1, unit: "h", seen: [3.6, 9.9], share: 11 },
    { key: "daily_unlocks", name: "Phone unlocks", seg: null, start: 171, max: 400, limit: 5000, step: 1, unit: "", seen: [62, 273], share: 5 },
    { key: "study_hours", name: "Study", seg: "study", start: 2.8, max: 14, limit: 24, step: 0.1, unit: "h", seen: [0.3, 8.3], share: 3 },
    { key: "physical_activity_hours", name: "Exercise", seg: "move", start: 1.7, max: 8, limit: 24, step: 0.1, unit: "h", seen: [0, 4.1], share: 3 },
  ];
  const TYPICAL_ERROR = 0.35; // mean absolute error on the notebook's test set
  const colorOf = (h) => (h.seg ? `var(--${h.seg})` : "var(--ink-3)");
  const fmt = (h, v) => (h.unit ? `${+v.toFixed(1)} ${h.unit}` : String(Math.round(v)));

  // Real score counts from the dataset: 0.25-wide bins from 3.5 to 9.5
  const BIN_START = 3.5;
  const BIN = 0.25;
  const BINS = [9, 32, 225, 118, 229, 240, 556, 157, 255, 247, 659, 181, 270, 233, 521, 117, 145, 136, 320, 101, 125, 74, 45, 3];
  const TOTAL = BINS.reduce((a, b) => a + b, 0);

  const state = Object.fromEntries(HABITS.map((h) => [h.key, h.start]));
  let activeDriver = HABITS[0];
  let score = null;
  let sweepData = null;

  // ---------- Sliders ----------
  HABITS.forEach((h) => {
    const row = document.createElement("div");
    row.className = "slider";
    row.style.setProperty("--c", colorOf(h));
    row.innerHTML = `
      <div class="slider-row">
        <span class="swatch" aria-hidden="true"></span>
        <label for="${h.key}">${h.name}</label>
        <span class="num"><input type="number" id="${h.key}-num" aria-label="${h.name}, exact value" min="0" max="${h.limit}" step="${h.step}" inputmode="decimal" /><span class="unit">${h.unit}</span></span>
      </div>
      <input type="range" id="${h.key}" min="0" max="${h.max}" step="${h.step}" />
      <p class="warn" id="${h.key}-warn" role="status" hidden></p>`;
    $("sliders").append(row);
    h.range = $(h.key);
    h.num = $(`${h.key}-num`);
    h.warn = $(`${h.key}-warn`);
    h.range.addEventListener("input", () => setHabit(h, +h.range.value));
    h.num.addEventListener("input", () => {
      const v = h.num.valueAsNumber;
      if (v >= 0 && v <= h.limit) setHabit(h, v, true);
    });
    // On leaving the box, replace anything invalid with the value in use
    h.num.addEventListener("blur", () => syncHabit(h));
  });

  function setHabit(h, value, typing = false) {
    state[h.key] = h.step === 1 ? Math.round(value) : Math.round(value * 10) / 10;
    syncHabit(h, typing);
    changed();
  }

  function syncHabit(h, typing = false) {
    const v = state[h.key];
    h.range.value = v;
    h.range.style.setProperty("--p", `${Math.min(100, (v / h.max) * 100)}%`);
    h.range.setAttribute("aria-valuetext", fmt(h, v));
    if (!typing) h.num.value = v;
    const outside = v < h.seen[0] || v > h.seen[1];
    h.warn.hidden = !outside;
    h.warn.textContent = outside ? `The model only saw ${h.seen[0]} to ${fmt(h, h.seen[1])}, so this is a rough guess.` : "";
  }

  // ---------- Form state ----------
  function payload() {
    const f = form.elements;
    return {
      age: f.age.valueAsNumber,
      gender: f.gender.value,
      country: f.country.value,
      academic_level: f.academic_level.value,
      most_used_platform: f.most_used_platform.value,
      purpose_of_use: f.purpose_of_use.value,
      stress_level: f.stress_level.value,
      ...state,
    };
  }

  function validAge() {
    const age = form.elements.age.valueAsNumber;
    const ok = Number.isInteger(age) && age >= 10 && age <= 100;
    form.elements.age.setAttribute("aria-invalid", String(!ok));
    $("age-warn").hidden = ok && age >= 18 && age <= 24;
    $("age-warn").textContent = ok
      ? "The model only saw ages 18 to 24, so this is a rough guess."
      : "Enter a whole-number age from 10 to 100.";
    return ok;
  }

  let timer;
  function changed() {
    $("reset-btn").disabled = false;
    $("origin-note").textContent = "The score updates as you change things.";
    checkHours();
    moveDial();
    clearTimeout(timer);
    timer = setTimeout(update, 160);
  }

  function checkHours() {
    const sum = state.sleep_hours_per_night + state.study_hours + state.physical_activity_hours;
    $("hours-warn").hidden = sum <= 24;
    $("hours-warn").textContent = `Sleep, study and exercise add up to ${sum.toFixed(1)} hours. A day only has 24.`;
  }

  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => { if (e.target.name) changed(); });

  $("reset-btn").addEventListener("click", () => {
    form.reset();
    HABITS.forEach((h) => { state[h.key] = h.start; syncHabit(h); });
    changed();
    $("reset-btn").disabled = true;
    $("origin-note").textContent = "Starting from a typical student. Move anything to make it yours.";
  });

  // ---------- API ----------
  const cache = new Map();
  function predict(body) {
    const key = JSON.stringify(body);
    if (!cache.has(key)) {
      if (cache.size > 2000) cache.clear();
      const request = fetch(`${API_BASE}/predict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: key,
        signal: AbortSignal.timeout(60000), // free hosting can take a while to wake up
      }).then(async (res) => {
        if (!res.ok) throw Object.assign(new Error("Prediction failed"), { status: res.status });
        return (await res.json()).predicted_mental_health_score;
      });
      request.catch(() => cache.delete(key));
      cache.set(key, request);
    }
    return cache.get(key);
  }

  function setStatus(name, text) {
    if ($("status").dataset.state === name) return;
    $("status").dataset.state = name;
    $("status-text").textContent = text;
  }

  let run = 0;
  let retryTimer;
  async function update() {
    clearTimeout(retryTimer);
    const mine = ++run; // a newer change makes this one stale
    $("score").classList.remove("pending");
    if (!validAge()) return;
    const body = payload();
    const slow = setTimeout(() => { if (mine === run) $("score").classList.add("pending"); }, 200);
    try {
      const value = await predict(body);
      clearTimeout(slow);
      if (mine !== run) return;
      $("score").classList.remove("pending");
      setStatus("online", "Model online");
      renderScore(value);
      await updateSweep(body, value, mine);
    } catch (err) {
      clearTimeout(slow);
      if (mine !== run) return;
      $("score").classList.remove("pending");
      renderError(err);
    }
  }

  function renderError(err) {
    const reached = Boolean(err.status);
    setStatus("offline", "Model offline");
    score = null;
    $("score-value").textContent = $("mini-value").textContent = "–";
    sweepData = null;
    $("sweep").replaceChildren();
    $("sweep-values").hidden = true;
    $("sweep-title").textContent = "No predictions yet";
    $("sweep-note").textContent = "This chart fills in once the model answers.";
    $("verdict-ok").hidden = true;
    $("verdict-error").hidden = false;
    $("error-title").textContent = reached ? "The model couldn't score this" : "The model isn't running";
    $("error-copy").textContent = reached
      ? `The backend answered with error ${err.status}. Change a value and try again.`
      : "Start the backend from the project folder. This page reconnects by itself.";
    $("error-cmd").hidden = reached;
    if (!reached) retryTimer = setTimeout(update, 4000);
  }
  $("retry-btn").addEventListener("click", update);

  // ---------- Score and peers ----------
  function percentile(v) {
    let below = 0;
    BINS.forEach((n, i) => {
      below += n * Math.max(0, Math.min(1, (v - BIN_START - i * BIN) / BIN));
    });
    return Math.max(1, Math.min(99, Math.round((below / TOTAL) * 100)));
  }

  function renderScore(value) {
    score = value;
    const p = percentile(value);
    $("verdict-ok").hidden = false;
    $("verdict-error").hidden = true;
    $("score-value").textContent = $("mini-value").textContent = value.toFixed(1);
    $("verdict-title").textContent = p < 33 ? "Lower than most students" : p <= 66 ? "Around the middle" : "Higher than most students";
    $("verdict-copy").textContent = `Students with a day like this tend to score about ${value.toFixed(1)}, give or take ${TYPICAL_ERROR}. That's above ${p}% of the dataset.`;
    drawPeers();
  }

  function el(tag, attrs, parent, text) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    parent?.append(n);
    return n;
  }

  function tooltip(box) {
    const t = document.createElement("div");
    t.className = "tip";
    t.hidden = true;
    box.append(t);
    return {
      show(x, y, text) {
        t.hidden = false;
        t.textContent = text;
        const half = t.offsetWidth / 2;
        t.style.left = `${Math.max(half, Math.min(box.clientWidth - half, x))}px`;
        t.style.top = `${y}px`;
      },
      hide() { t.hidden = true; },
    };
  }

  function drawPeers() {
    const box = $("peers");
    const w = box.clientWidth, H = 116, top = 24, base = 94;
    if (!w || score === null) return;
    box.replaceChildren();
    const svg = el("svg", { height: H, viewBox: `0 0 ${w} ${H}`, role: "img", "aria-label": `Distribution of student scores. This prediction, ${score.toFixed(1)}, is above ${percentile(score)}% of them.` }, box);
    const tip = tooltip(box);
    const slot = w / BINS.length, bw = slot - 2, peak = Math.max(...BINS);
    const mine = Math.max(0, Math.min(BINS.length - 1, Math.floor((score - BIN_START) / BIN)));
    BINS.forEach((n, i) => {
      const h = Math.max(2, (n / peak) * (base - top)), r = Math.min(3, h / 2), x = i * slot + 1;
      const bar = el("path", { class: i === mine ? "bar you" : "bar", d: `M${x} ${base}V${base - h + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${base}z` }, svg);
      const from = BIN_START + i * BIN;
      bar.addEventListener("pointerenter", () => tip.show(x + bw / 2, base - h, `${n} students scored ${from.toFixed(2)} to ${(from + BIN).toFixed(2)}`));
      bar.addEventListener("pointerleave", tip.hide);
      if (i === mine) {
        // Label sits above the tallest bar, with a leader down to yours
        el("line", { class: "cross", x1: x + bw / 2, x2: x + bw / 2, y1: 16, y2: base - h - 3 }, svg);
        el("text", { class: "point-label", x: Math.max(14, Math.min(w - 14, x + bw / 2)), y: 11, "text-anchor": "middle" }, svg, "You");
      }
    });
    for (let v = 4; v <= 9; v++) el("text", { class: "axis-text", x: ((v - BIN_START) / BIN) * slot, y: H - 4, "text-anchor": "middle" }, svg, v);
  }

  // ---------- The day dial ----------
  const point = (hour, r) => {
    const a = (hour / 24) * 2 * Math.PI - Math.PI / 2; // midnight at the top
    return [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
  };
  function arc(from, length, r) {
    if (length < 0.02) return "";
    const len = Math.min(length, 23.99), [x1, y1] = point(from, r), [x2, y2] = point(from + len, r);
    return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${len > 12 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  }
  for (let h = 0; h < 24; h++) {
    if (h % 6 === 0) {
      const [x, y] = point(h, 182);
      el("text", { class: "tick-label", x, y }, $("dial-ticks"), ["12am", "6am", "12pm", "6pm"][h / 6]);
    } else {
      const [x1, y1] = point(h, 169), [x2, y2] = point(h, h % 3 === 0 ? 177 : 173);
      el("line", { class: "tick", x1, y1, x2, y2 }, $("dial-ticks"));
    }
  }

  const segs = Object.fromEntries([...document.querySelectorAll("[data-seg]")].map((n) => [n.dataset.seg, n]));
  const timed = HABITS.filter((h) => h.seg);
  const shown = Object.fromEntries(timed.map((h) => [h.seg, 0]));

  function drawDial() {
    const { sleep, study, move, screen } = shown;
    const sum = sleep + study + move;
    const k = sum > 24 ? 24 / sum : 1;     // keep an impossible day on the dial
    const gap = Math.max(0, 24 - sum) / 3; // only totals are known, so spread free time evenly
    const wake = 7, pad = 0.1;             // pad leaves a sliver between neighbours
    const put = (name, from, len) => segs[name].setAttribute("d", arc(from + pad / 2, len - pad, 150));
    put("sleep", wake - sleep * k, sleep * k);
    put("study", wake + gap, study * k);
    put("move", wake + gap * 2 + study * k, move * k);
    segs.screen.setAttribute("d", arc(wake, screen, 122));
  }

  let frame = 0;
  function moveDial() {
    $("dial-desc").textContent = "A 24-hour day: " + timed.map((h) => `${h.name.toLowerCase()} ${fmt(h, state[h.key])}`).join(", ") + ".";
    if (reducedMotion.matches || document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      timed.forEach((h) => (shown[h.seg] = state[h.key]));
      drawDial();
    } else if (!frame) {
      frame = requestAnimationFrame(tick);
    }
  }
  function tick() {
    let moving = false;
    timed.forEach((h) => {
      const d = state[h.key] - shown[h.seg];
      if (Math.abs(d) > 0.01) { shown[h.seg] += d * 0.22; moving = true; } else shown[h.seg] = state[h.key];
    });
    drawDial();
    frame = moving ? requestAnimationFrame(tick) : 0;
  }

  timed.forEach((h) => {
    const t = $("dial-tip");
    segs[h.seg].addEventListener("pointermove", (e) => {
      const box = t.parentElement.getBoundingClientRect();
      t.hidden = false;
      t.textContent = `${h.name}: ${fmt(h, state[h.key])}`;
      t.style.left = `${e.clientX - box.left}px`;
      t.style.top = `${e.clientY - box.top}px`;
    });
    segs[h.seg].addEventListener("pointerleave", () => (t.hidden = true));
  });

  // ---------- What drives the score ----------
  HABITS.forEach((h, i) => {
    const label = document.createElement("label");
    label.className = "driver";
    label.style.setProperty("--c", colorOf(h));
    label.innerHTML = `<input type="radio" name="driver" ${i ? "" : "checked"} />
      <span class="driver-body"><span>${h.name}</span><span class="driver-pct">${h.share}%</span><span class="driver-bar"><i style="width:${h.share}%"></i></span></span>`;
    label.firstChild.addEventListener("change", () => { activeDriver = h; update(); });
    $("drivers").append(label);
  });

  // Ask the model about the same student with only one habit changed
  async function updateSweep(body, value, mine) {
    const h = activeDriver, now = body[h.key], steps = 16;
    const lo = Math.min(h.seen[0], now), hi = Math.max(h.seen[1], now);
    const xs = new Set([now]);
    for (let i = 0; i <= steps; i++) {
      const x = lo + ((hi - lo) * i) / steps;
      xs.add(h.step === 1 ? Math.round(x) : Math.round(x * 10) / 10);
    }
    const points = await Promise.all([...xs].sort((a, b) => a - b).map(async (x) => ({ x, y: x === now ? value : await predict({ ...body, [h.key]: x }) })));
    if (mine !== run) return;

    sweepData = { h, now, value, points };
    const ys = points.map((p) => p.y);
    const low = Math.min(...ys), high = Math.max(...ys), best = points[ys.indexOf(high)];
    $("sweep-title").textContent = `If only ${h.name.toLowerCase()} changed`;
    $("sweep-note").textContent = high - low < TYPICAL_ERROR
      ? "For this student it barely matters. The whole range stays within the model's usual error."
      : `Predictions run from ${low.toFixed(1)} to ${high.toFixed(1)}, highest near ${fmt(h, best.x)}. Click the chart to try a value.`;
    $("sweep-values").hidden = false;
    $("table-x").textContent = h.name;
    $("sweep-rows").innerHTML = points.map((p) => `<tr><td>${fmt(h, p.x)}${p.x === now ? " (now)" : ""}</td><td>${p.y.toFixed(2)}</td></tr>`).join("");
    drawSweep();
  }

  function drawSweep() {
    const box = $("sweep");
    const w = box.clientWidth, H = 236;
    if (!w || !sweepData) return;
    const { h, now, value, points } = sweepData;
    const m = { l: 24, r: 16, t: 12, b: 28 }, lo = points[0].x, hi = points.at(-1).x;
    const X = (v) => m.l + ((v - lo) / (hi - lo)) * (w - m.l - m.r);
    const Y = (v) => m.t + ((10 - v) / 7) * (H - m.t - m.b); // fixed 3 to 10, so habits compare fairly
    box.replaceChildren();
    const svg = el("svg", { height: H, viewBox: `0 0 ${w} ${H}`, role: "img", "aria-label": `Predicted score as ${h.name.toLowerCase()} changes. Values are in the table below.`, style: `--c:${colorOf(h)}` }, box);
    const tip = tooltip(box);
    el("rect", { width: w, height: H, fill: "transparent" }, svg);
    for (const v of [4, 6, 8, 10]) {
      el("line", { class: "grid-line", x1: m.l, x2: w - m.r, y1: Y(v), y2: Y(v) }, svg);
      el("text", { class: "axis-text", x: m.l - 8, y: Y(v) + 4, "text-anchor": "end" }, svg, v);
    }
    const stepX = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => (hi - lo) / s <= 8);
    for (let v = Math.ceil(lo / stepX) * stepX; v <= hi; v += stepX) el("text", { class: "axis-text", x: X(v), y: H - 6, "text-anchor": "middle" }, svg, fmt(h, v));
    el("path", { class: "curve", d: points.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join("") }, svg);
    const cross = el("line", { class: "cross", y1: m.t, y2: H - m.b, visibility: "hidden" }, svg);
    el("circle", { class: "marker", cx: X(now), cy: Y(value), r: 7 }, svg);
    const atEdge = X(now) > w - 80;
    el("text", { class: "point-label", x: X(now), y: Y(value) - 16, "text-anchor": atEdge ? "end" : "start" }, svg, `Now ${value.toFixed(1)}`);
    const hover = el("circle", { class: "marker", r: 5, visibility: "hidden" }, svg);

    const nearest = (e) => {
      const x = e.clientX - svg.getBoundingClientRect().left;
      return points.reduce((a, b) => (Math.abs(X(b.x) - x) < Math.abs(X(a.x) - x) ? b : a));
    };
    svg.addEventListener("pointermove", (e) => {
      const p = nearest(e);
      cross.setAttribute("x1", X(p.x));
      cross.setAttribute("x2", X(p.x));
      hover.setAttribute("cx", X(p.x));
      hover.setAttribute("cy", Y(p.y));
      [cross, hover].forEach((n) => n.setAttribute("visibility", "visible"));
      tip.show(X(p.x), Y(p.y), `${fmt(h, p.x)}: score ${p.y.toFixed(1)}`);
    });
    svg.addEventListener("pointerleave", () => {
      tip.hide();
      [cross, hover].forEach((n) => n.setAttribute("visibility", "hidden"));
    });
    svg.addEventListener("click", (e) => setHabit(h, nearest(e).x));
  }

  // ---------- Page ----------
  const resize = new ResizeObserver(() => { drawPeers(); drawSweep(); });
  resize.observe($("sweep"));
  resize.observe($("peers"));
  new IntersectionObserver(([e]) => $("mini").classList.toggle("show", !e.isIntersecting)).observe($("score"));

  const root = document.documentElement;
  const nameTheme = () => ($("theme-btn").textContent = root.dataset.theme === "night" ? "Day" : "Night");
  $("theme-btn").addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "night" ? "day" : "night";
    try { localStorage.setItem("theme", root.dataset.theme); } catch { /* private browsing */ }
    nameTheme();
  });
  nameTheme();

  form.reset(); // browsers restore old field values on reload, so start clean
  HABITS.forEach((h) => syncHabit(h));
  moveDial();
  update();
})();
