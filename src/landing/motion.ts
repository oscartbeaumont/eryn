/**
 * The landing page's motion wiring. The animations themselves are CSS (see
 * the motion section of `styles.css`); these scripts only decide when they
 * run.
 *
 * `motionHeadScript` runs before the body paints and marks the document as
 * scripted, which is what lets content below the fold start hidden. Without
 * it, or without `IntersectionObserver`, everything is simply shown.
 *
 * `motionScript` runs at the end of the body. It reveals each
 * `[data-reveal]` once it scrolls into view, pauses the hero loop while the
 * hero is off screen, and wires the hero loop's pause button. The scan is
 * delegated and new nodes are picked up as they appear, so a client render
 * that replaces the server's markup (as dev's hot reload does) still works.
 */

export function motionHeadScript(): string {
	return `if ("IntersectionObserver" in window) document.documentElement.classList.add("js");`;
}

export function motionScript(): string {
	return `(function () {
  if (!("IntersectionObserver" in window)) return;
  var seen = new WeakSet();
  var reveal = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-in");
      reveal.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px -12% 0px" });
  var screen = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) { entry.target.toggleAttribute("data-offscreen", !entry.isIntersecting); });
  });
  function scan() {
    document.querySelectorAll("[data-reveal]:not(.is-in)").forEach(function (element) {
      if (seen.has(element)) return;
      seen.add(element);
      reveal.observe(element);
    });
    document.querySelectorAll("[data-flow]").forEach(function (element) {
      if (seen.has(element)) return;
      seen.add(element);
      screen.observe(element);
    });
  }
  scan();
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("click", function (event) {
    var button = event.target instanceof Element && event.target.closest("[data-flow-toggle]");
    if (!button) return;
    var flow = button.closest(".flow");
    if (!flow) return;
    var paused = flow.toggleAttribute("data-paused");
    button.setAttribute("aria-label", paused ? "Play animation" : "Pause animation");
  });
})();`;
}
