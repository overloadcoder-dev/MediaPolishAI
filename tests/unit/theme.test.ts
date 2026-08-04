import { beforeEach, describe, expect, it } from 'vitest';
import { initializeTheme } from '../../src/components/site-chrome';

describe('theme preference', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.dataset.theme = 'dark';
    document.body.innerHTML = '<button data-theme-toggle></button>';
  });
  it('stores a non-sensitive light preference', () => {
    initializeTheme();
    document.querySelector<HTMLButtonElement>('button')!.click();
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('mediapolish-theme')).toBe('light');
  });
});
