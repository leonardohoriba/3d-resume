import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Parse the source index.html as data (no scripts run), the way a browser sees it before JS.
const html = readFileSync(resolve(import.meta.dirname, '../../index.html'), 'utf8');
const doc = new DOMParser().parseFromString(html, 'text/html');

describe('index.html static shell', () => {
  it('ships the hero as real DOM, so it paints before any script', () => {
    const headings = doc.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent?.trim()).toBe("hi, i'm leo");
    expect(doc.querySelector('.hero__headline')?.textContent?.trim()).toBe(
      'software engineer - portfolio',
    );
    expect(doc.querySelector('.hero__subline')).toBeNull();
  });

  it('has the mount points that later phases rely on', () => {
    expect(doc.querySelector('canvas.scene')).not.toBeNull();
    expect(doc.getElementById('loader')).not.toBeNull();
    expect(doc.getElementById('os-root')).not.toBeNull();
    expect(doc.getElementById('open-computer')?.textContent?.trim()).toBe('Open computer');
  });

  it('ships the loader hidden, with a progress bar and a status region for the room', () => {
    const loader = doc.getElementById('loader');
    expect(loader?.hasAttribute('hidden')).toBe(true);
    const bar = loader?.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute('aria-label')).toBe('Loading the room');
    expect(bar?.getAttribute('aria-valuemax')).toBe('100');
    expect(doc.getElementById('room-status')?.getAttribute('role')).toBe('status');
  });

  it('ships the room poster lazy, with a portrait still, for when the room cannot run', () => {
    const picture = doc.querySelector('picture.poster');
    expect(picture?.getAttribute('aria-hidden')).toBe('true');
    const img = picture?.querySelector('img');
    // Lazy and hidden by CSS until `data-room="unavailable"`: a normal visit never downloads it.
    expect(img?.getAttribute('loading')).toBe('lazy');
    expect(img?.getAttribute('src')).toBe('/poster.webp');
    expect(img?.getAttribute('alt')).toBe('');
    const portrait = picture?.querySelector('source');
    expect(portrait?.getAttribute('media')).toBe('(orientation: portrait)');
    expect(portrait?.getAttribute('srcset')).toBe('/poster-portrait.webp');
  });

  it('lets the on-screen keyboard resize the page, so the desktop stays above it', () => {
    const viewport = doc.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
    expect(viewport).toContain('interactive-widget=resizes-content');
    expect(viewport).toContain('viewport-fit=cover');
    // Pinch zoom stays available.
    expect(viewport).not.toMatch(/user-scalable|maximum-scale/);
  });

  it('declares the basic document metadata', () => {
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.title).toContain('Leonardo Horiba');
    expect(doc.querySelector('meta[name="description"]')?.getAttribute('content')).toBeTruthy();
    expect(doc.querySelector('meta[name="viewport"]')).not.toBeNull();
    expect(doc.querySelectorAll('meta[name="theme-color"]').length).toBeGreaterThan(0);
  });
});
