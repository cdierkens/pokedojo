import type { PlatformError } from "@effect/platform/Error";

import { Command as CliCommand } from "@effect/cli";
import { FileSystem, Command as PlatformCommand } from "@effect/platform";
import { Data, Effect, Either } from "effect";

import type { ScannedTrackedFile } from "../lib/browser-context-scan.js";

import {
  formatBrowserContextFindings,
  isScannableTrackedPath,
  scanBrowserContextFiles,
} from "../lib/browser-context-scan.js";

const MAX_SCAN_BYTES = 10_000_000n;

export class BrowserContextScanError extends Data.TaggedError("BrowserContextScanError")<{
  readonly reason: string;
}> {
  override get message(): string {
    return this.reason;
  }
}

const readTrackedEntry = (
  fs: FileSystem.FileSystem,
  filePath: string,
): Effect.Effect<ScannedTrackedFile, PlatformError> =>
  Effect.gen(function* () {
    if (!isScannableTrackedPath(filePath)) return { content: null, path: filePath };

    const link = yield* Effect.either(fs.readLink(filePath));
    if (Either.isRight(link)) return { content: null, path: filePath };

    const stat = yield* Effect.either(fs.stat(filePath));
    if (Either.isLeft(stat)) {
      if (stat.left._tag === "SystemError" && stat.left.reason === "NotFound") {
        return { content: null, path: filePath };
      }
      return yield* Effect.fail(stat.left);
    }
    if (stat.right.type !== "File" || stat.right.size > MAX_SCAN_BYTES) {
      return { content: null, path: filePath };
    }

    const content = yield* fs.readFileString(filePath);
    return { content: content.includes("\0") ? null : content, path: filePath };
  });

export const scanContextsCommand = CliCommand.make("scan-contexts").pipe(
  CliCommand.withDescription("Scan tracked files for browser context and credential material without printing values"),
  CliCommand.withHandler(() =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tracked = yield* PlatformCommand.string(PlatformCommand.make("git", "ls-files", "-z")).pipe(
        Effect.map((output) => output.split("\0").filter((entry) => entry.length > 0)),
      );
      const entries = yield* Effect.forEach(
        tracked,
        (filePath) => readTrackedEntry(fs, filePath),
        { concurrency: 8 },
      );
      const result = scanBrowserContextFiles(entries);

      if (result.findings.length > 0) {
        return yield* Effect.fail(
          new BrowserContextScanError({
            reason: [
              `Tracked browser context or credential material found (${result.findings.length} file(s)):`,
              formatBrowserContextFindings(result.findings),
              "Remove the files, rotate any credentials, and keep captures under ignored local paths or GCS.",
            ].join("\n"),
          }),
        );
      }

      yield* Effect.sync(() =>
        console.log(
          `Browser context scan passed: ${result.trackedFiles} tracked file(s), ${result.scannedFiles} content scanned, ${result.skippedFiles} skipped (binary, symlink, oversized, or missing).`,
        ),
      );
    }),
  ),
);
