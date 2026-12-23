import { getInitials } from '@/utils/utils';

describe('getInitials', () => {
  it.each([
    ['Maya', 'M'],
    ['David Israel', 'DI'],
    ['david ben israel', 'DI'],
    ['  Dana   Levi ', 'DL'],
    ['Anna-Maria', 'A'],
    ['דוד ישראל', 'די'],
    ['🦄 Noa', '🦄N'],
    ['', ''],
  ])('shortens "%s" to "%s"', (name, initials) => {
    expect(getInitials(name)).toBe(initials);
  });

  it('shows nothing for a user without a name', () => {
    expect(getInitials()).toBe('');
  });
});
