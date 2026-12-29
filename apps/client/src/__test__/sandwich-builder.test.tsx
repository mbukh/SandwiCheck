import {
  DIETARY_PREFERENCE,
  type IngredientType,
  MAX_INGREDIENTS_COUNT,
  PORTION,
  PRODUCT,
  TYPE,
} from '@sandwicheck/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import SandwichBuilder from '@/components/Sandwich/Builder/SandwichBuilder';
import SandwichContextProvider from '@/context/SandwichContext';
import { readSandwichFromCache, updateSandwichInCache } from '@/services/api-sandwiches';
import type { Ingredient } from '@/types/domain';

const mocks = vi.hoisted(() => ({
  user: { firstName: 'Dana', dietaryPreferences: [] as string[] },
  catalog: {},
  outsideDiet: [] as object[],
  setCurrentUser: vi.fn(),
}));

vi.mock('@/context/AuthGlobalContext', () => ({
  useAuthGlobalContext: () => ({
    currentUser: mocks.user,
    setCurrentUser: mocks.setCurrentUser,
    isCurrentUserReady: true,
  }),
}));

vi.mock('@/context/IngredientsGlobalContext', () => ({
  useIngredientsGlobalContext: () => ({
    ingredients: mocks.catalog,
    ingredientsRawList: [...Object.values(mocks.catalog).flat(), ...mocks.outsideDiet],
    diets: mocks.user.dietaryPreferences,
    areIngredientsReady: true,
  }),
}));

// The save dialog has its own dependencies.
vi.mock('@/components/Sandwich/Builder/SandwichSaveModal', () => ({
  default: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>save dialog</div> : null),
}));

const ingredient = (
  name: string,
  type: IngredientType,
  dietaryPreferences: Ingredient['dietaryPreferences'] = [],
): Ingredient => ({ id: name, name, type, imageBase: name, dietaryPreferences, displayPriority: 1 });

const rye = ingredient('Rye', TYPE.bread);
const beef = ingredient('Beef', TYPE.protein, [PRODUCT.meat]);
const tofu = ingredient('Tofu', TYPE.protein);
const cheddar = ingredient('Cheddar', TYPE.cheese, [PRODUCT.dairy]);
const pickles = ingredient('Pickles', TYPE.toppings);
const mustard = ingredient('Mustard', TYPE.condiments);

Object.assign(mocks.catalog, {
  [TYPE.bread]: [rye, ingredient('Wrap', TYPE.bread)],
  [TYPE.protein]: [beef, tofu],
  [TYPE.cheese]: [cheddar],
  [TYPE.toppings]: [pickles, ingredient('Olives', TYPE.toppings)],
  [TYPE.condiments]: [mustard],
});

const renderBuilder = (...ingredients: Ingredient[]): void => {
  updateSandwichInCache({
    name: '',
    comment: '',
    ingredients: ingredients.map((item) => ({ ...item, portion: PORTION.full })),
  });
  render(
    <SandwichContextProvider>
      <SandwichBuilder />
    </SandwichContextProvider>,
  );
};

const click = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const choose = (name: string): void => {
  fireEvent.click(screen.getByRole('radio', { name }));
};
/** The closed editor stays rendered for its exit animation, but inert. */
const isEditing = (): boolean =>
  screen.queryByRole('region', { name: 'Layer editor' })?.hasAttribute('inert') === false;

/** Closed layers from bottom to top, read from the names on screen. */
const getLayers = (): string[] =>
  within(screen.getByRole('list', { name: /layers/i }))
    .getAllByRole('button', { name: /^Edit / })
    .map((button) => /^Edit ([^,]+)/.exec(button.getAttribute('aria-label') ?? '')?.[1] ?? '')
    .toReversed();
const getCachedLayers = (): string[] | undefined => readSandwichFromCache()?.ingredients.map((item) => item.name);

describe('SandwichBuilder', () => {
  beforeEach(() => {
    mocks.user.dietaryPreferences = [];
    mocks.outsideDiet = [];
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('starts an empty sandwich with bread only, which cannot be saved yet', () => {
    render(
      <SandwichContextProvider>
        <SandwichBuilder />
      </SandwichContextProvider>,
    );

    expect(getLayers()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it.each(['load', 'error'] as const)('waits for the photo of a layer until its %s', (type) => {
    renderBuilder(rye);
    const photo = document.querySelector('.builder-photo')!;
    expect(photo).toHaveAttribute('data-loaded', 'false');

    fireEvent[type](photo);

    expect(photo).toHaveAttribute('data-loaded', 'true');
  });

  it('applies a new ingredient and portion on Done', () => {
    renderBuilder(rye, beef, pickles);

    click(/^Edit Beef/);
    choose('Tofu');
    choose('double');
    click('Done');

    expect(getLayers()).toEqual(['Rye', 'Tofu', 'Pickles']);
    expect(screen.getByRole('button', { name: /^Edit Tofu, double portion/ })).toBeInTheDocument();
    expect(getCachedLayers()).toEqual(['Rye', 'Tofu', 'Pickles']);
  });

  it.each([
    ['Cancel', () => click('Cancel')],
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
  ])('drops the open edit on %s', (_name, dismiss) => {
    renderBuilder(rye, beef);

    click(/^Edit Beef/);
    expect(isEditing()).toBe(true);
    choose('Tofu');
    expect(getCachedLayers()).toEqual(['Rye', 'Beef']);
    dismiss();

    expect(isEditing()).toBe(false);
    expect(getLayers()).toEqual(['Rye', 'Beef']);
  });

  it('opens another layer at once when nothing was changed', () => {
    renderBuilder(rye, beef, pickles);

    click(/^Edit Beef/);
    click(/^Edit Pickles/);

    expect(screen.getByRole('heading', { name: 'Pickles' })).toBeInTheDocument();
  });

  it.each([
    ['Keep', ['Rye', 'Tofu', 'Pickles']],
    ['Discard', ['Rye', 'Beef', 'Pickles']],
  ])('asks before leaving a changed layer, and opens the other one on %s', (answer, expected) => {
    renderBuilder(rye, beef, pickles);

    click(/^Edit Beef/);
    choose('Tofu');
    click(/^Edit Pickles/);
    expect(screen.getByRole('heading', { name: 'Keep your changes?' })).toBeInTheDocument();
    expect(getCachedLayers()).toEqual(['Rye', 'Beef', 'Pickles']);
    click(answer);

    expect(screen.getByRole('heading', { name: 'Pickles' })).toBeInTheDocument();
    expect(getCachedLayers()).toEqual(expected);
  });

  it('stays on the changed layer when the question is dismissed', () => {
    renderBuilder(rye, beef, pickles);

    click(/^Edit Beef/);
    choose('Tofu');
    click(/^Edit Pickles/);
    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.getByRole('heading', { name: 'Tofu' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Tofu' })).toBeChecked();
  });

  it('picks the neighbour in the catalog by swiping the open layer', () => {
    renderBuilder(rye, beef);
    click(/^Edit Beef/);

    const swipe = (distance: number): void => {
      const surface = document.querySelector('.builder-swipe')!;
      fireEvent.pointerDown(surface, { button: 0, pointerId: 1, clientX: 200 });
      fireEvent.pointerMove(surface, { pointerId: 1, clientX: 200 + distance });
      fireEvent.pointerUp(surface, { pointerId: 1, clientX: 200 + distance });
    };

    swipe(-10);
    expect(screen.getByRole('radio', { name: 'Beef' })).toBeChecked();
    swipe(-90);
    expect(screen.getByRole('radio', { name: 'Tofu' })).toBeChecked();
    swipe(90);
    expect(screen.getByRole('radio', { name: 'Beef' })).toBeChecked();
  });

  it('changes the category and returns to the earlier pick', () => {
    renderBuilder(rye, tofu);

    click(/^Edit Tofu/);
    choose('cheese');
    expect(screen.getByRole('heading', { name: 'Cheddar' })).toBeInTheDocument();
    choose('protein');

    expect(screen.getByRole('heading', { name: 'Tofu' })).toBeInTheDocument();
  });

  it('adds a layer on top only after it is confirmed', () => {
    renderBuilder(rye, beef);

    click(/^Add layer/);
    expect(screen.getByRole('heading', { name: 'Cheddar' })).toBeInTheDocument();
    click('Cancel');
    expect(getLayers()).toEqual(['Rye', 'Beef']);

    click(/^Add layer/);
    click('Add');
    expect(getLayers()).toEqual(['Rye', 'Beef', 'Cheddar']);
  });

  it('stops offering new layers when the sandwich is full', () => {
    renderBuilder(rye, ...Array.from({ length: MAX_INGREDIENTS_COUNT - 1 }, () => pickles));

    expect(screen.getByRole('button', { name: /^Sandwich is full/ })).toBeDisabled();
  });

  it('removes a layer and brings it back with Undo', () => {
    renderBuilder(rye, beef, pickles);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

    click(/^Edit Beef/);
    click('Remove layer');
    expect(getLayers()).toEqual(['Rye', 'Pickles']);

    click('Undo');
    expect(getLayers()).toEqual(['Rye', 'Beef', 'Pickles']);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  it('brings the whole sandwich back when Reset is undone', () => {
    renderBuilder(rye, beef, pickles);

    click('Reset');
    expect(getLayers()).toHaveLength(1);
    click('Undo');

    expect(getLayers()).toEqual(['Rye', 'Beef', 'Pickles']);
  });

  it('moves the open layer with the arrows of the editor', () => {
    renderBuilder(rye, beef, pickles);

    click(/^Edit Beef/);
    expect(screen.getByRole('button', { name: 'Move layer down' })).toBeDisabled();
    click('Move layer up');
    click('Done');

    expect(getLayers()).toEqual(['Rye', 'Pickles', 'Beef']);
  });

  it('reorders from the handle with the keyboard, never below the bread', () => {
    renderBuilder(rye, beef, pickles);

    fireEvent.keyDown(screen.getByRole('button', { name: /^Move Pickles/ }), { key: 'ArrowDown' });
    expect(getLayers()).toEqual(['Rye', 'Pickles', 'Beef']);

    fireEvent.keyDown(screen.getByRole('button', { name: /^Move Pickles/ }), { key: 'ArrowDown' });
    expect(getLayers()).toEqual(['Rye', 'Pickles', 'Beef']);
  });

  it('reorders by dragging the handle, and leaves the order alone when the drag is interrupted', () => {
    renderBuilder(rye, beef, pickles);

    const drag = (name: RegExp, distance: number, finish: typeof fireEvent.pointerUp): void => {
      const handle = screen.getByRole('button', { name });
      fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientY: 200 });
      fireEvent.pointerMove(handle, { pointerId: 1, clientY: 200 + distance });
      finish(handle, { pointerId: 1, clientY: 200 + distance });
    };

    drag(/^Move Beef/, -300, fireEvent.pointerCancel);
    expect(getLayers()).toEqual(['Rye', 'Beef', 'Pickles']);

    drag(/^Move Beef/, -300, fireEvent.pointerUp);
    expect(getLayers()).toEqual(['Rye', 'Pickles', 'Beef']);
  });

  it('keeps following a drag that the handle no longer hears about', () => {
    renderBuilder(rye, beef, pickles, mustard);

    fireEvent.pointerDown(screen.getByRole('button', { name: /^Move Mustard/ }), {
      button: 0,
      pointerId: 1,
      clientY: 200,
    });
    // The browser drops the captured pointer once the dragged row has moved in the page.
    fireEvent.pointerMove(document.body, { pointerId: 1, clientY: 250 });
    fireEvent.pointerMove(document.body, { pointerId: 1, clientY: 290 });
    expect(getLayers()).toEqual(['Rye', 'Mustard', 'Beef', 'Pickles']);
    fireEvent.pointerUp(document.body, { pointerId: 1, clientY: 290 });

    expect(getCachedLayers()).toEqual(['Rye', 'Mustard', 'Beef', 'Pickles']);
  });

  it('ignores a second finger while a layer is dragged', () => {
    renderBuilder(rye, beef, pickles, mustard);
    const beefHandle = screen.getByRole('button', { name: /^Move Beef/ });
    const mustardHandle = screen.getByRole('button', { name: /^Move Mustard/ });

    fireEvent.pointerDown(beefHandle, { button: 0, pointerId: 1, clientY: 300 });
    fireEvent.pointerDown(mustardHandle, { button: 0, pointerId: 2, clientY: 200 });
    fireEvent.pointerMove(mustardHandle, { pointerId: 2, clientY: 290 });
    fireEvent.pointerUp(mustardHandle, { pointerId: 2, clientY: 290 });
    expect(getLayers()).toEqual(['Rye', 'Beef', 'Pickles', 'Mustard']);

    fireEvent.pointerMove(beefHandle, { pointerId: 1, clientY: 256 });
    fireEvent.pointerUp(beefHandle, { pointerId: 1, clientY: 256 });
    expect(getCachedLayers()).toEqual(['Rye', 'Pickles', 'Beef', 'Mustard']);
  });

  it('lets the bread be swapped but not moved or removed', () => {
    renderBuilder(rye, beef);
    expect(screen.queryByRole('button', { name: /^Move Rye/ })).not.toBeInTheDocument();

    click(/^Edit Rye/);
    expect(screen.queryByRole('button', { name: 'Remove layer' })).not.toBeInTheDocument();
    choose('Wrap');
    click('Done');

    expect(getLayers()).toEqual(['Wrap', 'Beef']);
  });

  it('blocks dairy next to meat for a kosher user and says why', () => {
    mocks.user.dietaryPreferences = [DIETARY_PREFERENCE.kosher];
    renderBuilder(rye, beef);

    click(/^Add layer/);

    expect(screen.getByRole('radio', { name: 'cheese' })).toBeDisabled();
    expect(screen.getByText(/meat and dairy don’t mix/i)).toBeInTheDocument();
  });

  it('says that the options follow the diet, and which layer does not', () => {
    const { vegan } = DIETARY_PREFERENCE;
    mocks.user.dietaryPreferences = [vegan];
    renderBuilder(rye, beef, ingredient('Tomatoes', TYPE.toppings, [vegan]));

    click(/^Edit Tomatoes/);
    expect(screen.getByText('Only options for your diet: Vegan.')).toBeInTheDocument();

    click(/^Edit Beef/);
    expect(screen.getByText('Beef doesn’t fit your diet.')).toBeInTheDocument();
    click('Done');
    expect(getLayers()).toEqual(['Rye', 'Beef', 'Tomatoes']);
  });

  it('never makes a random sandwich of bread only', () => {
    const { protein, cheese } = mocks.catalog as Record<string, Ingredient[]>;
    // What a vegan is offered: no protein and no cheese.
    Object.assign(mocks.catalog, { protein: [], cheese: [] });
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    renderBuilder(rye);

    click('Random');
    const layers = getLayers();
    Object.assign(mocks.catalog, { protein, cheese });

    expect(layers).toEqual(['Wrap', 'Mustard']);
  });

  it('opens the save dialog, but not while a layer is open', () => {
    renderBuilder(rye, beef);

    click(/^Edit Beef/);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    click('Done');
    click('Save');

    expect(screen.getByText('save dialog')).toBeInTheDocument();
  });

  it('moves focus into the editor and back to the layer', () => {
    renderBuilder(rye, beef);

    click(/^Edit Beef/);
    expect(screen.getByRole('radio', { name: 'Beef' })).toHaveFocus();
    click('Done');

    expect(screen.getByRole('button', { name: /^Edit Beef/ })).toHaveFocus();
  });

  describe('ingredient search', () => {
    const openSearch = (): void => click('Search ingredients');
    const search = (text: string): void => {
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
    };
    const getFound = (): string[] =>
      within(screen.getByRole('radiogroup', { name: 'Ingredient' }))
        .queryAllByRole('radio')
        .map((radio) => radio.parentElement?.textContent ?? '');

    it('finds fillings of every category and puts the picked one in the layer', () => {
      renderBuilder(rye, beef);
      click(/^Edit Beef/);
      openSearch();
      expect(screen.getByRole('searchbox')).toHaveFocus();
      expect(getFound()).toEqual(['Beef', 'Tofu']);

      search(' CHED');
      expect(getFound()).toEqual(['Cheddar']);
      choose('Cheddar');
      click('Done');

      expect(getLayers()).toEqual(['Rye', 'Cheddar']);
    });

    it('shows the category of the picked ingredient once it is closed', () => {
      renderBuilder(rye, beef);
      click(/^Edit Beef/);
      openSearch();
      search('olives');
      choose('Olives');
      click('Close search');

      expect(screen.getByRole('radio', { name: 'toppings' })).toBeChecked();
      expect(getFound()).toEqual(['Pickles', 'Olives']);
    });

    it('picks the first match on Enter, and nothing without a match', () => {
      renderBuilder(rye, beef);
      click(/^Edit Beef/);
      openSearch();

      fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
      search('pizza');
      fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
      expect(screen.getByRole('status')).toHaveTextContent('Nothing found for “pizza”');
      expect(screen.getByRole('heading', { name: 'Beef' })).toBeInTheDocument();

      search('must');
      fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
      expect(screen.getByRole('radio', { name: 'Mustard' })).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Mustard' })).toHaveFocus();
    });

    it('offers only breads for the bread, and only fillings for the rest', () => {
      renderBuilder(rye, beef);
      click(/^Edit Rye/);
      openSearch();
      search('e');
      expect(getFound()).toEqual(['Rye', 'Wrap']);
      click('Cancel');

      click(/^Edit Beef/);
      openSearch();
      search('rye');
      expect(getFound()).toEqual([]);
    });

    it('leaves out what a kosher user cannot add to this sandwich', () => {
      mocks.user.dietaryPreferences = [DIETARY_PREFERENCE.kosher];
      renderBuilder(rye, beef, pickles);
      click(/^Edit Pickles/);
      openSearch();
      search('cheddar');

      expect(getFound()).toEqual([]);
      expect(screen.getByText(/meat and dairy don’t mix/i)).toBeInTheDocument();
    });

    it('says when the diet is why an ingredient is missing', () => {
      mocks.user.dietaryPreferences = [DIETARY_PREFERENCE.halal];
      mocks.outsideDiet = [ingredient('Bacon', TYPE.protein)];
      renderBuilder(rye, tofu);
      click(/^Edit Tofu/);
      openSearch();

      search('baco');
      expect(screen.getByRole('status')).toHaveTextContent('Bacon doesn’t fit your diet');
      search('pizza');
      expect(screen.getByRole('status')).toHaveTextContent('Nothing found for “pizza”');
    });

    it('closes on the first Escape and drops the edit on the second', () => {
      renderBuilder(rye, beef);
      click(/^Edit Beef/);
      choose('Tofu');
      openSearch();

      fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
      expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Search ingredients' })).toHaveFocus();
      expect(screen.getByRole('heading', { name: 'Tofu' })).toBeInTheDocument();

      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(isEditing()).toBe(false);
      expect(getLayers()).toEqual(['Rye', 'Beef']);
    });

    it('is closed again the next time the layer is opened', () => {
      renderBuilder(rye, beef);
      click(/^Edit Beef/);
      openSearch();
      search('tofu');
      click('Cancel');
      click(/^Edit Beef/);

      expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
      expect(getFound()).toEqual(['Beef', 'Tofu']);
    });
  });
});
