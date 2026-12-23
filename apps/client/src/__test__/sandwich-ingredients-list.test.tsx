import { render, screen } from '@testing-library/react';
import SandwichIngredientsList from '@/components/Sandwich/Card/SandwichIngredientsList';
import type { Ingredient, Sandwich } from '@/types/domain';

const catalog = [
  { id: 'i1', name: 'Rye', type: 'bread', imageBase: 'rye' },
  { id: 'i2', name: 'Swiss', type: 'cheese', imageBase: 'swiss' },
] as unknown as Ingredient[];

const renderList = (sandwich: object): void => {
  render(<SandwichIngredientsList sandwich={sandwich as Sandwich} ingredientsRawList={catalog} />);
};

describe('SandwichIngredientsList', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists an ingredient once per layer without duplicate keys', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderList({
      ingredients: [
        { ingredientId: 'i1', portion: 'full' },
        { ingredientId: 'i2', portion: 'full' },
        { ingredientId: 'i2', portion: 'half' },
      ],
    });

    expect(screen.getAllByText(/Swiss/)).toHaveLength(2);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('leaves the portion out when it is unknown', () => {
    renderList({ ingredients: [{ ingredientId: 'i1' }] });

    expect(screen.getByText(/Rye/)).toBeInTheDocument();
    expect(screen.queryByText(/portion/)).not.toBeInTheDocument();
  });
});
