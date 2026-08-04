export function initializeTheme(): void {
  const root = document.documentElement;
  const button = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  button?.addEventListener('click', () => {
    const theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = theme;
    localStorage.setItem('mediapolish-theme', theme);
    button.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`);
    button.textContent = theme === 'dark' ? '☼' : '☾';
  });
}

export function setBackendStatus(text: string, active = false): void {
  document.querySelectorAll<HTMLElement>('[data-backend-status]').forEach((element) => {
    element.replaceChildren();
    const dot = document.createElement('span');
    dot.className = `status-dot${active ? ' active' : ''}`;
    element.append(dot, document.createTextNode(text));
  });
}
