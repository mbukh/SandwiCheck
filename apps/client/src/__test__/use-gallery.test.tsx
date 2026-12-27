import { act, renderHook, waitFor } from '@testing-library/react';
import useGallery, { type GallerySource } from '@/hooks/use-gallery';
import { queryClient, refreshSandwichLists } from '@/services/trpc';
import { type Answer, data, refusal, stubServer, WithQueries } from './fakeServer';

let answers: Record<string, Answer>;

const latest: GallerySource = { diets: [], sortBy: 'createdAt' };
const best: GallerySource = { diets: [], sortBy: 'votesCount' };

const renderGallery = (
  first: GallerySource | null,
): { gallery: () => ReturnType<typeof useGallery>; show: (source: GallerySource | null) => void } => {
  const { result, rerender } = renderHook(useGallery, { initialProps: first, wrapper: WithQueries });
  return { gallery: () => result.current, show: rerender };
};
const getNames = ({ gallerySandwiches }: ReturnType<typeof useGallery>): string[] =>
  gallerySandwiches.map(({ name }) => name);

beforeEach(() => {
  queryClient.clear();
  answers = {};
  stubServer(() => answers);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useGallery', () => {
  it('says what went wrong, and loads again on demand', async () => {
    answers['/sandwiches.list'] = () => refusal(500, 'Server is down');
    const { gallery } = renderGallery(latest);
    await waitFor(() => expect(gallery().galleryError).toBe('Server is down'));
    expect(gallery().isGalleryLoading).toBe(false);

    answers['/sandwiches.list'] = () => data([{ id: '1', name: 'Club' }]);
    act(() => gallery().reloadGallery());

    await waitFor(() => expect(getNames(gallery())).toEqual(['Club']));
    expect(gallery().galleryError).toBeNull();
  });

  it('says so when there is no connection', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    const { gallery } = renderGallery(latest);

    await waitFor(() => expect(gallery().galleryError).toMatch(/^No connection to the server/));
  });

  it('does not show a slow answer for a gallery that was left', async () => {
    let answerLatest!: (response: Response) => void;
    answers['/sandwiches.list'] = (_url, input) =>
      (input as { sortBy: string }).sortBy === 'votesCount'
        ? data([{ id: '2', name: 'Best' }])
        : new Promise<Response>((resolve) => (answerLatest = resolve));
    const { gallery, show } = renderGallery(latest);
    await waitFor(() => expect(answerLatest).toBeDefined());
    show(best);
    await waitFor(() => expect(getNames(gallery())).toEqual(['Best']));

    await act(async () => answerLatest(data([{ id: '1', name: 'Latest' }])));

    expect(getNames(gallery())).toEqual(['Best']);
  });

  it('asks nothing until it knows what to show', () => {
    const { gallery } = renderGallery(null);

    expect(gallery().isGalleryLoading).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('remembers a gallery for a while, until a sandwich is saved or voted for', async () => {
    let names = ['Old'];
    answers['/sandwiches.list'] = () => data(names.map((name) => ({ id: name, name })));
    const { gallery, show } = renderGallery(latest);
    await waitFor(() => expect(getNames(gallery())).toEqual(['Old']));
    names = ['New', 'Old'];
    show(null);
    show(latest);
    expect(getNames(gallery())).toEqual(['Old']);
    expect(fetch).toHaveBeenCalledTimes(1);

    show(null);
    refreshSandwichLists();
    show(latest);

    await waitFor(() => expect(getNames(gallery())).toEqual(['New', 'Old']));
  });

  it('puts the newest sandwich of the own menu first, and leaves out bare ids', async () => {
    answers['/users.byId'] = () =>
      data({
        sandwiches: [
          'an id',
          { id: '1', name: 'First', createdAt: '2026-01-01' },
          { id: '2', name: 'Second', createdAt: '2026-02-01' },
        ],
      });
    const { gallery, show } = renderGallery({ userId: 'u1', isNewestFirst: true });
    await waitFor(() => expect(getNames(gallery())).toEqual(['Second', 'First']));

    show({ userId: 'u1' });
    expect(getNames(gallery())).toEqual(['First', 'Second']);
  });
});
