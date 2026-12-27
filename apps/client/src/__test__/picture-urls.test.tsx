import { render, screen } from '@testing-library/react';
import SandwichImage from '@/components/Sandwich/SandwichImage';
import type { Sandwich, SandwichLayer } from '@/types/domain';
import { generateIngredientImageSrc } from '@/utils/ingredients-utils';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => vi.fn(),
}));

const layer = (type: string, imageBase: string, portion?: string, shape?: string): SandwichLayer =>
  ({ id: imageBase, name: imageBase, type, imageBase, portion, shape }) as SandwichLayer;
const bread = layer('bread', 'rye-1', undefined, 'round');
const cheese = layer('cheese', 'swiss_1', 'double');

const srcOf = (ingredient: SandwichLayer, ingredients: SandwichLayer[]): string =>
  new URL(generateIngredientImageSrc({ ingredient, sandwich: { ingredients } }), 'https://api.test').pathname;

describe('picture addresses', () => {
  it('offers a sandwich in every size that the server has, also when open', () => {
    const sandwich = { id: 's1', name: 'Club', image: 'rye-1round_swiss.png' } as Sandwich;
    const { rerender } = render(<SandwichImage sandwich={sandwich} galleryPath="/" isModal={false} />);
    const picture = screen.getByAltText<HTMLImageElement>('Club');
    const inGallery = { srcset: picture.srcset, sizes: picture.sizes };
    expect(inGallery.srcset.split(', ')).toEqual(
      [300, 500, 650].map((width) =>
        expect.stringMatching(
          new RegExp(String.raw`/uploads/webp/${width}/sandwiches/rye-1round_swiss\.webp ${width}w$`),
        ),
      ),
    );
    expect(picture.src).toMatch(/\/uploads\/webp\/500\/sandwiches\/rye-1round_swiss\.webp$/);

    rerender(<SandwichImage sandwich={sandwich} galleryPath="" isModal={true} />);
    const openPicture = screen.getByAltText<HTMLImageElement>('Club');
    expect(openPicture.srcset).toBe(inGallery.srcset);
    expect(openPicture.sizes).not.toBe(inGallery.sizes);
  });

  it('asks for layers in the shape of the bread and in their portion', () => {
    expect(srcOf(bread, [bread])).toMatch(/\/uploads\/webp\/650\/ingredients\/rye-1\.webp$/);
    expect(srcOf(bread, [bread, cheese])).toMatch(/\/rye-1_sliced\.webp$/);
    expect(srcOf(cheese, [bread, cheese])).toMatch(/\/swiss_1_round_double\.webp$/);
  });
});
