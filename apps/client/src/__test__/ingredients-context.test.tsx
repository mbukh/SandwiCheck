import { act, fireEvent, render, screen } from '@testing-library/react';
import IngredientsGlobalContextProvider, { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import { queryClient } from '@/services/trpc';
import { data, refusal, stubServer, WithQueries } from './fakeServer';

const auth = vi.hoisted(() => ({ currentUser: {}, isCurrentUserReady: true }));
const getIngredients = vi.fn();

vi.mock('@/context/AuthGlobalContext', () => ({ useAuthGlobalContext: () => auth }));

const Picker = (): React.JSX.Element => {
  const { ingredients, ingredientsRawList } = useIngredientsGlobalContext();
  const names = (list: { name: string }[] = []): string => list.map(({ name }) => name).join(', ');
  return (
    <>
      <p>offered: {names(ingredients.protein)}</p>
      <p>known: {names(ingredientsRawList)}</p>
    </>
  );
};

const app = (): React.JSX.Element => (
  <WithQueries>
    <IngredientsGlobalContextProvider>
      <Picker />
    </IngredientsGlobalContextProvider>
  </WithQueries>
);

beforeEach(() => {
  queryClient.clear();
  getIngredients.mockReset();
  stubServer(() => ({ '/ingredients.list': getIngredients }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ingredients for the builder', () => {
  it('can be loaded again after a failure', async () => {
    auth.currentUser = {};
    getIngredients.mockImplementation(() => refusal(500, 'Server is down'));
    render(app());
    expect(await screen.findByText("We couldn't load the ingredients.")).toBeInTheDocument();

    getIngredients.mockImplementation(() =>
      data([{ id: 'i1', name: 'Turkey', type: 'protein', dietaryPreferences: [] }]),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('offered: Turkey')).toBeInTheDocument();
    expect(screen.queryByText("We couldn't load the ingredients.")).not.toBeInTheDocument();
  });

  it('follow the diet of whoever is using the app now, without loading them again', async () => {
    auth.currentUser = {};
    getIngredients.mockImplementation(() =>
      data([
        { id: 'i1', name: 'Turkey', type: 'protein', dietaryPreferences: [] },
        { id: 'i2', name: 'Tofu', type: 'protein', dietaryPreferences: ['vegan'] },
      ]),
    );
    const { rerender } = render(app());
    expect(await screen.findByText('offered: Turkey, Tofu')).toBeInTheDocument();

    // The parent switches to a vegan child's account.
    auth.currentUser = { id: 'c1', dietaryPreferences: ['vegan'] };
    await act(async () => rerender(app()));

    expect(screen.getByText('offered: Tofu')).toBeInTheDocument();
    expect(screen.getByText('known: Turkey, Tofu')).toBeInTheDocument();
    expect(getIngredients).toHaveBeenCalledTimes(1);
  });

  it('are not narrowed by meat, dairy or fish, which are not diets', async () => {
    auth.currentUser = { id: 'u1', dietaryPreferences: ['halal', 'meat'] };
    getIngredients.mockImplementation(() =>
      data([
        { id: 'i1', name: 'Turkey', type: 'protein', dietaryPreferences: ['halal', 'meat'] },
        { id: 'i2', name: 'Egg Salad', type: 'protein', dietaryPreferences: ['halal'] },
        { id: 'i3', name: 'Bacon', type: 'protein', dietaryPreferences: ['meat'] },
      ]),
    );
    render(app());

    expect(await screen.findByText('offered: Turkey, Egg Salad')).toBeInTheDocument();
  });
});
