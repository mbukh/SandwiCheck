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
    <div className="text-shadow-5 w-full space-y-6 text-left text-sm sm:text-base">
      <div>
        <h3 className="font-bold uppercase">Ingredients</h3>
        <ul className="divide-y divide-white/25">
          {hydratedSandwich.ingredients.map((ingredient, index) => (
            // The same ingredient can be used in more than one layer.
            <li key={index} className="flex items-baseline justify-between gap-4 py-2">
              <span className="font-bold">{ingredient.name}</span>
              <span className="text-right text-sm">
                {capitalizeFirst(ingredient.type)}
                {ingredient.portion && `, ${ingredient.portion} portion`}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {!hideComment && sandwich.comment && (
        <div>
          <h3 className="mb-2 font-bold uppercase">Comment</h3>
          <p className="wrap-anywhere whitespace-pre-line">{sandwich.comment}</p>
        </div>
      )}
      {sandwich.dietaryPreferences && sandwich.dietaryPreferences.length > 0 && (
        <div>
          <h3 className="mb-2 font-bold uppercase">Dietary preferences</h3>
          <p>{sandwich.dietaryPreferences.map((value) => capitalizeFirst(value)).join(', ')}</p>
        </div>
      )}
    </div>
  );
};

export default SandwichIngredientsList;
