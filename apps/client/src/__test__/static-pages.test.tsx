// @vitest-environment node
import { renderPages } from '@/static-pages';

const readPages = async (): Promise<Record<string, string>> => Object.fromEntries(await renderPages());

describe('the text pages as HTML', () => {
  it('can be read without JavaScript', async () => {
    const { about, privacy, terms } = await readPages();
    expect(about).toMatch(/<h1[^>]*>About SandwiCheck<\/h1>.*helps families plan.*<a href="\/privacy">/);
    expect(privacy).toMatch(/<h1[^>]*>Privacy policy<\/h1>.*If you log in with Google.*How long we keep it/);
    expect(terms).toMatch(/<h1[^>]*>Terms of service<\/h1>.*Allergies and diets.*<a href="\/privacy">/);
  });

  it('do not give our email address to programs that collect addresses', async () => {
    expect(JSON.stringify(await readPages())).not.toMatch(/@|mailto/);
  });
});
