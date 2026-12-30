import type { PlatformError } from "@effect/platform/Error";

import { Command as CliCommand } from "@effect/cli";
import {
  CommandExecutor,
  FileSystem,
  Path,
  Command as PlatformCommand,
} from "@effect/platform";
import { Data, Effect, Either, Stream } from "effect";

import type { ScannedTrackedFile } from "../lib/browser-context-scan.js";

import {
  formatBrowserContextFindings,
  isScannableTrackedPath,
  scanBrowserContextFile,
} from "../lib/browser-context-scan.js";

const MAX_SCAN_BYTES = 10_000_000n;

export class BrowserContextScanError extends Data.TaggedError("BrowserContextScanError")<{
  readonly reason: string;
}> {
  override get message(): string {
    return this.reason;
  }
}

const runGit = (args: readonly string[]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const gitProcess = yield* PlatformCommand.start(PlatformCommand.make("git", ...args));
      const output = yield* gitProcess.stdout.pipe(Stream.decodeText(), Stream.mkString);
      const exitCode = yield* gitProcess.exitCode;
      if (exitCode !== 0) {
        return yield* Effect.fail(
          new BrowserContextScanError({
            reason: "git command failed; cannot scan tracked files.",
          }),
        );
      }
      return output;
    }),
  );

const parseIndexEntries = (output: string): ReadonlyMap<string, string> => {
  const entries = new Map<string, string>();
  for (const entry of output.split("\0")) {
    if (entry.length === 0) continue;
    const tab = entry.indexOf("\t");
    if (tab === -1) continue;
    const mode = entry.slice(0, tab).split(" ")[0];
    const filePath = entry.slice(tab + 1);
    if (mode !== undefined && filePath.length > 0 && !entries.has(filePath)) {
      entries.set(filePath, mode);
    }
  }
  return entries;
};

const readTrackedEntry = (
  fs: FileSystem.FileSystem,
  fullPath: string,
  displayPath: string,
  mode: string,
  divergent: boolean,
  readIndexBlob: () => Effect.Effect<
    string,
    BrowserContextScanError | PlatformError,
    CommandExecutor.CommandExecutor
  >,
): Effect.Effect<
  ScannedTrackedFile,
  BrowserContextScanError | PlatformError,
  CommandExecutor.CommandExecutor
> =>
  Effect.gen(function* () {
    if (
      !isScannableTrackedPath(displayPath) ||
      mode === "120000" ||
      mode === "160000"
    ) {
      return { content: null, path: displayPath };
    }

    if (divergent) {
      const blob = yield* readIndexBlob();
      if (new TextEncoder().encode(blob).byteLength > Number(MAX_SCAN_BYTES)) {
        return { content: null, oversized: true, path: displayPath };
      }
      return { content: blob.includes("\0") ? null : blob, path: displayPath };
    }

    const link = yield* Effect.either(fs.readLink(fullPath));
    if (Either.isRight(link)) return { content: null, path: displayPath };

    const stat = yield* Effect.either(fs.stat(fullPath));
    if (Either.isLeft(stat)) {
      if (stat.left._tag === "SystemError" && stat.left.reason === "NotFound") {
        return { content: null, path: displayPath };
      }
      return yield* Effect.fail(stat.left);
    }
    if (stat.right.type !== "File") return { content: null, path: displayPath };
    if (stat.right.size > MAX_SCAN_BYTES) {
      return { content: null, oversized: true, path: displayPath };
    }

    const content = yield* fs.readFileString(fullPath);
    return { content: content.includes("\0") ? null : content, path: displayPath };
  });
export const scanContextsCommand = CliCommand.make("scan-contexts").pipe(
  CliCommand.withDescription("Scan tracked files for browser context and credential material without printing values"),
  CliCommand.withHandler(() =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = (yield* runGit(["rev-parse", "--show-toplevel"])).trim();
      if (repoRoot.length === 0) {
        return yield* Effect.fail(
          new BrowserContextScanError({
            reason: "git rev-parse did not return a repository root; cannot scan tracked files.",
          }),
        );
      }

      const indexEntries = parseIndexEntries(
        yield* runGit(["-C", repoRoot, "ls-files", "-s", "-z"]),
      );
      const divergent = new Set(
        (yield* runGit(["-C", repoRoot, "diff", "--name-only", "-z", "--"]))
          .split("\0")
          .filter((entry) => entry.length > 0),
      );
      const tracked = [...indexEntries.keys()];
      const results = yield* Effect.forEach(
        tracked,
        (filePath) =>
          Effect.flatMap(
            readTrackedEntry(
              fs,
              path.join(repoRoot, filePath),
              filePath,
              indexEntries.get(filePath) ?? "100644",
              divergent.has(filePath),
              () => runGit(["-C", repoRoot, "show", `:${filePath}`]),
            ),
            (entry) => Effect.sync(() => scanBrowserContextFile(entry)),
          ),
        { concurrency: 8 },
      );
      const findings = results.flatMap((result) => (result.finding === null ? [] : [result.finding]));
      const scannedFiles = results.filter((result) => result.scanned).length;
      const result = {
        findings,
        scannedFiles,
        skippedFiles: results.length - scannedFiles,
        trackedFiles: results.length,
      };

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
