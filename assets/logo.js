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
