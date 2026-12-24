import { Body, Container, Head, Heading, Hr, Html, Preview, Section, Text } from "@react-email/components";
import * as React from "react";

export interface DraftReadyEmailProps {
  readonly editionId: string;
  readonly publishCommand: string;
  readonly sectionCount: number;
  readonly storyCount: number;
}

export function DraftReadyEmail({
  editionId,
  publishCommand,
  sectionCount,
  storyCount,
}: DraftReadyEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>Dojo Dispatch {editionId} draft ready for approval</Preview>
      <Body style={bodyStyle}>
        <Container style={containerStyle}>
          <Heading style={headingStyle}>Draft ready for approval</Heading>
          <Text style={factStyle}>Edition: {editionId}</Text>
          <Text style={factStyle}>Sections: {sectionCount}</Text>
          <Text style={factStyle}>Stories: {storyCount}</Text>
          <Hr style={dividerStyle} />
          <Section>
            <Text style={noteStyle}>The draft is not public until you publish it:</Text>
            <Text style={commandStyle}>{publishCommand}</Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export function draftReadySubject(editionId: string): string {
  return `Dojo Dispatch ${editionId} draft ready for approval`;
}

const bodyStyle: React.CSSProperties = {
  backgroundColor: "#0f0f23",
  color: "#e2e8f0",
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  margin: "0",
  padding: "0",
};

const containerStyle: React.CSSProperties = {
  margin: "0 auto",
  maxWidth: "600px",
  padding: "24px",
};

const headingStyle: React.CSSProperties = {
  color: "#fbbf24",
  fontSize: "22px",
  margin: "0 0 16px",
};

const factStyle: React.CSSProperties = {
  color: "#e2e8f0",
  fontSize: "15px",
  margin: "4px 0",
};

const dividerStyle: React.CSSProperties = {
  borderColor: "#2d2d44",
  margin: "16px 0",
};

const noteStyle: React.CSSProperties = {
  color: "#94a3b8",
  fontSize: "14px",
  margin: "0 0 8px",
};

const commandStyle: React.CSSProperties = {
  backgroundColor: "#1a1a2e",
  borderRadius: "6px",
  color: "#fbbf24",
  fontFamily: "monospace",
  fontSize: "14px",
  margin: "0",
  padding: "10px 12px",
};
