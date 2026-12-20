import type { NewsletterEditionDoc } from "@pokedojo/db";

import { highlightVerb } from "@pokedojo/db/newsletter-verb";
import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import * as React from "react";

export interface NewsletterEditionEmailProps {
  readonly edition: NewsletterEditionDoc;
  readonly unsubscribeUrl: string;
}

export function NewsletterEditionEmail({ edition, unsubscribeUrl }: NewsletterEditionEmailProps) {
  return (
    <Html>
      <Head>
        <style>{`
          body a { color: #60a5fa; }
        `}</style>
      </Head>
      <Preview>Dojo Dispatch: {edition.intro.slice(0, 80)}</Preview>
      <Body style={bodyStyle}>
        <Container style={containerStyle}>
          {/* Header */}
          <Section style={headerStyle}>
            <Heading style={logoStyle}>⚡ Dojo Dispatch</Heading>
          </Section>

          {/* Intro */}
          <Section style={introSectionStyle}>
            <Text style={introStyle}>{edition.intro}</Text>
          </Section>

          <Hr style={dividerStyle} />

          {/* Sections */}
          {edition.sections.map((section) => (
            <Section key={section.category} style={sectionStyle}>
              <Heading as="h2" style={sectionHeadingStyle}>
                {section.emoji} {section.category.replace(/-/g, " ")}
              </Heading>
              {section.stories.map((story, i) => {
                const highlightUrlSet = new Set(
                  (story.highlights ?? []).map((h) => h.url.toLowerCase()),
                );
                const highlightSources = story.sources.filter((s) =>
                  highlightUrlSet.has(s.url.toLowerCase()),
                );
                const supportingSources = story.sources.filter(
                  (s) => !highlightUrlSet.has(s.url.toLowerCase()),
                );

                return (
                  <Section key={`${section.category}-${String(i)}`} style={storyStyle}>
                    <Heading as="h3" style={storyHeadlineStyle}>
                      {story.headline}
                    </Heading>
                    <Text style={storyBlurbStyle}>{story.blurb}</Text>

                    {highlightSources.map((src) => (
                      <Text key={src.url} style={highlightLineStyle}>
                        <span style={highlightVerbStyle}>{highlightVerb(src.label)} → </span>
                        <Link href={src.url} style={highlightLinkStyle}>
                          {src.title ?? src.label}
                        </Link>
                        <span style={highlightMetaStyle}> · {src.label} ↗</span>
                      </Text>
                    ))}

                    {supportingSources.length > 0 && (
                      <Text style={sourcesStyle}>
                        {highlightSources.length > 0 && (
                          <span style={supportingLabelStyle}>More coverage: </span>
                        )}
                        {supportingSources.map((src, j) => (
                          <React.Fragment key={src.url}>
                            {j > 0 && " · "}
                            <Link href={src.url} style={sourceLinkStyle} title={src.title ?? src.label}>
                              {src.label} ↗
                            </Link>
                          </React.Fragment>
                        ))}
                      </Text>
                    )}
                  </Section>
                );
              })}
            </Section>
          ))}

          <Hr style={dividerStyle} />

          {/* CTA */}
          <Section style={ctaSectionStyle}>
            <Text style={ctaHeadingStyle}>Free tools for tournament prep</Text>
            <Text style={ctaBodyStyle}>
              Search cards by function, check deck legality, and review your game
              logs at PokeDojo.
            </Text>
            <Link href="https://pokedojo.pro" style={ctaLinkStyle}>
              Explore PokeDojo →
            </Link>
          </Section>

          {/* Footer */}
          <Section style={footerStyle}>
            <Text style={footerTextStyle}>
              You're receiving this because you subscribed to the Dojo Dispatch.
            </Text>
            <Text style={footerTextStyle}>
              <Link href={unsubscribeUrl} style={footerLinkStyle}>
                Unsubscribe
              </Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

// --- Styles ---

const bodyStyle: React.CSSProperties = {
  backgroundColor: "#0f0f23",
  color: "#94a3b8",
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  margin: "0",
  padding: "0",
  textAlign: "center" as const,
};

const containerStyle: React.CSSProperties = {
  margin: "0 auto",
  maxWidth: "600px",
  padding: "20px",
  textAlign: "left" as const,
};

const headerStyle: React.CSSProperties = {
  padding: "20px 0",
  textAlign: "center" as const,
};

const logoStyle: React.CSSProperties = {
  color: "#fbbf24",
  fontSize: "28px",
  fontWeight: "bold",
  margin: "0",
};

const introSectionStyle: React.CSSProperties = {
  padding: "10px 0 20px",
};

const introStyle: React.CSSProperties = {
  color: "#e2e8f0",
  fontSize: "16px",
  lineHeight: "1.6",
};

const dividerStyle: React.CSSProperties = {
  borderColor: "#2d2d44",
  margin: "20px 0",
};

const sectionStyle: React.CSSProperties = {
  padding: "10px 0",
};

const sectionHeadingStyle: React.CSSProperties = {
  color: "#fbbf24",
  fontSize: "20px",
  fontWeight: "600",
  margin: "0 0 16px",
  textTransform: "capitalize" as const,
};

const storyStyle: React.CSSProperties = {
  backgroundColor: "#1a1a2e",
  borderRadius: "8px",
  marginBottom: "12px",
  padding: "16px",
};

const storyHeadlineStyle: React.CSSProperties = {
  color: "#f1f5f9",
  fontSize: "16px",
  fontWeight: "600",
  margin: "0 0 8px",
};

const storyBlurbStyle: React.CSSProperties = {
  color: "#94a3b8",
  fontSize: "14px",
  lineHeight: "1.5",
  margin: "0 0 8px",
};

const sourcesStyle: React.CSSProperties = {
  fontSize: "12px",
  margin: "0",
};

const sourceLinkStyle: React.CSSProperties = {
  color: "#60a5fa",
  textDecoration: "none",
};

const highlightLineStyle: React.CSSProperties = {
  color: "#e2e8f0",
  fontSize: "14px",
  fontWeight: 600,
  lineHeight: "1.5",
  margin: "6px 0 0",
};

const highlightVerbStyle: React.CSSProperties = {
  color: "#fbbf24",
  fontWeight: 700,
};

const highlightLinkStyle: React.CSSProperties = {
  color: "#e2e8f0",
  fontWeight: 600,
  textDecoration: "underline",
};

const highlightMetaStyle: React.CSSProperties = {
  color: "#94a3b8",
  fontSize: "12px",
  fontWeight: 400,
};

const supportingLabelStyle: React.CSSProperties = {
  color: "#64748b",
  fontSize: "11px",
  textTransform: "uppercase",
};

const ctaSectionStyle: React.CSSProperties = {
  backgroundColor: "#1a1a2e",
  border: "1px solid #2d2d44",
  borderRadius: "12px",
  margin: "20px 0",
  padding: "24px",
  textAlign: "center" as const,
};

const ctaHeadingStyle: React.CSSProperties = {
  color: "#fbbf24",
  fontSize: "20px",
  fontWeight: "700",
  margin: "0 0 10px",
};

const ctaBodyStyle: React.CSSProperties = {
  color: "#e2e8f0",
  fontSize: "14px",
  lineHeight: "1.6",
  margin: "0 0 16px",
};

const ctaLinkStyle: React.CSSProperties = {
  backgroundColor: "#fbbf24",
  borderRadius: "9999px",
  color: "#0f0f23",
  display: "inline-block",
  fontSize: "14px",
  fontWeight: "700",
  padding: "12px 18px",
  textDecoration: "none",
};

const footerStyle: React.CSSProperties = {
  padding: "20px 0",
  textAlign: "center" as const,
};

const footerTextStyle: React.CSSProperties = {
  color: "#64748b",
  fontSize: "12px",
  margin: "4px 0",
};

const footerLinkStyle: React.CSSProperties = {
  color: "#94a3b8",
  textDecoration: "underline",
};

