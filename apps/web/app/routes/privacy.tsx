import { H1, H2, P, Subtle, TextLink } from "@pokedojo/ui";
import { Link } from "react-router";

import { buildMeta, SITE_URL } from "~/lib/meta";

const listClass = "list-disc space-y-2 pl-6 leading-7 text-content-secondary";
const sectionClass = "space-y-3";

export function meta() {
  return [
    ...buildMeta({
      description:
        "How PokeDojo handles analytics, accounts and guest workspaces, Workshop data, newsletter email, and privacy choices.",
      title: "Privacy notice",
      type: "website",
      url: `${SITE_URL}/privacy`,
    }),
    { content: "noindex", name: "robots" },
  ];
}

export default function PrivacyRoute() {
  return (
    <div className="container mx-auto max-w-3xl px-6 py-12">
      <H1>Privacy notice</H1>
      <Subtle className="mt-2">Effective December 22, 2026</Subtle>

      <P className="mt-6 text-lg">
        This notice explains what PokeDojo collects, why, and the choices you have. It covers
        pokedojo.pro and the feedback board at feedback.pokedojo.pro.
      </P>

      <div className="mt-10 space-y-10">
        <section className={sectionClass}>
          <H2 className="text-2xl">Who is responsible</H2>
          <P>
            PokeDojo is run by Christopher Dierkens in Ohio, United States. For privacy questions
            or requests, email{" "}
            <TextLink href="mailto:cjdierkens@gmail.com">cjdierkens@gmail.com</TextLink>.
          </P>
        </section>

        <section className={sectionClass}>
          <H2 className="text-2xl">Information we collect</H2>
          <ul className={listClass}>
            <li>
              <strong className="text-content-primary">Account and guest workspace.</strong> On
              your first visit, Firebase Authentication creates an anonymous guest ID and stores
              it in your browser; the site-wide header starts this session. That ID is linked to
              the decks and other content you save. If you sign in, your guest workspace is linked
              to your account. Google sign-in provides your name, email address, and profile
              image. Email-link sign-in provides your email address. A session cookie keeps you
              signed in.
            </li>
            <li>
              <strong className="text-content-primary">Workshop and app content.</strong> We store
              the content you create or save, such as decks, game logs, Workshop inbox items, and
              tracker-sync device records. If you submit feedback, we store the post, comment, or
              vote and the account email you use on the feedback board.
            </li>
            <li>
              <strong className="text-content-primary">Newsletter.</strong> If you subscribe to the
              Dojo Dispatch, we store your email address and subscription status and use MailerSend
              to deliver the emails. Every issue includes an unsubscribe link.
            </li>
            <li>
              <strong className="text-content-primary">Analytics.</strong> Self-hosted Umami
              records page views, the referring page, browser, operating system, device type,
              screen size, language, approximate location derived from your IP address, performance
              measurements, error details, and actions such as signing in, creating a deck,
              uploading a battle log, exporting a deck, sharing a link, and clicking Feedback.
              Search query strings are excluded from stored page paths so sign-in and reset tokens
              are not captured.
            </li>
            <li>
              <strong className="text-content-primary">Hosting logs.</strong> Our hosting providers
              may keep standard request logs, including IP addresses, for security and operations.
            </li>
          </ul>
        </section>

        <section className={sectionClass}>
          <H2 className="text-2xl">How analytics works</H2>
          <P>
            Umami does not set cookies, store a persistent identifier in your browser, or track you
            across other websites. To group visits, our server turns your IP address and user
            agent into a rotating salted hash. The raw IP address is not stored in the analytics
            database. Each site has its own analytics ID, so visits are not linked across my other
            sites. Error reports are scrubbed for common sensitive values such as email addresses
            and tokens before they are sent.
          </P>
          <P>
            I use this data to understand how PokeDojo is used, keep it fast and reliable, and fix
            problems. I do not sell personal information, share it for cross-context behavioral
            advertising, or use it for targeted advertising.
          </P>
        </section>

        <section className={sectionClass}>
          <H2 className="text-2xl">Cookies and browser storage</H2>
          <P>
            PokeDojo sets cookies and browser storage only for authentication and security. The
            session cookie and Firebase Authentication storage are strictly necessary for signing
            in and keeping you signed in. Umami reads a single browser setting,{" "}
            <code>umami.disabled</code>, only to honor an analytics opt-out if one has been saved.
            There are no advertising pixels or third-party analytics scripts on PokeDojo.
          </P>
          <P>
            Some articles embed YouTube videos through youtube-nocookie.com. Google may set storage
            or cookies when you play a video. I do not currently respond to browser Do Not Track
            signals. Because analytics here does not follow you across sites, there is no
            cross-site profile to turn off. You can object to analytics at any time by emailing me.
          </P>
        </section>

        <section className={sectionClass}>
          <H2 className="text-2xl">Legal bases and retention</H2>
          <P>
            If you are in the EU or UK, I process account, Workshop, and feedback content to
            provide the service you request and to perform our agreement. I rely on my legitimate
            interest in running, securing, and improving PokeDojo for analytics and hosting logs,
            and in answering you when you email me. I rely on your consent for the newsletter, and
            you can withdraw it at any time with the unsubscribe link. You have the right to object
            to processing based on legitimate interests.
          </P>
          <P>
            Account information and Workshop content are kept while your account is active. Guest
            workspaces are kept until they are deleted or no longer needed. If you ask me to delete
            your account, I will delete or anonymize the associated content unless I need to keep
            something for legal or security reasons. Newsletter email is kept while you are
            subscribed. After you unsubscribe, the address stays in a suppression record so you
            are never emailed again, and you can ask me to delete it. Feedback posts are kept
            while the board is public or as long as needed to handle the request. Analytics
            events are kept only as long as they are useful for understanding usage and
            performance, and are reviewed at least once a year. Hosting logs are kept for a short
            period set by the hosting provider.
          </P>
        </section>

        <section className={sectionClass}>
          <H2 className="text-2xl">Service providers and transfers</H2>
          <P>
            PokeDojo runs on Google Cloud with Firebase Authentication and Firestore. MailerSend
            delivers newsletter email, and analytics are stored in Umami on Google Cloud with a
            Neon Postgres database. The feedback board at feedback.pokedojo.pro also runs on
            Google Cloud. These providers process data on my behalf and are based in or operate
            from the United States. Where personal data is transferred from the EU or UK, I rely on
            the providers&apos; standard contractual clauses and UK addendum.
          </P>
        </section>

        <section className={sectionClass}>
          <H2 className="text-2xl">Your rights</H2>
          <P>
            Depending on where you live, you may have the right to access, correct, delete,
            restrict, or object to processing of your personal data, to data portability, to
            withdraw consent, and to complain to a data protection authority. To make a request,
            email <TextLink href="mailto:cjdierkens@gmail.com">cjdierkens@gmail.com</TextLink>. I
            may ask for information that helps me verify your identity and locate the relevant
            records. If you used PokeDojo as a guest, signing in or sharing your device details may
            help me find the workspace.
          </P>
          <P>
            If you are a California resident, you may request to know, access, correct, or delete
            the personal information we hold about you, and you may ask how we collect, use, and
            disclose it. You may use an authorized agent. I will not discriminate against you for
            making a request. I do not sell or share personal information as those terms are
            defined by California law.
          </P>
        </section>

        <section className={sectionClass}>
          <H2 className="text-2xl">Children</H2>
          <P>
            PokeDojo is not directed to children under 13, and I do not knowingly collect personal
            information from them. If you believe a child has sent me personal information, email
            me and I will delete it.
          </P>
        </section>

        <section className={sectionClass}>
          <H2 className="text-2xl">Changes to this notice</H2>
          <P>
            If PokeDojo&apos;s data practices change, I will update this page and its effective
            date. Material changes will be described here.
          </P>
          <P>
            <Link className="text-brand underline underline-offset-2 hover:text-brand-accent" to="/">
              Back to PokeDojo
            </Link>
          </P>
        </section>
      </div>
    </div>
  );
}
