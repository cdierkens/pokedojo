import type {
  EmailRenderError,
  MailerSendClientInterface,
  RenderedDraftReadyEmail,
} from "@pokedojo/email";

import {
  MailerSendClient,
  MailerSendConfig,
  renderDraftReadyEmail,
} from "@pokedojo/email";
import { Context, Data, Effect, Layer } from "effect";

export interface DraftApprovalEdition {
  readonly id: string;
  readonly sections: readonly {
    readonly stories: readonly unknown[];
  }[];
}

export type DraftApprovalNotificationKind = "config" | "provider" | "render";

export interface DraftApprovalNotifierService {
  readonly enabled: boolean;
  readonly notifyDraftReady: (
    edition: DraftApprovalEdition,
  ) => Effect.Effect<void, DraftApprovalNotificationError>;
}

export class DraftApprovalNotificationError extends Data.TaggedError(
  "DraftApprovalNotificationError",
)<{
  readonly cause?: unknown;
  readonly editionId: string;
  readonly kind: DraftApprovalNotificationKind;
  readonly message: string;
}> {}

export const DraftApprovalNotifier = Context.GenericTag<DraftApprovalNotifierService>(
  "@pokedojo/DraftApprovalNotifier",
);

export interface DraftApprovalRecipientConfig {
  readonly recipientEmail: string;
}

export const DraftApprovalRecipientConfig = Context.GenericTag<DraftApprovalRecipientConfig>(
  "@pokedojo/DraftApprovalRecipientConfig",
);

export const DisabledDraftApprovalNotifier: DraftApprovalNotifierService = {
  enabled: false,
  notifyDraftReady: () => Effect.void,
};

export interface DraftApprovalMailerConfig {
  readonly apiKey: string;
  readonly fromEmail: string;
  readonly fromName: string;
}

export interface DraftApprovalNotifierDeps {
  readonly mailerClient: MailerSendClientInterface;
  readonly mailerConfig: DraftApprovalMailerConfig;
  readonly recipient: DraftApprovalRecipientConfig;
  readonly renderEmail?: (props: {
    readonly editionId: string;
    readonly publishCommand: string;
    readonly sectionCount: number;
    readonly storyCount: number;
  }) => Effect.Effect<RenderedDraftReadyEmail, EmailRenderError>;
}

export function makeDraftApprovalNotifier(
  deps: DraftApprovalNotifierDeps,
): DraftApprovalNotifierService {
  const renderEmail = deps.renderEmail ?? renderDraftReadyEmail;

  return {
    enabled: true,
    notifyDraftReady: (edition) =>
      Effect.gen(function* () {
        const apiKey = deps.mailerConfig.apiKey.trim();
        const fromEmail = deps.mailerConfig.fromEmail.trim();
        const recipientEmail = deps.recipient.recipientEmail.trim();

        if (!apiKey || !fromEmail || !recipientEmail) {
          return yield* Effect.fail(
            new DraftApprovalNotificationError({
              editionId: edition.id,
              kind: "config",
              message:
                "MailerSend API key, sender address, and approval recipient are required",
            }),
          );
        }

        const sectionCount = edition.sections.length;
        const storyCount = edition.sections.reduce(
          (total, section) => total + section.stories.length,
          0,
        );
        const publishCommand = `pnpm ops newsletter publish ${edition.id}`;

        const rendered = yield* renderEmail({
          editionId: edition.id,
          publishCommand,
          sectionCount,
          storyCount,
        }).pipe(
          Effect.mapError(
            (cause) =>
              new DraftApprovalNotificationError({
                cause,
                editionId: edition.id,
                kind: "render",
                message: `Failed to render Draft Ready email for ${edition.id}`,
              }),
          ),
        );

        yield* deps.mailerClient
          .sendEmail({
            html: rendered.html,
            subject: rendered.subject,
            text: rendered.text,
            to: [{ email: recipientEmail }],
          })
          .pipe(
            Effect.mapError(
              (cause) =>
                new DraftApprovalNotificationError({
                  cause,
                  editionId: edition.id,
                  kind: "provider",
                  message: `Failed to send Draft Ready email for ${edition.id}`,
                }),
            ),
          );
      }),
  };
}

export const DraftApprovalNotifierLive = Layer.effect(
  DraftApprovalNotifier,
  Effect.gen(function* () {
    const mailerClient = yield* MailerSendClient;
    const mailerConfig = yield* MailerSendConfig;
    const recipient = yield* DraftApprovalRecipientConfig;
    return makeDraftApprovalNotifier({ mailerClient, mailerConfig, recipient });
  }),
);
