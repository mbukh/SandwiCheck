import { buildWhatsAppShareUrl, copyToClipboard } from '@/utils/share-utils';

describe('buildWhatsAppShareUrl', () => {
  it('carries the text and the whole link, port and query included', () => {
    const link = 'http://localhost:5173/sandwich/1?from=a&b=c#top';

    const shareUrl = new URL(buildWhatsAppShareUrl('Yummy & fresh!', link));

    expect(shareUrl.origin + shareUrl.pathname).toBe('https://wa.me/');
    expect(shareUrl.searchParams.get('text')).toBe(`Yummy & fresh! ${link}`);
  });
});

describe('copyToClipboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('copies the text as it is', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(copyToClipboard('http://localhost/signup/parent/1')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('http://localhost/signup/parent/1');
  });

  it('reports a refused copy', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });

    await expect(copyToClipboard('text')).resolves.toBe(false);
  });
});
