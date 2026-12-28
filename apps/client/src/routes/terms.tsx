import { createFileRoute, Link } from '@tanstack/react-router';
import ContactLink from '@/components/ContactLink';
import TextPage from '@/components/TextPage';
import { ROUTE_PATHS } from '@/constants/route-paths';

export const Route = createFileRoute('/terms')({
  component: Terms,
});

function Terms(): React.JSX.Element {
  return (
    <TextPage title="Terms of service">
      <p>Last updated: 28 December 2026</p>
      <p>
        SandwiCheck (sandwicheck.app) is a free personal project. By using it you accept these terms. If you do not,
        please do not use it.
      </p>

      <h2>Allergies and diets</h2>
      <p>
        <strong>
          Do not rely on SandwiCheck for allergies, medical diets or religious rules. Labels such as vegan, kosher or
          halal are a help for planning and can be wrong. Always check the real food.
        </strong>
      </p>

      <h2>Your account</h2>
      <ul>
        <li>Use your own email address, and keep your password to yourself.</li>
        <li>Children need the consent of a parent. Parents are responsible for the accounts of their children.</li>
        <li>
          You can stop at any time. To delete your account, write to <ContactLink />.
        </li>
      </ul>

      <h2>Your sandwiches</h2>
      <ul>
        <li>Everybody can see the sandwiches you save, with the first word of your name.</li>
        <li>Write nothing that is illegal, hurtful or private, and no advertising.</li>
        <li>Do not attack the site, overload it, or try to get into the accounts of others.</li>
        <li>We can remove content and accounts that break these rules.</li>
      </ul>

      <h2>No guarantee</h2>
      <p>
        We do our best, but SandwiCheck comes as it is. It can have faults, lose data, change or end. As far as the law
        allows, we are not liable for damage from using it.
      </p>

      <h2>Privacy and contact</h2>
      <p>
        The <Link to={ROUTE_PATHS.PRIVACY}>privacy policy</Link> says what we store. If these terms change, you find the
        new version and its date here. Questions? Write to <ContactLink />.
      </p>
    </TextPage>
  );
}
