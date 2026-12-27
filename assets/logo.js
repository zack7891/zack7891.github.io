/* Tie-dye logo: colors swirl in on hover or keyboard focus, or when a finger swipes across it. */
(function () {
  "use strict";
  const logo = document.querySelector(".brand, .zb-brand");
  if (!logo) return;
  const dye = new URL("tiedye.webp", document.currentScript.src).href;
  const style = document.createElement("style");
  style.textContent = `
    .dye{position:relative;border-radius:50%;-webkit-tap-highlight-color:transparent}
    .dye::before{content:"";position:absolute;inset:0;border-radius:50%;background:url("${dye}") center/cover;opacity:0;transform:rotate(-200deg) scale(.4);transition:opacity .45s,transform .9s cubic-bezier(.2,.8,.2,1)}
    .dye svg{position:relative;display:block}
    .dye circle{transition:fill-opacity .45s}
    .dye.on::before{opacity:1;transform:none}
    .dye.on circle{fill-opacity:0}
    .dye.on svg{filter:drop-shadow(0 0 1.5px rgba(12,21,18,.75))}
    @media(prefers-reduced-motion:no-preference){.dye.on::before{animation:dye 9s .9s linear infinite}@keyframes dye{to{transform:rotate(360deg)}}}
    @media(prefers-reduced-motion:reduce){.dye::before{transform:none;transition:none}}`;
  document.head.appendChild(style);
  logo.classList.add("dye");
  new Image().src = dye; // ready before the first hover

  const on = () => logo.classList.add("on"), off = () => logo.classList.remove("on");
  logo.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") on(); });
  logo.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") off(); });
  logo.addEventListener("focus", () => { if (logo.matches(":focus-visible")) on(); });
  logo.addEventListener("blur", off);

  // Touch: any swipe that starts on the logo or passes over it, then fade back after a few seconds
  let timer;
  document.addEventListener("touchmove", (e) => {
    const box = logo.getBoundingClientRect(), t = e.touches[0], near = 10;
    if (t.clientX < box.left - near || t.clientX > box.right + near || t.clientY < box.top - near || t.clientY > box.bottom + near) return;
    on(); clearTimeout(timer); timer = setTimeout(off, 4000);
  }, { passive: true });
})();

/* Buttons: a soft spot of shade follows the mouse or finger. It uses the button's own text color,
   so it darkens light buttons and lightens dark ones. Disabled buttons are left alone. */
(function () {
  "use strict";
  const BUTTONS = "button, .cta, .pill, .float, .links a, .pick-foot a, #nav a, .zb-nav a, .zb-code, .zb-foot a, [role=tab], input[type=submit], a[style*='border-radius:99px']";
  if (!window.CSS || !CSS.supports("color", "color-mix(in srgb, red 50%, transparent)")) return;
  try { CSS.registerProperty({ name: "--shade", syntax: "<number>", inherits: false, initialValue: "0" }); } catch (e) { /* already registered */ }
  const style = document.createElement("style");
  const tint = (part) => `color-mix(in srgb,currentColor calc(var(--shade)*${part}%),transparent)`;
  style.textContent = `.tracked.tracked.tracked.tracked{background-image:radial-gradient(circle var(--tr) at var(--tx) var(--ty),${tint(100)} 0,${tint(72)} 38%,transparent 100%)!important;background-repeat:no-repeat!important}`;
  document.head.appendChild(style);

  let now = null, timer;
  function fade(el, to, ms) {
    const from = getComputedStyle(el).getPropertyValue("--shade") || 0;
    if (el.shading) el.shading.cancel();
    el.style.setProperty("--shade", to);
    el.shading = el.animate([{ "--shade": from }, { "--shade": to }], ms);
    return el.shading;
  }
  function leave() {
    if (!now) return;
    const el = now; now = null;
    fade(el, 0, 350).onfinish = () => { if (el !== now) el.classList.remove("tracked"); };
  }
  function track(target, x, y) {
    const el = target && target.closest ? target.closest(BUTTONS) : null;
    if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") { leave(); return; }
    const box = el.getBoundingClientRect();
    el.style.setProperty("--tx", x - box.left + "px");
    el.style.setProperty("--ty", y - box.top + "px");
    if (el === now) return;
    leave(); now = el;
    el.style.setProperty("--tr", Math.max(34, Math.min(95, box.width * 0.5)) + "px");
    el.classList.add("tracked");
    fade(el, 0.3, 180);
  }
  document.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") track(e.target, e.clientX, e.clientY); }, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);
  const touch = (e) => {
    const t = e.touches[0];
    clearTimeout(timer); track(document.elementFromPoint(t.clientX, t.clientY), t.clientX, t.clientY);
  };
  document.addEventListener("touchstart", touch, { passive: true });
  document.addEventListener("touchmove", touch, { passive: true });
  ["touchend", "touchcancel"].forEach((n) => document.addEventListener(n, () => { clearTimeout(timer); timer = setTimeout(leave, 350); }, { passive: true }));
})();
