import { act, render, screen } from '@testing-library/react';
import IngredientsGlobalContextProvider, { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';

const auth = vi.hoisted(() => ({ currentUser: {}, isCurrentUserReady: true }));
const getAllIngredientsMock = vi.hoisted(() => vi.fn());

vi.mock('@/context/AuthGlobalContext', () => ({ useAuthGlobalContext: () => auth }));
vi.mock('@/services/api-ingredients', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getAllIngredients: getAllIngredientsMock,
}));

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
  <IngredientsGlobalContextProvider>
    <Picker />
  </IngredientsGlobalContextProvider>
);

describe('ingredients for the builder', () => {
  it('follow the diet of whoever is using the app now, without loading them again', async () => {
    auth.currentUser = {};
    getAllIngredientsMock.mockResolvedValue({
      data: [
        { id: 'i1', name: 'Turkey', type: 'protein', dietaryPreferences: [] },
        { id: 'i2', name: 'Tofu', type: 'protein', dietaryPreferences: ['vegan'] },
      ],
    });
    const { rerender } = render(app());
    expect(await screen.findByText('offered: Turkey, Tofu')).toBeInTheDocument();

    // The parent switches to a vegan child's account.
    auth.currentUser = { id: 'c1', dietaryPreferences: ['vegan'] };
    await act(async () => rerender(app()));

    expect(screen.getByText('offered: Tofu')).toBeInTheDocument();
    expect(screen.getByText('known: Turkey, Tofu')).toBeInTheDocument();
    expect(getAllIngredientsMock).toHaveBeenCalledTimes(1);
  });

  it('are not narrowed by meat, dairy or fish, which are not diets', async () => {
    auth.currentUser = { id: 'u1', dietaryPreferences: ['halal', 'meat'] };
    getAllIngredientsMock.mockResolvedValue({
      data: [
        { id: 'i1', name: 'Turkey', type: 'protein', dietaryPreferences: ['halal', 'meat'] },
        { id: 'i2', name: 'Egg Salad', type: 'protein', dietaryPreferences: ['halal'] },
        { id: 'i3', name: 'Bacon', type: 'protein', dietaryPreferences: ['meat'] },
      ],
    });
    render(app());

    expect(await screen.findByText('offered: Turkey, Egg Salad')).toBeInTheDocument();
  });
});
