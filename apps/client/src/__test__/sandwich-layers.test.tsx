import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import SandwichLayers from '@/components/Sandwich/SandwichLayers';
import type { Ingredient, Sandwich } from '@/types/domain';

vi.mock('@tanstack/react-router', () => ({ Link: () => null, useNavigate: () => vi.fn() }));

const ingredient = (id: string, type: string, shape?: string): Ingredient =>
  ({ id, name: id, type, shape, imageBase: id, dietaryPreferences: [], displayPriority: 0 }) as Ingredient;
const catalog = [ingredient('rye', 'bread', 'round'), ingredient('swiss', 'cheese'), ingredient('ham', 'protein')];

const sandwich = {
  id: 's1',
  name: 'Club',
  image: 'club.png',
  ingredients: [
    { ingredientId: 'rye' },
    { ingredientId: 'swiss', portion: 'half' },
    { ingredientId: 'ham', portion: 'full' },
    { ingredientId: 'swiss', portion: 'double' },
  ],
} as Sandwich;

/** Every layer picture waits here until the test lets it load or fail. */
let loads: PromiseWithResolvers<void>[];
const finishLoading = (count = loads.length): Promise<void> =>
  act(async () => {
    for (const load of loads.slice(0, count)) load.resolve();
  });

const getButton = (): HTMLElement => screen.getByRole('button', { name: 'Show the layers' });
const getLayers = (): HTMLImageElement[] => [
  ...document.querySelectorAll<HTMLImageElement>('[aria-hidden="true"] img'),
];
const show = (ingredientsRawList = catalog): void => {
  render(<SandwichLayers sandwich={sandwich} ingredientsRawList={ingredientsRawList} />);
  fireEvent.load(screen.getByAltText('Club'));
};

describe('SandwichLayers', () => {
  beforeEach(() => {
    loads = [];
    HTMLImageElement.prototype.decode = () => {
      const load = Promise.withResolvers<void>();
      loads.push(load);
      return load.promise;
    };
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
  });

  it('draws every layer from the bread up, in the shape of the bread and in its own portion', () => {
    show();
    expect(getLayers().map((picture) => picture.src.split('/').at(-1))).toEqual([
      'rye_sliced.webp',
      'swiss_round_half.webp',
      'ham_round_full.webp',
      'swiss_round_double.webp',
    ]);
  });

  it.each(['load', 'error'] as const)('asks for the layers only after the %s of the whole picture', (type) => {
    render(<SandwichLayers sandwich={sandwich} ingredientsRawList={catalog} />);
    expect(getLayers()).toHaveLength(0);
    fireEvent[type](screen.getByAltText('Club'));
    expect(getLayers()).toHaveLength(4);
    expect(loads).toHaveLength(4);
  });

  it('comes apart also when there is no whole picture', async () => {
    render(<SandwichLayers sandwich={{ ...sandwich, image: '' }} ingredientsRawList={catalog} />);
    await finishLoading();
    fireEvent.click(getButton());
    expect(getButton()).toHaveAttribute('data-view', 'apart');
  });

  it('invites with a shake when all layers are loaded, and then comes apart', async () => {
    show();
    await finishLoading(3);
    expect(getButton()).toHaveAttribute('data-inviting', 'false');
    await finishLoading();
    expect(getButton()).toHaveAttribute('data-inviting', 'true');
    expect(getButton()).toHaveAttribute('data-view', 'together');

    // jsdom has no AnimationEvent, and React then listens for the old name.
    fireEvent(getButton(), new Event('webkitAnimationEnd', { bubbles: true }));
    expect(getButton()).toHaveAttribute('data-view', 'apart');
    expect(getButton()).toHaveAttribute('aria-pressed', 'true');
  });

  it('comes apart and together with every press, and no longer by itself', async () => {
    show();
    await finishLoading();
    fireEvent.click(getButton());
    expect(getButton()).toHaveAttribute('data-view', 'apart');
    fireEvent.click(getButton());
    expect(getButton()).toHaveAttribute('data-view', 'together');
    expect(getButton()).toHaveAttribute('data-inviting', 'false');
  });

  it('remembers a press while the layers are still loading', async () => {
    show();
    fireEvent.click(getButton());
    expect(getButton()).toHaveAttribute('data-view', 'together');
    await finishLoading();
    expect(getButton()).toHaveAttribute('data-view', 'apart');
  });

  it('is only the whole picture when a layer cannot be loaded', async () => {
    show();
    await act(async () => loads[2]?.reject(new Error('Not found')));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByAltText('Club')).toBeInTheDocument();
  });

  it('is only the whole picture when an ingredient is not in the catalog any more', () => {
    show(catalog.slice(0, 2));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByAltText('Club')).toBeInTheDocument();
  });

  describe('leaning', () => {
    let frames: FrameRequestCallback[];
    let time: number;
    const runFrame = (): void => {
      time += 16;
      for (const frame of frames.splice(0)) frame(time);
    };
    const settle = (): void => {
      while (frames.length > 0) runFrame();
    };
    const getLean = (): number[] => {
      const { style } = screen.getByTestId('circle');
      return ['--lean-x', '--lean-y'].map((name) => Number(style.getPropertyValue(name)));
    };
    const moveTo = (clientX: number, clientY: number, pointerType = 'mouse'): void => {
      fireEvent(document, new PointerEvent('pointermove', { clientX, clientY, pointerType }));
    };
    const tilt = (beta: number | null, gamma: number | null): void => {
      fireEvent(globalThis.window, Object.assign(new Event('deviceorientation'), { beta, gamma }));
      settle();
    };
    /** The device has the media features given here, and no others. */
    const showOn = async (...features: string[]): Promise<void> => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: features.some((feature) => query.includes(feature)),
      }));
      render(
        <div className="card-orb" data-testid="circle">
          <SandwichLayers sandwich={sandwich} ingredientsRawList={catalog} />
        </div>,
      );
      fireEvent.load(screen.getByAltText('Club'));
      await finishLoading();
    };

    beforeEach(() => {
      frames = [];
      time = 0;
      vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
      vi.stubGlobal('cancelAnimationFrame', () => {
        frames = [];
      });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('glides to the mouse only while it is apart, and back when it closes', async () => {
      await showOn();
      moveTo(500, 500);
      expect(frames).toHaveLength(0);

      fireEvent.click(getButton());
      moveTo(globalThis.innerWidth, 0);
      runFrame();
      const [firstStep = 0] = getLean();
      runFrame();
      const [secondStep = 0] = getLean();
      // It starts softly.
      expect(firstStep).toBeGreaterThan(0);
      expect(secondStep - firstStep).toBeGreaterThan(firstStep);
      settle();
      expect(getLean()).toEqual([1, 0]);

      fireEvent.click(getButton());
      runFrame();
      expect(getLean()[0]).toBeGreaterThan(0.5);
      moveTo(0, globalThis.innerHeight);
      settle();
      expect(getLean()).toEqual([0, 0]);
    });

    it('rests while the mouse is over the middle of the circle, wherever that is on the screen', async () => {
      await showOn();
      const dialog = document.createElement('div');
      dialog.getBoundingClientRect = () => new DOMRect(100, 50, 600, 600);
      const place = { offsetParent: dialog, offsetLeft: 20, offsetTop: 30, offsetWidth: 200, offsetHeight: 200 };
      for (const [name, value] of Object.entries(place)) {
        Object.defineProperty(screen.getByTestId('circle'), name, { value });
      }
      fireEvent.click(getButton());

      moveTo(220 - globalThis.innerWidth / 4, 180 + globalThis.innerHeight / 4);
      settle();
      expect(getLean()).toEqual([-0.5, 0.5]);
      moveTo(220, 180);
      settle();
      expect(getLean()).toEqual([0, 0]);
    });

    it('stays still under a finger, and for people who turned animations off', async () => {
      await showOn();
      fireEvent.click(getButton());
      moveTo(0, 0, 'touch');
      expect(frames).toHaveLength(0);
      cleanup();

      loads = [];
      await showOn('reduced-motion');
      fireEvent.click(getButton());
      moveTo(0, 0);
      expect(frames).toHaveLength(0);
    });

    it('slides downhill on a phone, from the way it is held', async () => {
      await showOn('coarse');
      fireEvent.click(getButton());
      tilt(null, null);
      tilt(45, 0);
      expect(getLean()).toEqual([0, 0]);

      tilt(45, 10);
      expect(getLean()[0]).toBeGreaterThan(0.2);
      tilt(35, 0);
      expect(getLean()[0]).toBeCloseTo(0, 1);
      expect(getLean()[1]).toBeLessThan(-0.2);
      tilt(45, 80);
      expect(getLean()[0]).toBe(1);
    });

    it('slides downhill on a phone turned on its side', async () => {
      vi.stubGlobal('screen', { orientation: { angle: 90 } });
      await showOn('coarse');
      fireEvent.click(getButton());
      tilt(0, -45);
      // The right side of the screen is the bottom of the phone now.
      tilt(10, -45);
      expect(getLean()[0]).toBeGreaterThan(0.2);
      expect(getLean()[1]).toBeCloseTo(0, 1);
    });
  });
});
