// The site's light or dark theme (style.css, :root[data-theme]): the one picked with the header's button, kept in this
// browser, else the system's setting, followed as it changes. A plain script in <head>, so the page never paints in the other theme.
{ // a block, so nothing here is a global of the page
const system = matchMedia('(prefers-color-scheme: light)');
const picked = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
const current = () => picked() || (system.matches ? 'light' : 'dark');

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]').content = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#FFFFFF' : '#0B0F17';
  const button = document.getElementById('theme');
  if (!button) return;
  // Named for what it does: the theme it switches to.
  const next = theme === 'light' ? 'Dark' : 'Light';
  button.title = `${next} theme`;
  button.querySelector('.icon').textContent = theme === 'light' ? 'dark_mode' : 'light_mode';
  button.querySelector('.lbl').textContent = `${next} theme`;
}

applyTheme(current());
system.addEventListener('change', () => { if (!picked()) applyTheme(current()); });
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(current());
  document.getElementById('theme').onclick = () => {
    const theme = current() === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('theme', theme); } catch { /* this visit only */ }
    applyTheme(theme);
  };
});
}
