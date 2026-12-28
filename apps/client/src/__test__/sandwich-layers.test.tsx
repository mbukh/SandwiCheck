import { act, fireEvent, render, screen } from '@testing-library/react';
import SandwichLayers from '@/components/Sandwich/SandwichLayers';
import type { Ingredient, Sandwich } from '@/types/domain';

vi.mock('@tanstack/react-router', () => ({ Link: () => null, useNavigate: () => vi.fn() }));

const ingredient = (id: string, type: string, shape?: string): Ingredient =>
  ({ id, name: id, type, shape, imageBase: id, dietaryPreferences: [], displayPriority: 0 }) as Ingredient;
const catalog = [ingredient('rye', 'bread', 'round'), ingredient('swiss', 'cheese'), ingredient('ham', 'protein')];

const sandwich = {
  id: 's1',
  name: 'Club',
  image: 'club.png',
  ingredients: [
    { ingredientId: 'rye' },
    { ingredientId: 'swiss', portion: 'half' },
    { ingredientId: 'ham', portion: 'full' },
    { ingredientId: 'swiss', portion: 'double' },
  ],
} as Sandwich;

/** Every layer picture waits here until the test lets it load or fail. */
let loads: PromiseWithResolvers<void>[];
const finishLoading = (count = loads.length): Promise<void> =>
  act(async () => {
    for (const load of loads.slice(0, count)) load.resolve();
  });

const getButton = (): HTMLElement => screen.getByRole('button', { name: 'Show the layers' });
const show = (ingredientsRawList = catalog): void => {
  render(<SandwichLayers sandwich={sandwich} ingredientsRawList={ingredientsRawList} />);
};

describe('SandwichLayers', () => {
  beforeEach(() => {
    loads = [];
    HTMLImageElement.prototype.decode = () => {
      const load = Promise.withResolvers<void>();
      loads.push(load);
      return load.promise;
    };
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
  });

  it('draws every layer from the bread up, in the shape of the bread and in its own portion', () => {
    show();
    const pictures = [...document.querySelectorAll<HTMLImageElement>('[aria-hidden="true"] img')];
    expect(pictures.map((picture) => picture.src.split('/').at(-1))).toEqual([
      'rye_sliced.webp',
      'swiss_round_half.webp',
      'ham_round_full.webp',
      'swiss_round_double.webp',
    ]);
  });

  it('invites with a shake when all layers are loaded, and then comes apart', async () => {
    show();
    await finishLoading(3);
    expect(getButton()).toHaveAttribute('data-inviting', 'false');
    await finishLoading();
    expect(getButton()).toHaveAttribute('data-inviting', 'true');
    expect(getButton()).toHaveAttribute('data-view', 'together');

    // jsdom has no AnimationEvent, and React then listens for the old name.
    fireEvent(getButton(), new Event('webkitAnimationEnd', { bubbles: true }));
    expect(getButton()).toHaveAttribute('data-view', 'apart');
    expect(getButton()).toHaveAttribute('aria-pressed', 'true');
  });

  it('comes apart and together with every press, and no longer by itself', async () => {
    show();
    await finishLoading();
    fireEvent.click(getButton());
    expect(getButton()).toHaveAttribute('data-view', 'apart');
    fireEvent.click(getButton());
    expect(getButton()).toHaveAttribute('data-view', 'together');
    expect(getButton()).toHaveAttribute('data-inviting', 'false');
  });

  it('remembers a press while the layers are still loading', async () => {
    show();
    fireEvent.click(getButton());
    expect(getButton()).toHaveAttribute('data-view', 'together');
    await finishLoading();
    expect(getButton()).toHaveAttribute('data-view', 'apart');
  });

  it('is only the whole picture when a layer cannot be loaded', async () => {
    show();
    await act(async () => loads[2]?.reject(new Error('Not found')));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByAltText('Club')).toBeInTheDocument();
  });

  it('is only the whole picture when an ingredient is not in the catalog any more', () => {
    show(catalog.slice(0, 2));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByAltText('Club')).toBeInTheDocument();
  });
});
