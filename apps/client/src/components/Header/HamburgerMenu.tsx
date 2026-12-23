interface HamburgerMenuProps {
  mobileMenuToggler: () => void;
  isMobileMenuOpen: boolean;
}

const HamburgerMenu = ({ mobileMenuToggler, isMobileMenuOpen }: HamburgerMenuProps): React.JSX.Element => (
  <button
    type="button"
    className="btn-wrapper hamburger relative z-50"
    aria-label="Menu"
    aria-expanded={isMobileMenuOpen}
    onClick={mobileMenuToggler}
  >
    <span />
    <span />
    <span />
  </button>
);

export default HamburgerMenu;
