import { createFileRoute, Link } from '@tanstack/react-router';
import ContactLink from '@/components/ContactLink';
import TextPage from '@/components/TextPage';
import { ROUTE_PATHS } from '@/constants/route-paths';

export const Route = createFileRoute('/about')({
  component: About,
});

// The home page in the Google settings: Google wants it to describe the app and to link to the privacy policy.
function About(): React.JSX.Element {
  return (
    <TextPage title="About SandwiCheck">
      <p>
        SandwiCheck helps families plan their sandwiches. Build a sandwich from many ingredients, save it to your menu,
        and find ideas in the gallery.
      </p>
      <p>
        Parents can add their children, see what each of them wants to eat, and set diets such as vegetarian, vegan,
        kosher or halal.
      </p>

      <h2>Your account</h2>
      <p>You can look around and build a sandwich without an account. To save sandwiches you need one.</p>
      <p>
        If you log in with Google, we get your name, your email address and the ID of your Google account. We use them
        to make your account and to log you in. We cannot see your mails, contacts or files. The{' '}
        <Link to={ROUTE_PATHS.PRIVACY}>privacy policy</Link> says more.
      </p>

      <h2>Good to know</h2>
      <p>
        SandwiCheck is free, has no ads, and is a personal project. Read the{' '}
        <Link to={ROUTE_PATHS.TERMS}>terms of service</Link>, or write to <ContactLink />.
      </p>

      <Link to={ROUTE_PATHS.CREATE} className="button button-primary mt-3 no-underline!">
        Build a sandwich
      </Link>
    </TextPage>
  );
}
