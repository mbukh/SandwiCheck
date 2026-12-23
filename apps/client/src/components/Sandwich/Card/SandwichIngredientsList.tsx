import type { Ingredient, Sandwich } from '@/types/domain';
import { hydrateSandwichIngredientsData } from '@/utils/sandwich-utils';
import { capitalizeFirst } from '@/utils/utils';

interface SandwichIngredientsListProps {
  sandwich: Sandwich;
  ingredientsRawList: Ingredient[];
  hideComment?: boolean;
}

const SandwichIngredientsList = ({
  sandwich,
  ingredientsRawList,
  hideComment = false,
}: SandwichIngredientsListProps): React.JSX.Element => {
  const hydratedSandwich = hydrateSandwichIngredientsData(sandwich, ingredientsRawList);

  return (
    <div className="thumb__ingredients text-shadow-5 flex text-left md:flex-col md:justify-center">
      <div>
        <h5 className="mb-4 ml-4 text-sm uppercase sm:text-base">Ingredients:</h5>
        <ul className="ml-6 list-disc space-y-3 text-sm sm:text-base">
          {hydratedSandwich.ingredients.map((ingredient, index) => (
            // The same ingredient can be used in more than one layer.
            <li key={index}>
              {capitalizeFirst(ingredient.type)}: {ingredient.name}
              {ingredient.portion && (
                <>
                  <br />
                  <span className="text-sm">({ingredient.portion} portion)</span>
                </>
              )}
            </li>
          ))}
        </ul>
        {!hideComment && sandwich.comment && (
          <div className="my-5">
            <h5 className="mb-4 ml-4 text-sm uppercase sm:text-base">Comment:</h5>
            <div className="ml-1 whitespace-pre-line">{sandwich.comment}</div>
          </div>
        )}
        {sandwich.dietaryPreferences && sandwich.dietaryPreferences.length > 0 && (
          <div className="my-5">
            <h5 className="mb-4 ml-4 text-sm uppercase sm:text-base">Dietary preferences:</h5>
            <ul className="ml-6 list-disc space-y-3 text-sm sm:text-base">
              {sandwich.dietaryPreferences.map((value) => (
                <li key={value}>{capitalizeFirst(value)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};

export default SandwichIngredientsList;
