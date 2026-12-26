import { DAYS_OF_WEEK } from '@sandwicheck/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#models/SandwichModel.ts', () => ({ default: { exists: vi.fn() } }));
vi.mock('#models/UserModel.ts', () => ({ default: { findById: vi.fn() } }));
vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { addSandwichToWeekMenu } = await import('../userWeekMenuController.ts');
const { default: Sandwich } = await import('#models/SandwichModel.ts');
const { default: User } = await import('#models/UserModel.ts');

const day = DAYS_OF_WEEK[0];

describe('addSandwichToWeekMenu sandwich-existence check', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects with 404 when the sandwich does not exist (and never loads the user)', async () => {
    vi.mocked(Sandwich.exists).mockResolvedValue(null);

    await expect(addSandwichToWeekMenu('u1', day, { sandwichId: 'missing-sandwich' })).rejects.toMatchObject({
      status: 404,
      message: 'Sandwich not found',
    });

    // The existence check runs (with the requested id) and short-circuits before any mutation.
    expect(Sandwich.exists).toHaveBeenCalledWith({ _id: 'missing-sandwich' });
    expect(User.findById).not.toHaveBeenCalled();
  });

  it('adds the sandwich to the day menu when it exists', async () => {
    vi.mocked(Sandwich.exists).mockResolvedValue({ _id: 'sw1' } as never);
    const save = vi.fn(async () => {});
    const user = { weekMenu: {} as Record<string, Array<{ sandwichId: unknown; quantity: number }>>, save };
    vi.mocked(User.findById).mockResolvedValue(user);

    const dayMenu = await addSandwichToWeekMenu('u1', day, { sandwichId: 'sw1' });

    expect(Sandwich.exists).toHaveBeenCalledWith({ _id: 'sw1' });
    expect(User.findById).toHaveBeenCalledWith('u1');
    expect(save).toHaveBeenCalledTimes(1);
    expect(user.weekMenu[day]).toEqual([{ sandwichId: 'sw1', quantity: 1 }]);
    expect(dayMenu).toEqual(user.weekMenu[day]);
  });
});
