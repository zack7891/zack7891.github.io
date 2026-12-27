/* Adds two switches to a notebook export: show or hide the code, and show or hide
   package start-up messages (hidden at first; nothing is removed from the page). */
(function () {
  "use strict";
  const root = document.body, main = document.querySelector("body>main, body>.main-container");
  if (!main) return;
  const NOISE = /^(Warning: package|Loading required package|Attaching package|The following objects? (is|are) masked|(──|--) (Attaching|Conflicts)|(√|v|✔) (ggplot2|tibble|dplyr)|Google's Terms of Service|Please cite ggmap|Source : https:\/\/maps|New names:|Registered S3 method|package .{1,40} was built under|Replacing old key|Amelia II)/;
  const first = (el) => el.textContent.replace(/\u001b?\[\d+m/g, "").replace(/^[\s#]+/, "");
  const code = main.querySelectorAll("pre.r, .jp-Cell-inputWrapper");
  const outputs = [...main.querySelectorAll("pre:not(.r), .jp-OutputArea-child")].filter((p) => NOISE.test(first(p)));
  code.forEach((c) => c.classList.add("nb-code"));
  outputs.forEach((p) => p.classList.add("nb-setup"));
  const bar = document.createElement("div");
  bar.className = "nb-tools";
  function add(cls, hide, show, on) {
    const b = document.createElement("button");
    b.type = "button";
    const paint = () => { b.textContent = root.classList.contains(cls) ? show : hide; };
    if (on) root.classList.add(cls);
    b.addEventListener("click", () => { root.classList.toggle(cls); paint(); });
    paint(); bar.appendChild(b);
  }
  if (code.length) add("nb-hide-code", "Hide code", "Show code", !!window.NB_HIDE_CODE);
  if (outputs.length) add("nb-hide-setup", "Hide setup messages", "Show setup messages", true);
  if (bar.children.length) main.before(bar);
})();
