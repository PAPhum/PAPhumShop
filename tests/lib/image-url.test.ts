import { describe, it, expect } from 'vitest';
import { toThumbnailUrl, isOptimizableImageUrl } from '../../src/lib/image-url';

const R2 = 'https://pub-a4f6e5ad0c7d4b4195b80612e4e42779.r2.dev';

describe('toThumbnailUrl', () => {
  it('points a portfolio WebP at its sibling thumbnail file', () => {
    expect(toThumbnailUrl(`${R2}/portfolio/2026/12/abc123.webp`)).toBe(
      `${R2}/portfolio/2026/12/abc123_thumb.webp`
    );
  });

  it('handles account images the same way', () => {
    expect(toThumbnailUrl(`${R2}/accounts/2026/12/def456.webp`)).toBe(
      `${R2}/accounts/2026/12/def456_thumb.webp`
    );
  });

  it('returns null for non-WebP sources so callers fall back to the original', () => {
    expect(toThumbnailUrl(`${R2}/portfolio/2026/12/abc123.png`)).toBeNull();
    expect(toThumbnailUrl(`${R2}/portfolio/2026/12/abc123.jpg`)).toBeNull();
  });

  it('returns null for empty or foreign URLs', () => {
    expect(toThumbnailUrl(null)).toBeNull();
    expect(toThumbnailUrl(undefined)).toBeNull();
    expect(toThumbnailUrl('')).toBeNull();
    expect(toThumbnailUrl('https://example.com/portfolio/2026/12/abc.webp')).toBeNull();
  });

  it('returns null for local asset paths that have no thumbnail sibling', () => {
    expect(toThumbnailUrl('/images/logo.webp')).toBeNull();
  });

  it('keeps the query string after the thumbnail name', () => {
    expect(toThumbnailUrl(`${R2}/portfolio/2026/12/abc.webp?v=2`)).toBe(
      `${R2}/portfolio/2026/12/abc_thumb.webp?v=2`
    );
  });
});

describe('isOptimizableImageUrl', () => {
  it('accepts the trusted R2 host and local paths only', () => {
    expect(isOptimizableImageUrl(`${R2}/portfolio/a.webp`)).toBe(true);
    expect(isOptimizableImageUrl('/images/local.webp')).toBe(true);
    expect(isOptimizableImageUrl('https://example.com/a.webp')).toBe(false);
    expect(isOptimizableImageUrl(null)).toBe(false);
  });

  it('rejects protocol-relative URLs that would leave the site', () => {
    expect(isOptimizableImageUrl('//evil.example/a.webp')).toBe(false);
  });
});

describe('toThumbnailUrl edge cases', () => {
  it('still finds the thumbnail when the URL carries a fragment', () => {
    expect(toThumbnailUrl(`${R2}/portfolio/2026/12/abc.webp#top`)).toBe(
      `${R2}/portfolio/2026/12/abc_thumb.webp#top`
    );
  });

  it('does not rewrite a name that merely contains .webp in the middle', () => {
    expect(toThumbnailUrl(`${R2}/portfolio/2026/12/abc.webp.backup.png`)).toBeNull();
  });
});
