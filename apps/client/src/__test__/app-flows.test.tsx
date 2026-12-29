import { ERROR_CODE, GOOGLE_RESULT } from '@sandwicheck/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { type Answer, data, refusal, stubServer } from './fakeServer';

const sandwich = { id: 's1', name: 'Turkey club', authorName: 'Moe', votesCount: 0, ingredients: [], image: 'a.png' };
const rye = {
  id: 'i1',
  name: 'Rye',
  type: 'bread',
  imageBase: 'rye',
  shape: 'long',
  dietaryPreferences: [],
  displayPriority: 1,
};
const parent = {
  id: 'u1',
  name: 'Moe Parent',
  firstName: 'Moe',
  roles: ['user', 'parent'],
  children: [{ id: 'c1', name: 'Jamie' }],
};

/** API answers by path; a test replaces the ones it cares about. */
let answers: Record<string, Answer>;

const json = (status: number, body: object): Response =>
  Response.json(body, { status, headers: { 'content-type': 'application/json' } });

const openPage = async (path: string): Promise<void> => {
  globalThis.history.pushState({}, '', path);
  // The router is created with the module, so a fresh import starts it at this path.
  vi.resetModules();
  const { default: App } = await import('@/App');
  render(<App />);
  await screen.findByText(/Let us/);
};

const logInAs = (user: object): void => {
  localStorage.setItem('loggedIn', JSON.stringify(Date.now()));
  answers['/session.get'] = () => data({ activeUser: user, actingAsChild: false });
};

const getAskedDiets = (input: unknown): string => (input as { dietaryPreferences: string }).dietaryPreferences;

const currentUrl = (): string => globalThis.location.pathname + decodeURIComponent(globalThis.location.search);

// Compiles the whole app once, so the first test does not run out of time on a slow machine.
beforeAll(() => import('@/App'), 60_000);

beforeEach(() => {
  localStorage.clear();
  answers = {
    '/ingredients.list': () => data([rye]),
    '/sandwiches.byId': () => data(sandwich),
    '/sandwiches.list': () => data([sandwich]),
  };
  stubServer(() => answers);
  vi.stubGlobal('scrollTo', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('links between the auth pages', () => {
  it('keep the page to return to', async () => {
    await openPage('/signup?returnTo=%2Fmenu');

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('link', { name: 'Log in' }));

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(currentUrl()).toBe('/login?returnTo=/menu');
  });

  it('remember the page a guest came from', async () => {
    await openPage('/best');

    fireEvent.click(screen.getAllByRole('link', { name: 'Log in' })[0]!);

    await screen.findByLabelText('Password');
    expect(currentUrl()).toBe('/login?returnTo=/best');
  });
});

describe('a dialog that replaces another one', () => {
  it('starts at its top', async () => {
    await openPage('/login?returnTo=%2Fbest');
    const login = await screen.findByRole('dialog', { name: 'Log in' });
    login.scrollTop = 150;
    fireEvent.scroll(login);

    fireEvent.click(within(login).getByRole('link', { name: 'Sign up' }));

    const signup = await screen.findByRole('dialog', { name: 'Sign up' });
    await waitFor(() => expect(currentUrl()).toBe('/signup?returnTo=/best'));
    expect(signup.scrollTop).toBe(0);
  });
});

describe('the page behind', () => {
  const isLocked = (): boolean => document.documentElement.classList.contains('scroll-locked');

  it('scrolls again once a saved dialog closes', async () => {
    logInAs(parent);
    answers['/users.update'] = () => data({ ...parent.children[0], dietaryPreferences: [] });
    await openPage('/family');
    expect(isLocked()).toBe(false);

    fireEvent.click(await screen.findByRole('button', { name: 'Set diet' }));
    expect(isLocked()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Diet saved.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(isLocked()).toBe(false);
  });

  it('stays still from the menu to a dialog, and between two dialogs', async () => {
    await openPage('/latest');
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(isLocked()).toBe(true);

    const menu = document.querySelector<HTMLElement>('.mobile-menu');
    if (!menu) throw new Error('expected the menu');
    fireEvent.click(within(menu).getByText('Log in'));
    const login = await screen.findByRole('dialog', { name: /log in/i });
    expect(isLocked()).toBe(true);

    fireEvent.click(within(login).getByRole('link', { name: /sign up/i }));
    const signup = await screen.findByRole('dialog', { name: /sign up/i });
    expect(isLocked()).toBe(true);

    fireEvent.click(within(signup).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(isLocked()).toBe(false));
  });
});

describe('private pages', () => {
  it('send a guest from the family page to login and back', async () => {
    await openPage('/family');

    await waitFor(() => expect(currentUrl()).toBe('/login?returnTo=/family'));
  });

  it('send a parent from a child that is not theirs to the family page', async () => {
    logInAs(parent);

    await openPage('/family/zzz');

    await waitFor(() => expect(currentUrl()).toBe('/family'));
    expect(await screen.findByRole('link', { name: "Jamie's menu" })).toBeInTheDocument();
  });
});

describe('dialogs', () => {
  const closeLogin: [string, () => void][] = [
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    [
      'a click next to the dialog',
      () => {
        fireEvent.pointerDown(screen.getByRole('dialog'));
        fireEvent.click(screen.getByRole('dialog'));
      },
    ],
  ];

  it.each(closeLogin)('close on %s and lead back to where the guest was', async (_name, close) => {
    await openPage('/login?returnTo=%2Fbest');
    await screen.findByRole('dialog');

    close();

    await waitFor(() => expect(currentUrl()).toBe('/best'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lead to the gallery when the page behind needs an account', async () => {
    await openPage('/login?returnTo=%2Fmenu');
    await screen.findByRole('dialog');

    fireEvent.keyDown(document.body, { key: 'Escape' });

    await waitFor(() => expect(currentUrl()).toBe('/latest'));
  });

  it.each(['/login/', '/Login'])('lead to the gallery from %s as from /login', async (path) => {
    await openPage(path);
    await screen.findByRole('dialog');

    fireEvent.keyDown(document.body, { key: 'Escape' });

    await waitFor(() => expect(currentUrl()).toBe('/latest'));
  });

  it('open even when the page to return to is not a text', async () => {
    await openPage('/login?returnTo=1');

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
  });

  it('stay open when a text selection ends outside the field', async () => {
    await openPage('/login');

    fireEvent.pointerDown(await screen.findByLabelText('Password'));
    // The browser sends the click to the common parent of the press and the release.
    fireEvent.click(screen.getByRole('dialog'));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(currentUrl()).toBe('/login');
  });
});

describe('family', () => {
  it('show the invite link once it is created', async () => {
    logInAs(parent);
    answers['/session.createInvite'] = () => data({ token: 'abc' });
    await openPage('/family');

    fireEvent.click(await screen.findByRole('button', { name: 'Invite link' }));

    expect(await screen.findByLabelText('Invite link')).toHaveValue(`${globalThis.location.origin}/signup/parent/abc`);
  });

  it('keep the email dialog open until the email is accepted', async () => {
    logInAs(parent);
    answers['/users.update'] = () => refusal(400, 'Not possible');
    await openPage('/family');
    fireEvent.click(await screen.findByRole('button', { name: 'Add email' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add an email' }));
    const send = (email: string): void => {
      fireEvent.change(dialog.getByLabelText('E-mail address'), { target: { value: email } });
      fireEvent.click(dialog.getByRole('button', { name: 'Send invite' }));
    };

    send('nope');
    expect(await dialog.findByRole('alert')).toHaveTextContent('Email is invalid');

    send('jamie@example.com');
    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('Not possible'));

    answers['/users.update'] = () => data({ id: 'c1' });
    send('jamie@example.com');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keep the email dialog open while the email is on its way', async () => {
    logInAs(parent);
    let answer!: (value: Response) => void;
    answers['/users.update'] = () => new Promise<Response>((resolve) => (answer = resolve));
    await openPage('/family');
    fireEvent.click(await screen.findByRole('button', { name: 'Add email' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add an email' }));
    fireEvent.change(dialog.getByLabelText('E-mail address'), { target: { value: 'jamie@example.com' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Send invite' }));
    await waitFor(() => expect(answer).toBeDefined());

    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await act(async () => answer(refusal(500, 'Not sent')));

    expect(await dialog.findByRole('alert')).toHaveTextContent('Not sent');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('leads to the menu of a child', async () => {
    logInAs(parent);
    const getChild = vi.fn(() => data({ ...parent.children[0], sandwiches: [sandwich] }));
    answers['/users.byId'] = getChild;
    await openPage('/family');
    fireEvent.click(await screen.findByRole('link', { name: 'View menu' }));

    expect(await screen.findByRole('heading', { name: "Jamie's sandwich menu" })).toBeInTheDocument();
    expect(await screen.findByText('Turkey club')).toBeInTheDocument();
    expect(getChild).toHaveBeenCalledWith(expect.anything(), { userId: 'c1' });
  });

  it('shows a new child on the same page', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    logInAs(parent);
    answers['/session.createChild'] = () => {
      const child = { id: 'c2', name: 'Robin' };
      logInAs({ ...parent, children: [...parent.children, child] });
      return data(child);
    };
    await openPage('/family');

    fireEvent.click(await screen.findByRole('button', { name: 'Add child' }));
    fireEvent.change(screen.getByLabelText('Child name'), { target: { value: 'Robin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create child' }));

    const card = await screen.findByRole('heading', { name: 'Robin' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(currentUrl()).toBe('/family');
    expect(screen.getByRole('heading', { name: 'Jamie' })).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(scrollIntoView.mock.contexts[0]).toContainElement(card);

    // Only once: not again after a dialog that adds nobody.
    fireEvent.click(screen.getByRole('button', { name: 'Add child' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });

  it('is not managed by a child', async () => {
    logInAs({ ...parent, roles: ['user', 'child'], parents: [{ id: 'p1', name: 'Pat' }], children: [] });

    await openPage('/family');

    expect(await screen.findByText(/Only a parent/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add child' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'My family' })).not.toBeInTheDocument();
  });

  it('is open to a person without one', async () => {
    logInAs({ ...parent, roles: ['user'], parents: [], children: [] });

    await openPage('/family');

    expect(await screen.findByRole('button', { name: 'Add child' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'My family' }).length).toBeGreaterThan(0);
  });
});

describe('the pages about the app', () => {
  it('open from the footer without a login, and lead to each other', async () => {
    await openPage('/best');
    const footer = within(screen.getByRole('contentinfo'));

    fireEvent.click(footer.getByRole('link', { name: 'About' }));
    expect(await screen.findByText(/helps families plan their sandwiches/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'privacy policy' }));

    expect(await screen.findByRole('heading', { name: 'If you log in with Google' })).toBeInTheDocument();
    expect(currentUrl()).toBe('/privacy');
    expect(document.title).toBe('Privacy policy | SandwiCheck');

    fireEvent.click(footer.getByRole('link', { name: 'Terms' }));
    expect(await screen.findByRole('heading', { name: 'Allergies and diets' })).toBeInTheDocument();
  });

  it('show our email address only to those who ask for it', async () => {
    await openPage('/about');
    const button = await screen.findByRole('button', { name: 'our email address' });
    expect(document.body.innerHTML).not.toMatch(/mailto|@sandwicheck/);

    fireEvent.click(button);
    const link = screen.getByRole('link', { name: /^\w+@sandwicheck\.app$/ });
    expect(link).toHaveAttribute('href', `mailto:${link.textContent}`);
    expect(link).toHaveFocus();
  });
});

describe('gallery', () => {
  it('opens from the home address and leads to the best sandwiches', async () => {
    await openPage('/');
    await waitFor(() => expect(currentUrl()).toBe('/latest'));

    fireEvent.click(await screen.findByRole('link', { name: 'Best' }));

    expect(await screen.findByRole('heading', { name: 'Best sandwiches' })).toBeInTheDocument();
    expect(currentUrl()).toBe('/best');
    expect(document.title).toBe('Best sandwiches | SandwiCheck');
    for (const link of screen.getAllByRole('link', { name: 'Gallery' })) {
      expect(link).toHaveClass('active');
    }
  });

  it('names the tab after the open sandwich, and after the page once it is closed', async () => {
    await openPage('/latest?sandwichId=s1');
    await waitFor(() => expect(document.title).toBe('Turkey club | SandwiCheck'));

    fireEvent.keyDown(document.body, { key: 'Escape' });

    await waitFor(() => expect(document.title).toBe('Latest sandwiches | SandwiCheck'));
  });

  it('stays where it was scrolled to while a sandwich opens and closes', async () => {
    await openPage('/latest');
    const link = await screen.findByRole('link', { name: 'Open Turkey club' });
    vi.mocked(globalThis.scrollTo).mockClear();
    fireEvent.click(link);
    await waitFor(() => expect(currentUrl()).toBe('/latest?sandwichId=s1'));
    expect(await screen.findByRole('dialog', { name: 'Turkey club' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(currentUrl()).toBe('/latest'));
    expect(globalThis.scrollTo).not.toHaveBeenCalled();

    // Another page starts at its top.
    fireEvent.click(screen.getByRole('link', { name: 'Best' }));
    await waitFor(() => expect(globalThis.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 })));
  });

  it('shows the new number of votes when a sandwich is opened again', async () => {
    logInAs(parent);
    let votesCount = 0;
    const voteForIt = vi.fn(() => {
      votesCount = 1;
      return data({ ...sandwich, votesCount });
    });
    answers['/sandwiches.vote'] = voteForIt;
    answers['/sandwiches.byId'] = () => (votesCount ? new Promise(() => {}) : data(sandwich));
    await openPage('/latest?sandwichId=s1');
    const openSandwich = async (): Promise<HTMLElement> => screen.findByRole('dialog', { name: 'Turkey club' });

    fireEvent.click(within(await openSandwich()).getByRole('button', { name: 'Add to favorites' }));
    await waitFor(async () => expect(within(await openSandwich()).getByText('1')).toBeInTheDocument());
    expect(voteForIt).toHaveBeenCalledWith(expect.anything(), { sandwichId: 's1' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(await screen.findByRole('link', { name: 'Open Turkey club' }));

    expect(within(await openSandwich()).getByText('1')).toBeInTheDocument();
  });

  it('keeps a vote that was faster than the sandwich', async () => {
    logInAs(parent);
    const loads = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
    const loadSandwich = vi.fn(() => loads[Math.min(loadSandwich.mock.calls.length, 2) - 1]!.promise);
    answers['/sandwiches.byId'] = loadSandwich;
    answers['/sandwiches.vote'] = () => data({ ...sandwich, votesCount: 1 });
    await openPage('/latest');
    const openSandwich = async (): Promise<HTMLElement> => {
      fireEvent.click(await screen.findByRole('link', { name: 'Open Turkey club' }));
      return screen.findByRole('dialog', { name: 'Turkey club' });
    };

    fireEvent.click(within(await openSandwich()).getByRole('button', { name: 'Add to favorites' }));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByText('1')).toBeInTheDocument());
    await act(async () => loads[0]!.resolve(data(sandwich)));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const dialog = await openSandwich();
    loads[1]!.resolve(data({ ...sandwich, votesCount: 1 }));
    expect(await within(dialog).findByText('1')).toBeInTheDocument();
  });

  it('does not call itself empty before the sandwiches arrive', async () => {
    let answer!: (value: Response) => void;
    answers['/sandwiches.list'] = () => new Promise<Response>((resolve) => (answer = resolve));
    await openPage('/latest');
    await screen.findByText('Latest sandwiches');

    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    expect(screen.queryByText('This menu is empty.')).not.toBeInTheDocument();

    await waitFor(() => expect(answer).toBeDefined());
    await act(async () => answer(data([])));
    expect(await screen.findByText('This menu is empty.')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument();
  });

  it('shows the sandwiches before the ingredients arrive, and lets copy them after', async () => {
    const ingredients = Promise.withResolvers<Response>();
    answers['/ingredients.list'] = () => ingredients.promise;
    logInAs({ ...parent, favoriteSandwiches: ['s1'] });
    await openPage('/latest');
    const copy = await screen.findByRole('button', { name: 'Copy this sandwich' });
    expect(copy).toBeDisabled();

    ingredients.resolve(data([rye]));

    await waitFor(() => expect(copy).toBeEnabled());
  });
});

describe('gallery of a user with a diet', () => {
  const veganSandwich = { ...sandwich, id: 's2', name: 'Garden wrap', dietaryPreferences: ['vegetarian', 'vegan'] };
  /** Diets of each request for sandwiches, in order. */
  let asked: string[];

  beforeEach(() => {
    asked = [];
    answers['/sandwiches.list'] = (_url, input) => {
      const diets = getAskedDiets(input);
      asked.push(diets);
      return data(diets ? [veganSandwich] : [sandwich, veganSandwich]);
    };
    logInAs({ ...parent, dietaryPreferences: ['vegan', 'vegetarian', 'fish'] });
  });

  it('shows what fits the diet, says so, and shows the rest on demand', async () => {
    await openPage('/latest');
    expect(await screen.findByText('For your diet: Vegan')).toBeInTheDocument();
    expect(await screen.findByText('Garden wrap')).toBeInTheDocument();
    expect(screen.queryByText('Turkey club')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(await screen.findByText('Turkey club')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Only my diet' }));
    await waitFor(() => expect(screen.queryByText('Turkey club')).not.toBeInTheDocument());
    // The sandwiches for the diet are still known from the first time.
    expect(asked).toEqual(['vegetarian,vegan', '']);
  });

  it('never leaves other sandwiches under the name of the diet', async () => {
    await openPage('/latest');
    fireEvent.click(await screen.findByRole('button', { name: 'Show all' }));
    expect(await screen.findByText('Turkey club')).toBeInTheDocument();

    answers['/sandwiches.list'] = () => refusal(500, 'Not loaded');
    answers['/users.update'] = (_url, body) => data(body);
    fireEvent.click(screen.getByRole('button', { name: 'Change diet' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'My diet' }));
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Halal' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Not loaded')).toBeInTheDocument();
    expect(screen.queryByText('Turkey club')).not.toBeInTheDocument();
  });

  it('says that nothing fits the diet instead of calling the gallery empty', async () => {
    answers['/sandwiches.list'] = () => data([]);
    await openPage('/best');

    expect(await screen.findByText('No sandwich here fits your diet yet.')).toBeInTheDocument();
    expect(screen.queryByText('This menu is empty.')).not.toBeInTheDocument();
  });

  it('follows a change of the diet at once', async () => {
    answers['/users.update'] = (_url, body) => data(body);
    await openPage('/latest');
    fireEvent.click(await screen.findByRole('button', { name: 'Change diet' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'My diet' }));
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Halal' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('For your diet: Vegan, Halal')).toBeInTheDocument();
    await waitFor(() => expect(asked).toEqual(['vegetarian,vegan', 'vegetarian,vegan,halal']));
  });

  it('leaves the own menu whole', async () => {
    answers['/users.byId'] = () => data({ ...parent, sandwiches: [sandwich] });
    await openPage('/menu');

    expect(await screen.findByText('Turkey club')).toBeInTheDocument();
    expect(screen.queryByText(/For your diet/)).not.toBeInTheDocument();
  });
});

describe('diet of a guest', () => {
  const wholewheat = { ...rye, id: 'i2', name: 'Wholewheat', dietaryPreferences: ['vegetarian', 'vegan'] };

  const chooseVegan = async (opener: string): Promise<void> => {
    fireEvent.click(await screen.findByRole('button', { name: opener }));
    const dialog = within(await screen.findByRole('dialog', { name: 'My diet' }));
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Vegan' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  };

  it('is set in the gallery, filters it, and is still there on the next visit', async () => {
    const asked: string[] = [];
    answers['/sandwiches.list'] = (_url, input) => {
      asked.push(getAskedDiets(input));
      return data([sandwich]);
    };
    await openPage('/latest');
    expect(await screen.findByText('For every diet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Only my diet' })).not.toBeInTheDocument();

    await chooseVegan('Set diet');
    expect(await screen.findByText('For your diet: Vegan')).toBeInTheDocument();
    await waitFor(() => expect(asked).toEqual(['', 'vegan']));

    cleanup();
    await openPage('/best');
    expect(await screen.findByText('For your diet: Vegan')).toBeInTheDocument();
  });

  it('filters the gallery again when it changes after "Show all"', async () => {
    localStorage.setItem('guestDiets', '["halal"]');
    const asked: string[] = [];
    answers['/sandwiches.list'] = (_url, input) => {
      asked.push(getAskedDiets(input));
      return data([sandwich]);
    };
    await openPage('/latest');
    fireEvent.click(await screen.findByRole('button', { name: 'Show all' }));
    expect(await screen.findByText('For every diet')).toBeInTheDocument();

    await chooseVegan('Change diet');
    expect(await screen.findByText('For your diet: Vegan, Halal')).toBeInTheDocument();
    await waitFor(() => expect(asked).toEqual(['halal', '', 'vegan,halal']));
  });

  it('is set in the builder, which then offers only what fits', async () => {
    answers['/ingredients.list'] = () => data([rye, wholewheat]);
    // The first bread is random: take the last one, which fits.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    await openPage('/create');
    fireEvent.click(await screen.findByRole('button', { name: /^Edit Wholewheat/ }));
    expect(await screen.findByRole('radio', { name: 'Rye' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await chooseVegan('Diet');
    expect(await screen.findByRole('button', { name: /^Diet:\s*Vegan$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Edit Wholewheat/ }));
    expect(await screen.findByRole('radio', { name: 'Wholewheat' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Rye' })).not.toBeInTheDocument();
    random.mockRestore();
  });

  it('gives way to the diet of an account', async () => {
    localStorage.setItem('guestDiets', '["vegan"]');
    logInAs({ ...parent, dietaryPreferences: ['halal'] });
    await openPage('/latest');

    expect(await screen.findByText('For your diet: Halal')).toBeInTheDocument();
  });

  it('is ignored when what is stored is damaged', async () => {
    localStorage.setItem('guestDiets', '{"vegan":true}');
    await openPage('/latest');

    expect(await screen.findByText('For every diet')).toBeInTheDocument();
  });
});

describe('diet settings', () => {
  const listenToSaves = (): unknown[] => {
    const saved: unknown[] = [];
    answers['/users.update'] = (_url, input) => {
      saved.push(input);
      return data(input);
    };
    return saved;
  };
  const save = (dialog: HTMLElement): void => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  };

  it('set the diet of a child on their card', async () => {
    logInAs(parent);
    const saved = listenToSaves();
    await openPage('/family');
    expect(await screen.findByText('No diet set')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Set diet' }));
    const dialog = await screen.findByRole('dialog', { name: "Jamie's diet" });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Kosher' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Vegetarian' }));
    save(dialog);

    expect(await screen.findByText('Vegetarian, Kosher')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(saved).toEqual([{ userId: 'c1', dietaryPreferences: ['vegetarian', 'kosher'], canChangeDiet: false }]);
  });

  it('belong to the parent until they let the child change them, and can be taken back', async () => {
    logInAs(parent);
    const saved = listenToSaves();
    await openPage('/family');

    const toggle = async (): Promise<void> => {
      fireEvent.click(await screen.findByRole('button', { name: 'Set diet' }));
      const dialog = await screen.findByRole('dialog', { name: "Jamie's diet" });
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Jamie can change it too' }));
      save(dialog);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };

    expect(await screen.findByText('(only you can change it)')).toBeInTheDocument();
    await toggle();
    expect(screen.queryByText('(only you can change it)')).not.toBeInTheDocument();
    await toggle();
    expect(screen.getByText('(only you can change it)')).toBeInTheDocument();
    expect(saved).toEqual([
      { userId: 'c1', dietaryPreferences: [], canChangeDiet: true },
      { userId: 'c1', dietaryPreferences: [], canChangeDiet: false },
    ]);
  });

  it('say so when the server did not store the permission', async () => {
    logInAs(parent);
    answers['/users.update'] = () => data({ dietaryPreferences: ['vegan'] });
    await openPage('/family');
    fireEvent.click(await screen.findByRole('button', { name: 'Set diet' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Jamie can change it too' }));
    save(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Jamie still cannot change it');
    expect(screen.queryByText('Diet saved.')).not.toBeInTheDocument();
    expect(screen.getByText('(only you can change it)')).toBeInTheDocument();
  });

  it.each(['/menu', '/latest'])('are out of reach on %s for a child nobody allowed to change them', async (path) => {
    logInAs({ ...parent, dietaryPreferences: ['kosher'], parents: [{ id: 'p1' }] });
    answers['/users.byId'] = () => data({ sandwiches: [sandwich] });
    await openPage(path);

    expect(await screen.findByText('A parent sets your diet.')).toBeInTheDocument();
    expect(screen.getByText(/diet: Kosher/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change diet' })).not.toBeInTheDocument();
  });

  it('show the diet in the builder, but locked, for a child nobody allowed to change it', async () => {
    logInAs({ ...parent, dietaryPreferences: ['kosher'], parents: [{ id: 'p1' }] });
    answers['/ingredients.list'] = () => data([{ ...rye, dietaryPreferences: ['kosher'] }]);
    await openPage('/create');

    expect(await screen.findByRole('button', { name: /^Diet:\s*Kosher\s*\(a parent sets it\)$/ })).toBeDisabled();
  });

  it.each([
    ['whose parent allowed it', { canChangeDiet: true, parents: [{ id: 'p1' }] }],
    ['who has no parent any more', { canChangeDiet: false, parents: [] }],
  ])('are open to a child %s', async (_who, child) => {
    logInAs({ ...parent, dietaryPreferences: ['kosher'], ...child });
    await openPage('/latest');

    expect(await screen.findByRole('button', { name: 'Change diet' })).toBeInTheDocument();
  });

  it('clear the own diet from the menu, and keep the preferences that are not diets', async () => {
    logInAs({ ...parent, dietaryPreferences: ['halal', 'meat'] });
    const saved = listenToSaves();
    await openPage('/menu');

    expect(await screen.findByText('My diet: Halal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change diet' }));
    const dialog = await screen.findByRole('dialog', { name: 'My diet' });
    expect(within(dialog).getByRole('checkbox', { name: 'Halal' })).toBeChecked();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Halal' }));
    save(dialog);

    expect(await screen.findByText('My diet: not set')).toBeInTheDocument();
    expect(saved).toContainEqual({ userId: 'u1', dietaryPreferences: ['meat'] });
  });

  it('keep the dialog and the choice when saving fails', async () => {
    logInAs(parent);
    answers['/users.update'] = () => refusal(500, 'Not saved');
    await openPage('/family');
    fireEvent.click(await screen.findByRole('button', { name: 'Set diet' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Vegan' }));
    save(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Not saved');
    expect(within(dialog).getByRole('checkbox', { name: 'Vegan' })).toBeChecked();
    expect(screen.getByText('No diet set')).toBeInTheDocument();
  });
});

describe('logging in with an old password', () => {
  const typeAndLogIn = async (password: string): Promise<void> => {
    fireEvent.change(await screen.findByLabelText('E-mail address'), { target: { value: 'moe@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Log in' }));
  };

  it('offers the mail link for a new one, also when the old one is shorter than allowed today', async () => {
    const asked: unknown[] = [];
    answers['/auth/login'] = () =>
      json(403, {
        success: false,
        error: { status: 403, message: 'Choose a new password', code: ERROR_CODE.passwordResetRequired },
      });
    answers['/auth/forgot-password'] = (_url, input) => {
      asked.push(input);
      return json(200, { success: true, message: 'Sent' });
    };
    await openPage('/login');

    await typeAndLogIn('12345');
    fireEvent.click(await screen.findByRole('button', { name: 'Email me the link' }));

    expect(await screen.findByText(/link is on its way/)).toBeInTheDocument();
    expect(asked).toEqual([{ email: 'moe@example.com' }]);

    // Somebody else on the same page has not been sent anything yet.
    fireEvent.change(screen.getByLabelText('E-mail address'), { target: { value: 'jo@example.com' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Email me the link' }));
    await waitFor(() => expect(asked).toContainEqual({ email: 'jo@example.com' }));
  });

  it('can be shown while typing', async () => {
    await openPage('/login');
    const field = await screen.findByLabelText('Password');

    expect(field).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(field).toHaveAttribute('type', 'password');
  });
});

describe('logging in with Google', () => {
  const NAME = 'Continue with Google';

  it('is offered only when the server can do it', async () => {
    await openPage('/login');
    await screen.findByLabelText('Password');
    expect(screen.queryByRole('button', { name: NAME })).not.toBeInTheDocument();
    cleanup();

    answers['/session.canUseGoogle'] = () => data(true);
    await openPage('/login');
    expect(await screen.findByRole('button', { name: NAME })).toBeInTheDocument();
  });

  it('goes to the address from the server without asking anything', async () => {
    const asked: unknown[] = [];
    answers['/session.canUseGoogle'] = () => data(true);
    answers['/session.startGoogleLogin'] = (_url, input) => {
      asked.push(input);
      return data({ url: '#at-google' });
    };
    await openPage('/signup?returnTo=%2Fmenu');
    fireEvent.click(await screen.findByRole('button', { name: NAME }));
    await waitFor(() => expect(globalThis.location.hash).toBe('#at-google'));
    expect(asked).toEqual([{ acceptInvite: false, returnTo: '/menu' }]);
  });

  it('joins a family only after the consent', async () => {
    const asked: unknown[] = [];
    answers['/session.canUseGoogle'] = () => data(true);
    answers['/session.startGoogleLogin'] = (_url, input) => {
      asked.push(input);
      return data({ url: '#at-google' });
    };
    await openPage('/signup/parent/invite1');
    fireEvent.click(await screen.findByRole('button', { name: NAME }));
    expect(await screen.findByText(/agree to be added as a dependent to continue/)).toBeInTheDocument();
    expect(asked).toEqual([]);

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: NAME }));
    await waitFor(() => expect(asked).toEqual([{ inviteToken: 'invite1', acceptInvite: true }]));
  });

  it('opens the page the person came from when they are back', async () => {
    answers['/session.get'] = () => data({ activeUser: parent, actingAsChild: false });
    await openPage(`/login?google=${GOOGLE_RESULT.done}&returnTo=%2Ffamily`);

    await waitFor(() => expect(currentUrl()).toBe('/family'));
    expect(localStorage.getItem('loggedIn')).not.toBeNull();
  });

  it('says why it did not work', async () => {
    await openPage(`/login?google=${GOOGLE_RESULT.unconfirmed}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(/not confirmed yet/);
  });

  it.each(['__proto__', 'constructor', '{"toString":1}'])('still shows the login for ?google=%s', async (result) => {
    await openPage(`/login?google=${encodeURIComponent(result)}`);
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('password reset', () => {
  const submitNewPassword = async (): Promise<void> => {
    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'secret-one' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'secret-one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
  };

  it('keeps the form after a lost connection, since the link may still be good', async () => {
    answers['/auth/reset-password/token1'] = () => Promise.reject(new TypeError('Failed to fetch'));
    await openPage('/reset-password/token1');

    await submitNewPassword();

    expect(await screen.findByText(/No connection/)).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toHaveValue('secret-one');
  });

  it('offers a new link when this one is refused', async () => {
    answers['/auth/reset-password/token1'] = () =>
      json(401, { success: false, error: { status: 401, message: 'Invalid token' } });
    await openPage('/reset-password/token1');

    await submitNewPassword();

    expect(await screen.findByRole('link', { name: 'Request New Reset Link' })).toBeInTheDocument();
  });
});
