import { Link } from '@tanstack/react-router';
import Icon from '@/components/Icon';
import Panel from '@/components/Panel';
import { ROUTE_PATHS } from '@/constants/route-paths';

interface EmptyGalleryProps {
  isOwnMenu: boolean;
  isFilteredByDiet: boolean;
}

const EmptyGallery = ({ isOwnMenu, isFilteredByDiet }: EmptyGalleryProps): React.JSX.Element => (
  <Panel>
    <p>{isFilteredByDiet ? 'No sandwich here fits your diet yet.' : 'This menu is empty.'}</p>
    {(isOwnMenu || isFilteredByDiet) && (
      <Link className="button button-primary" to={ROUTE_PATHS.CREATE}>
        <Icon name="plus" />
        Create a sandwich
      </Link>
    )}
  </Panel>
);

export default EmptyGallery;
