// Fixture page behaviour. Lets the harness see whether page handlers still work
// (for example after a tool rewrites DOM) and whether clicks leaked through to the page.
window.__fixture = { counterClicks: 0, linkClicks: 0, submits: 0 };

document.getElementById("counter-btn").addEventListener("click", () => {
  window.__fixture.counterClicks++;
  document.getElementById("counter-val").textContent = String(window.__fixture.counterClicks);
});

document.querySelectorAll("a").forEach((a) => {
  a.addEventListener("click", () => { window.__fixture.linkClicks++; });
});

document.getElementById("contact-form").addEventListener("submit", (e) => {
  e.preventDefault();
  window.__fixture.submits++;
});
