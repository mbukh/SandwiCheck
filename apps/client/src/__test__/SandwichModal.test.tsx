import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SandwichModal from '@/components/Sandwich/SandwichModal';
import { queryClient } from '@/services/trpc';
import type { Sandwich } from '@/types/domain';
import { data, refusal, stubServer, WithQueries } from './fakeServer';

const useParamsMock = vi.fn();
const useSearchMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  useParams: () => useParamsMock(),
  useSearch: () => useSearchMock(),
}));

vi.mock('@/context/IngredientsGlobalContext', () => ({
  useIngredientsGlobalContext: () => ({ areIngredientsReady: true }),
}));

// Isolate the modal: a passthrough Modal renders its children only once it is no longer loading.
vi.mock('@/components/Modal/Modal', () => ({
  default: ({ children, isModalLoading }: { children: React.ReactNode; isModalLoading?: boolean }) =>
    isModalLoading ? <div>loading</div> : <div>{children}</div>,
}));

// Stub the card so the test can assert on exactly the sandwich name it was handed.
vi.mock('@/components/Sandwich/Card/SandwichCard', () => ({
  default: ({ sandwich }: { sandwich: Sandwich }) => <div>card:{sandwich.name}</div>,
}));

const getSandwich = vi.fn();

describe('SandwichModal', () => {
  beforeEach(() => {
    useParamsMock.mockReturnValue({ sandwichId: 'shared-1' });
    useSearchMock.mockReturnValue({});
    queryClient.clear();
    getSandwich.mockReset();
    stubServer(() => ({ '/sandwiches.byId': getSandwich }));
    // A leftover builder draft in cache must never leak into the shared view.
    localStorage.setItem('sandwich', JSON.stringify({ name: 'DRAFT SANDWICH', ingredients: [] }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('renders the fetched shared sandwich, not the cached builder draft', async () => {
    getSandwich.mockImplementation(() => data({ name: 'Shared BLT' }));

    render(<SandwichModal />, { wrapper: WithQueries });

    expect(await screen.findByText('card:Shared BLT')).toBeInTheDocument();
    expect(screen.queryByText(/DRAFT SANDWICH/)).not.toBeInTheDocument();
    expect(getSandwich).toHaveBeenCalledWith(expect.anything(), { sandwichId: 'shared-1' });
  });

  it('shows a not-found message with no retry on a 404, never the draft', async () => {
    getSandwich.mockImplementation(() => refusal(404, 'err'));

    render(<SandwichModal />, { wrapper: WithQueries });

    expect(await screen.findByText("This sandwich doesn't exist or was removed.")).toBeInTheDocument();
    expect(screen.queryByText(/DRAFT SANDWICH/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
  });

  describe('of a sandwich that the gallery has already', () => {
    const show = (): void => {
      render(<SandwichModal knownSandwich={{ name: 'Known BLT' } as Sandwich} />, { wrapper: WithQueries });
    };

    it('shows it at once, and then its newest version', async () => {
      const answer = Promise.withResolvers<Response>();
      getSandwich.mockImplementation(() => answer.promise);
      show();
      expect(screen.getByText('card:Known BLT')).toBeInTheDocument();

      answer.resolve(data({ name: 'Newer BLT' }));
      expect(await screen.findByText('card:Newer BLT')).toBeInTheDocument();
    });

    it('keeps it when the connection fails', async () => {
      getSandwich.mockImplementation(() => refusal(500, 'err'));
      show();
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(getSandwich).toHaveBeenCalled();
      expect(screen.getByText('card:Known BLT')).toBeInTheDocument();
    });

    it('says so when it is gone', async () => {
      getSandwich.mockImplementation(() => refusal(404, 'err'));
      show();
      expect(await screen.findByText("This sandwich doesn't exist or was removed.")).toBeInTheDocument();
      expect(screen.queryByText('card:Known BLT')).not.toBeInTheDocument();
    });
  });

  it('shows a retryable error on a non-404 failure', async () => {
    getSandwich.mockImplementation(() => refusal(500, 'err'));

    render(<SandwichModal />, { wrapper: WithQueries });

    expect(await screen.findByText('We could not load this sandwich. Please try again.')).toBeInTheDocument();

    getSandwich.mockImplementation(() => data({ name: 'Shared BLT' }));
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('card:Shared BLT')).toBeInTheDocument();
  });
});
