document.documentElement.classList.add("js");
document.getElementById("year").textContent = new Date().getFullYear();

const toggle = document.querySelector(".menu-toggle");
const links = document.getElementById("nav-links");
const setMenu = (open) => {
  links.classList.toggle("open", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.textContent = open ? "Close" : "Menu";
};
toggle.addEventListener("click", () => setMenu(!links.classList.contains("open")));
links.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && links.classList.contains("open")) { setMenu(false); toggle.focus(); }
});

// Remember the first page and campaign of the visit, so an enquiry can say where it came from.
let enquirySource = "";
try {
  if (!sessionStorage.getItem("source")) {
    const campaign = [...new URLSearchParams(location.search)].filter(([key]) => key.startsWith("utm_")).map(([key, value]) => `${key.slice(4)}: ${value}`);
    const from = document.referrer ? new URL(document.referrer).hostname : "";
    sessionStorage.setItem("source", [`first page: ${location.pathname}`, from && `from: ${from}`, ...campaign].filter(Boolean).join(", ").slice(0, 500));
  }
  enquirySource = sessionStorage.getItem("source");
} catch { /* Storage is blocked, so the enquiry goes without a source. */ }

if (document.getElementById("contact-form")) {
// The web app address from automation/README.md goes here. It saves the enquiry and sends the emails.
// While it is empty, a valid enquiry opens the visitor's email app with the message filled in.
const ENQUIRY_URL = "https://script.google.com/macros/s/AKfycbzroBRTuZklr8Jj6A3wLC0HKdMb3SrbXgt5byUuZV6zvnnJ19Z6dy9-dJhDtgA39fLerQ/exec";
const form = document.getElementById("contact-form");
const status = form.querySelector(".status");
const messages = { name: "Enter your name.", email: "Enter a valid email address.", message: "Tell us how we can help." };

form.addEventListener("submit", (e) => {
  e.preventDefault();
  let firstInvalid = null;
  for (const [id, text] of Object.entries(messages)) {
    const field = document.getElementById(id);
    const ok = field.value.trim() !== "" && field.validity.valid;
    field.setAttribute("aria-invalid", String(!ok));
    document.getElementById(`${id}-error`).textContent = ok ? "" : text;
    if (!ok && !firstInvalid) firstInvalid = field;
  }
  const phone = document.getElementById("phone");
  const needsPhone = form.elements.contact_method.value === "phone" && !phone.value.trim();
  phone.setAttribute("aria-invalid", String(needsPhone));
  document.getElementById("phone-error").textContent = needsPhone ? "Enter a phone number, or choose email." : "";
  if (needsPhone && (!firstInvalid || firstInvalid.id === "message")) firstInvalid = phone;
  status.textContent = "";
  const value = (id) => document.getElementById(id).value.trim();
  if (!firstInvalid && ENQUIRY_URL) {
    sendEnquiry({ ...Object.fromEntries(new FormData(form)), source: enquirySource });
  } else if (!firstInvalid) {
    location.href = "mailto:darkstar3092@gmail.com?subject=" + encodeURIComponent("Enquiry from " + value("name")) +
      "&body=" + encodeURIComponent([value("message") + "\n", value("name"), value("company"), value("email"), value("phone"),
        value("budget") && "Budget: " + value("budget"), "Reply " + form.elements.contact_method.selectedOptions[0].text.toLowerCase()].filter(Boolean).join("\n"));
    status.textContent = "Your email app should open with the enquiry ready to send.";
  }
  if (firstInvalid) firstInvalid.focus();
});

async function sendEnquiry(enquiry) {
  const button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = "Sending your enquiry…";
  try {
    // Sent as plain text because Apps Script cannot answer the browser's extra check for JSON.
    const response = await fetch(ENQUIRY_URL, { method: "POST", body: JSON.stringify(enquiry) });
    const result = await response.json();
    if (!result.ok) throw new Error(result.error);
    form.reset();
    status.textContent = `Thank you, ${enquiry.name}. Your enquiry has reached us. Look out for our email from darkstar3092@gmail.com.`;
  } catch {
    status.textContent = "Your enquiry could not be sent. Nothing you typed is lost, so please try again in a minute.";
  } finally {
    button.disabled = false;
  }
}

// Business health check: scored in the browser, nothing is sent or stored.
const healthForm = document.getElementById("health-form");
const healthResult = document.getElementById("health-result");
const areas = { strategy: "Strategy", operations: "Operations", finance: "Finance", people: "People", digital: "Digital systems" };
let weakest = [];

healthForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const data = new FormData(healthForm);
  const missing = Object.keys(areas).find((key) => !data.has(key));
  document.getElementById("health-error").textContent = missing ? "Answer all five questions to see your score." : "";
  if (missing) return healthForm.elements[missing][0].focus();

  const scores = Object.keys(areas).map((key) => [areas[key], Number(data.get(key))]);
  const total = scores.reduce((sum, [, v]) => sum + v, 0);
  const low = Math.min(...scores.map(([, v]) => v));
  weakest = low === 2 ? [] : scores.filter(([, v]) => v === low).map(([name]) => name);
  document.getElementById("health-score").textContent = total * 10 + " / 100";
  document.getElementById("health-summary").textContent = weakest.length
    ? "Start with: " + weakest.join(", ") + "."
    : "No weak spots in these five areas. Let's talk about your next stage of growth.";
  healthResult.hidden = false;
  healthResult.focus();
});

// A changed answer makes the old score wrong, so hide it.
healthForm.addEventListener("change", () => { healthResult.hidden = true; });

document.getElementById("health-cta").addEventListener("click", () => {
  const message = document.getElementById("message");
  if (!message.value.trim() && weakest.length) message.value = "I took the health check and would like help with: " + weakest.join(", ") + ".";
});

}

// Services dropdown
const drop = document.querySelector(".drop > button");
const setDrop = (open) => drop.setAttribute("aria-expanded", String(open));
drop.addEventListener("click", () => setDrop(drop.getAttribute("aria-expanded") !== "true"));
document.addEventListener("click", (e) => { if (!e.target.closest(".drop > button")) setDrop(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setDrop(false); });
document.querySelectorAll("[data-tab]").forEach((a) => a.addEventListener("click", () => document.getElementById(a.dataset.tab)?.click()));

// Tabs (services and frameworks)
document.querySelectorAll('[role="tablist"]').forEach((list) => {
  const all = [...list.children];
  const select = (tab) => all.forEach((t) => {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
  });
  const step = (d) => {
    const next = all[(all.findIndex((t) => t.tabIndex === 0) + d + all.length) % all.length];
    select(next);
    list.scrollTo({ left: next.offsetLeft - list.offsetLeft - 20, behavior: "smooth" });
    return next;
  };
  list.addEventListener("click", (e) => { const t = e.target.closest('[role="tab"]'); if (t) select(t); });
  list.addEventListener("keydown", (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); step(d).focus(); }
  });
  list.parentElement.querySelectorAll(":scope > [data-step]").forEach((b) => b.addEventListener("click", () => step(Number(b.dataset.step))));
});

// Visitors who ask for less motion get still content.
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Counters run only once real numbers are set in data-count.
const counters = new IntersectionObserver((entries) => entries.forEach(({ isIntersecting, target }) => {
  if (!isIntersecting) return;
  counters.unobserve(target);
  const end = Number(target.dataset.count);
  if (!end || still) { if (end) target.textContent = end.toLocaleString("en-IN") + "+"; return; }
  const start = performance.now();
  const tick = (now) => {
    const p = Math.min((now - start) / 1400, 1);
    target.textContent = Math.round(end * p).toLocaleString("en-IN") + "+";
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}));
document.querySelectorAll("[data-count]").forEach((c) => counters.observe(c));

// Capabilities gallery: hovering, focusing or clicking a thumbnail slides to that capability.
const gallery = document.querySelector(".gallery");
if (gallery) {
  const thumbs = [...gallery.querySelectorAll(".cap-thumbs button")];
  const groups = [".cap-info > div", ".cap-track img", ".cap-names span"].map((q) => [...gallery.querySelectorAll(q)]);
  const show = (i) => {
    gallery.style.setProperty("--i", i);
    thumbs.forEach((t, n) => t.setAttribute("aria-pressed", String(n === i)));
    groups.forEach((g) => g.forEach((el, n) => el.classList.toggle("on", n === i)));
  };
  thumbs.forEach((t, i) => ["mouseenter", "focus", "click"].forEach((type) => t.addEventListener(type, () => show(i))));
}

// Testimonials: the row glides and can be dragged or swiped at any time.
const voices = document.querySelector(".voices");
if (voices) {
  let last = 0;

  // Shuffle the quotes on every visit and share them between the rows, so no quote is in both.
  const strips = [...voices.querySelectorAll(".voices-strip")];
  const quotes = strips.flatMap((strip) => [...strip.querySelectorAll("li")]);
  for (let i = quotes.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    [quotes[i], quotes[k]] = [quotes[k], quotes[i]];
  }
  const size = quotes.length / strips.length;

  // Deal every quote to its row before any row is measured.
  strips.forEach((strip, row) => quotes.slice(row * size, (row + 1) * size).forEach((li, i) => {
    li.className = "tone-" + ((i + row) % 3);
    strip.querySelector("ul").append(li);
  }));

  // Each row glides its own way; the second one runs in reverse.
  const rows = strips.map((strip, row) => {
    const list = strip.querySelector("ul");
    const set = quotes.slice(row * size, (row + 1) * size);
    const cards = list.children;
    const direction = strip.classList.contains("reverse") ? -1 : 1;
    const step = () => cards[1].offsetLeft - cards[0].offsetLeft;
    const loop = () => step() * size; // width of one full set
    const wrap = (x) => ((x % loop()) + loop()) % loop();
    let hover = false, touching = false, drag = null, holdUntil = 0, pos = 0;
    // Add hidden copies until the row can loop without a gap on this screen width.
    const fill = () => {
      while (strip.clientWidth && strip.scrollWidth < loop() + strip.clientWidth + step()) {
        set.forEach((li) => {
          const copy = li.cloneNode(true);
          copy.classList.add("copy");
          copy.setAttribute("aria-hidden", "true");
          list.append(copy);
        });
      }
    };
    fill();
    addEventListener("resize", fill);

    strip.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") hover = true; });
    strip.addEventListener("pointerleave", () => { hover = false; });
    strip.addEventListener("touchstart", () => { touching = true; }, { passive: true });
    ["touchend", "touchcancel"].forEach((t) => strip.addEventListener(t, () => { touching = false; holdUntil = performance.now() + 1500; }));

    // Mouse and pen drag. Touch screens use the browser's own swipe.
    strip.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      e.preventDefault();
      drag = { x: e.clientX, left: strip.scrollLeft };
      strip.setPointerCapture(e.pointerId);
      strip.classList.add("dragging");
    });
    strip.addEventListener("pointermove", (e) => { if (drag) strip.scrollLeft = wrap(drag.left - (e.clientX - drag.x)); });
    const release = (e) => {
      if (!drag) return;
      const moved = e.clientX - drag.x;
      const at = strip.scrollLeft / step();
      const index = moved < -30 ? Math.ceil(at) : moved > 30 ? Math.floor(at) : Math.round(at);
      drag = null;
      holdUntil = performance.now() + 1500;
      strip.classList.remove("dragging");
      strip.scrollTo({ left: index * step(), behavior: still ? "auto" : "smooth" });
    };
    strip.addEventListener("pointerup", release);
    strip.addEventListener("pointercancel", release);

    return (now, dt) => {
      if (Math.abs(strip.scrollLeft - pos) > 2) pos = strip.scrollLeft; // the visitor moved it
      if (!still && !hover && !touching && !drag && !strip.matches(":focus-visible") && now > holdUntil) {
        pos = wrap(pos + direction * dt * 0.035);
        strip.scrollLeft = pos;
      }
    };
  });

  // Only animate while the section is on screen.
  let running = false;
  const frame = (now) => {
    if (!running) return;
    const dt = Math.min(now - last, 50);
    last = now;
    rows.forEach((move) => move(now, dt));
    requestAnimationFrame(frame);
  };
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting === running) return;
    running = entry.isIntersecting;
    if (running) requestAnimationFrame((now) => { last = now; frame(now); });
  }).observe(voices);
}

// Hero: the grainy shape scatters into particles that pull back together (on load, hover and click).
const heroBlob = document.querySelector(".hero-blob");
if (heroBlob && !still) {
  const svg = heroBlob.querySelector(".blob");
  const shape = new Path2D(svg.querySelector("path").getAttribute("d"));
  const canvas = document.createElement("canvas");
  canvas.className = "burst";
  canvas.setAttribute("aria-hidden", "true");
  svg.after(canvas);
  const ctx = canvas.getContext("2d");
  const colors = ["#daeded", "#a5d4c1", "#6fb893", "#47966c", "#2b7f54"];

  // Fine particles placed at random inside the shape, each with its own direction, distance and timing.
  const dots = [];
  while (dots.length < 3200) {
    const x = Math.random() * 860, y = Math.random() * 660;
    if (!ctx.isPointInPath(shape, x, y)) continue;
    const angle = Math.random() * Math.PI * 2;
    dots.push({ x, y, tone: Math.min(Math.floor((y / 660) * 4 + Math.random()), 4), dx: Math.cos(angle), dy: Math.sin(angle),
      reach: 40 + Math.random() ** 2 * 480, curl: (Math.random() - 0.5) * 160, size: 0.6 + Math.random() ** 2 * 2.4, delay: Math.random() * 0.12 });
  }
  // Every seventh particle is a node; nodes that are close to each other get joined by a line.
  const nodes = dots.filter((_, i) => i % 7 === 0);
  const ease = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);

  let playing = false;
  const play = () => {
    if (playing) return;
    const box = heroBlob.getBoundingClientRect();
    const area = svg.getBoundingClientRect();
    if (box.bottom <= 0 || !area.width) return;
    playing = true;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = box.width * ratio;
    canvas.height = box.height * ratio;
    const scale = Math.min(area.width / 860, area.height / 660);
    const left = area.left - box.left + (area.width - 860 * scale) / 2;
    const top = area.top - box.top + (area.height - 660 * scale) / 2;
    const start = performance.now();
    const draw = (now) => {
      const t = Math.min((now - start) / 3200, 1);
      const back = Math.min(Math.max((t - 0.85) / 0.15, 0), 1);
      svg.style.opacity = t < 0.1 ? 1 - t / 0.1 : back;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, box.width, box.height);
      ctx.globalAlpha = (1 - back) * Math.min(t / 0.06, 1);
      colors.forEach((color, tone) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        dots.forEach((d) => {
          if (d.tone !== tone) return;
          // Scatter quickly, hang for a moment, then drift home along a curve.
          const u = Math.max(t - d.delay, 0);
          const spread = u < 0.35 ? 1 - (1 - u / 0.35) ** 3 : 1 - ease(Math.min((u - 0.35) / 0.5, 1));
          const curl = Math.sin(spread * Math.PI) * d.curl;
          const x = left + (d.x + d.dx * d.reach * spread - d.dy * curl) * scale;
          const y = top + (d.y + d.dy * d.reach * spread + d.dx * curl) * scale;
          d.px = x;
          d.py = y;
          d.spread = spread;
          ctx.moveTo(x + d.size, y);
          ctx.arc(x, y, d.size, 0, Math.PI * 2);
        });
        ctx.fill();
      });
      // Lines appear as the shape opens up and fade away as it reassembles.
      const link = Math.max(46, 80 * scale);
      const strength = (1 - back) * Math.min(t / 0.06, 1) * Math.min(nodes[0].spread * 2.5, 1);
      if (strength > 0.01) {
        const paths = [new Path2D(), new Path2D(), new Path2D()]; // faint, medium, strong
        for (let i = 0; i < nodes.length; i++) {
          const a = nodes[i];
          for (let k = i + 1; k < nodes.length; k++) {
            const b = nodes[k];
            const dx = a.px - b.px, dy = a.py - b.py;
            if (dx > link || dx < -link || dy > link || dy < -link) continue;
            const near = 1 - Math.hypot(dx, dy) / link;
            if (near <= 0) continue;
            const path = paths[Math.min(Math.floor(near * 3), 2)];
            path.moveTo(a.px, a.py);
            path.lineTo(b.px, b.py);
          }
        }
        ctx.strokeStyle = "#8fd0b0";
        ctx.lineWidth = 0.8;
        paths.forEach((path, i) => { ctx.globalAlpha = strength * [0.18, 0.34, 0.55][i]; ctx.stroke(path); });
        ctx.globalAlpha = strength;
        ctx.fillStyle = "#daeded";
        ctx.beginPath();
        nodes.forEach((n) => { ctx.moveTo(n.px + 2.4, n.py); ctx.arc(n.px, n.py, 2.4, 0, Math.PI * 2); });
        ctx.fill();
      }
      if (t < 1) return requestAnimationFrame(draw);
      ctx.clearRect(0, 0, box.width, box.height);
      svg.style.opacity = "";
      playing = false;
    };
    requestAnimationFrame(draw);
  };
  heroBlob.addEventListener("click", (e) => { if (!e.target.closest("a")) play(); });
  // Also play when a mouse moves onto the shape itself. The headline sits above it, so test the point against the path.
  let over = false;
  heroBlob.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const area = svg.getBoundingClientRect();
    const scale = Math.min(area.width / 860, area.height / 660);
    const x = (e.clientX - area.left - (area.width - 860 * scale) / 2) / scale;
    const y = (e.clientY - area.top - (area.height - 660 * scale) / 2) / scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0); // hit test in the path's own units
    const inside = ctx.isPointInPath(shape, x, y);
    if (inside && !over) play();
    over = inside;
  });
  heroBlob.addEventListener("pointerleave", () => { over = false; });
  setTimeout(play, 600);
}

// Hero background: a slowly folding green gradient broken into fine stipple.
const stippleHero = document.querySelector(".hero-blob");
if (stippleHero) {
  const canvas = document.createElement("canvas");
  canvas.className = "stipple";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl", { antialias: false, powerPreference: "low-power" });
  if (gl) {
    const vertex = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";
    const fragment = `
      precision highp float;
      uniform vec2 size;
      uniform float time;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float soft(vec2 p) { return noise(p) * 0.65 + noise(p * 2.1 + 7.3) * 0.35; }
      // Evenly spread grain (interleaved gradient noise).
      float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        vec2 uv = gl_FragCoord.xy / size;
        vec2 p = uv * vec2(size.x / size.y, 1.0) * 1.5;
        float t = time * 0.045;
        // Warp the field with itself so the colours fold over one another.
        vec2 q = vec2(soft(p + t), soft(p + vec2(5.2, 1.3) - t));
        vec2 r = vec2(soft(p + 2.2 * q + vec2(1.7, 9.2) + t * 1.3), soft(p + 2.2 * q + vec2(8.3, 2.8) - t));
        float n = grain(gl_FragCoord.xy) - 0.5;
        // Jitter the lookup so colour edges break into dots.
        float v = soft(p + 2.0 * r) + n * 0.11;
        vec3 color = vec3(0.039, 0.141, 0.102);                                        // deep green
        color = mix(color, vec3(0.082, 0.302, 0.196), smoothstep(0.22, 0.48, v));      // forest
        color = mix(color, vec3(0.122, 0.455, 0.278), smoothstep(0.46, 0.66, v));      // green
        color = mix(color, vec3(0.035, 0.345, 0.365), smoothstep(0.45, 0.8, q.y + n * 0.14) * 0.7); // teal
        color = mix(color, vec3(0.373, 0.682, 0.525), smoothstep(0.58, 0.84, r.x + n * 0.14) * 0.8); // mint
        color = mix(color, vec3(0.62, 0.52, 0.27), smoothstep(0.62, 0.9, r.y + n * 0.14) * (1.0 - uv.y) * 0.55); // gold
        gl_FragColor = vec4(color + n * 0.09, 1.0);
      }`;
    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].forEach(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    // If the browser cannot run it, the plain green background stays.
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, "p");
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const size = gl.getUniformLocation(program, "size");
      const time = gl.getUniformLocation(program, "time");
      stippleHero.prepend(canvas);

      let visible = true, running = false, last = 0, seconds = 40;
      const draw = () => { gl.uniform1f(time, seconds); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      const resize = () => {
        const ratio = Math.min(devicePixelRatio || 1, 1.5);
        canvas.width = Math.round(stippleHero.clientWidth * ratio);
        canvas.height = Math.round(stippleHero.clientHeight * ratio);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(size, canvas.width, canvas.height);
        draw();
      };
      // 30 frames a second is plenty for slow movement, and nothing runs off screen.
      const frame = (now) => {
        if (!visible) { running = false; return; }
        if (now - last > 33) {
          seconds += Math.min(now - last, 100) / 1000;
          last = now;
          draw();
        }
        requestAnimationFrame(frame);
      };
      const start = () => {
        if (running || still) return;
        running = true;
        requestAnimationFrame(frame);
      };
      new ResizeObserver(resize).observe(stippleHero);
      new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) start(); }).observe(stippleHero);
      start();
    }
  }
}
