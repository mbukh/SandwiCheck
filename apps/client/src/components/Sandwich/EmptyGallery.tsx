import { Link } from '@tanstack/react-router';
import Icon from '@/components/Icon';
import Panel from '@/components/Panel';
import { ROUTE_PATHS } from '@/constants/route-paths';

const EmptyGallery = ({ isOwnMenu }: { isOwnMenu: boolean }): React.JSX.Element => (
  <Panel>
    <p>This menu is empty.</p>
    {isOwnMenu && (
      <Link className="button button-primary" to={ROUTE_PATHS.CREATE}>
        <Icon name="plus" />
        Create a sandwich
      </Link>
    )}
  </Panel>
);

export default EmptyGallery;
