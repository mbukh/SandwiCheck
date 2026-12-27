import { createFileRoute } from '@tanstack/react-router';
import ContactLink from '@/components/ContactLink';
import TextPage from '@/components/TextPage';

export const Route = createFileRoute('/privacy')({
  component: Privacy,
});

// Keep it true: whoever changes what the app stores, shows or sends changes this page and its date too.
function Privacy(): React.JSX.Element {
  return (
    <TextPage title="Privacy policy">
      <p>Last updated: 29 December 2026</p>
      <p>
        SandwiCheck (sandwicheck.app) is a free personal project that helps families plan their sandwiches. It has no
        ads, no tracking and no statistics, and we do not sell or rent your data. For any question about your data write
        to <ContactLink />.
      </p>

      <h2>What we store, and why</h2>
      <ul>
        <li>
          Your name and email address: to make your account, to log you in, and to send you mails about your account. A
          child&apos;s account that a parent manages needs only a name.
        </li>
        <li>Your password, only as a hash, never as plain text: to log you in.</li>
        <li>Your sandwiches, menu and votes: to show them to you and to others, as described below.</li>
        <li>Who is in your family: so that parents can plan for their children.</li>
        <li>When you logged in: to keep you logged in.</li>
        <li>
          Your diet, if you or a parent set one: to show the sandwiches that fit. It is optional. A diet can say
          something about religion or health, so leave it empty if you do not want us to store it.
        </li>
      </ul>
      <p>
        The server also writes technical logs, which can include your IP address. We use them only to find faults and to
        stop abuse.
      </p>

      <h2>If you log in with Google</h2>
      <ul>
        <li>
          <strong>What we get:</strong> your name, your email address and the ID of your Google account. Google can also
          send details such as your picture; we do not store them. We cannot see your mails, contacts, files or your
          Google password.
        </li>
        <li>
          <strong>How we use it:</strong> to make your account and to log you in. From then on your name and email
          address are used like those of every other account, as this page describes.
        </li>
        <li>
          <strong>Who gets it:</strong> nobody but the services listed below, which run SandwiCheck for us, and the
          people listed under &quot;What others can see&quot;.
        </li>
        <li>
          <strong>What we never do with it:</strong> sell it, use it for ads, or train AI models with it.
        </li>
        <li>
          <strong>How long we keep it:</strong> until you delete your account, as described below. You can also remove
          SandwiCheck in the settings of your Google account.
        </li>
      </ul>

      <h2>What others can see</h2>
      <ul>
        <li>Everybody can see the sandwiches you save, with the first word of your name.</li>
        <li>
          Your family can see your name, email address, diet and menu: your parents and children here, and their parents
          and children. Parents can also change the accounts of their children.
        </li>
        <li>Other visitors cannot see your email address or your diet.</li>
      </ul>

      <h2>Children</h2>
      <p>
        Children should use SandwiCheck only with the consent of a parent, who can add them without an email address. A
        nickname is enough. Parents can ask us at any time to show or delete the data of their child.
      </p>

      <h2>Services we use</h2>
      <p>They process data for us, some of them in other countries:</p>
      <ul>
        <li>MongoDB Atlas: the database</li>
        <li>Akamai (Linode): our server</li>
        <li>GitHub Pages: this website</li>
        <li>Brevo: mails about your account, such as a new password</li>
        <li>Google: only if you log in with Google</li>
        <li>
          Have I Been Pwned: tells us whether a new password is known from a leak. It gets only the first 5 characters
          of a hash, never the password or who you are.
        </li>
      </ul>

      <h2>Cookies and your browser</h2>
      <p>
        We set only cookies that the login needs. A login ends when you log out, after 30 days without a visit, and
        after 180 days at the latest. Your browser also keeps a few things for you, such as an unsaved sandwich.
      </p>

      <h2>How we protect it</h2>
      <p>
        The connection between you and SandwiCheck is encrypted. Passwords, logins and the links in our mails are stored
        only as hashes.
      </p>

      <h2>How long we keep it, and how to delete it</h2>
      <p>
        We keep your data as long as you have an account. To see, correct or delete it, write to <ContactLink /> from
        the email address of the account. We answer within 30 days. When we delete an account, its name, email address,
        password, diet, menu and Google ID are gone. Its sandwiches stay in the gallery without your name, unless you
        want them deleted too. Tell us also whether to delete the accounts of your children.
      </p>

      <h2>Changes</h2>
      <p>If this policy changes, you find the new version and its date here. We tell you about big changes by email.</p>
    </TextPage>
  );
}
