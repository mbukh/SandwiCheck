import { render, screen } from '@testing-library/react';
import App from '@/App';
import { data, stubServer } from './fakeServer';
import { fakeLocalStorage } from './localStorageMock';

describe('Render the App', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeAll(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: fakeLocalStorage,
      configurable: true,
    });
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
    });
  });

  beforeEach(() => {
    globalThis.localStorage.clear();
    stubServer(() => ({ '/ingredients.list': () => data([]), '/sandwiches.list': () => data([]) }));
  });

  it('renders the app', async () => {
    render(<App />);

    const logoText = await screen.findByText(/Let us/i);
    expect(logoText).toBeInTheDocument();
  });
});
