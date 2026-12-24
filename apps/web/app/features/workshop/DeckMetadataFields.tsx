import type { RulesetRef } from "@pokedojo/types";

import { normalizeRulesetRef, resetFormatOnRulesetChange } from "@pokedojo/logic";
import { isKnownRulesetId, KNOWN_RULESET_IDS, KNOWN_RULESET_LABELS } from "@pokedojo/types";
import { Callout, Field, Input, Select } from "@pokedojo/ui";
import { useId, useRef, useState } from "react";

import type { CurrentFormatWindow } from "./loaders";

const OPEN_RULESET = "__open";
const CUSTOM_FORMAT = "__custom";

export interface DeckMetadataFieldErrors {
  readonly format?: string;
  readonly rulesetId?: string;
  readonly rulesetLabel?: string;
}

export interface DeckMetadataFieldsProps {
  readonly candidateFormats?: readonly string[];
  readonly className?: string;
  readonly currentWindow: CurrentFormatWindow;
  /** `undefined` seeds the current window for Standard; `null`/`""` means Not set. */
  readonly defaultFormat?: null | string;
  readonly defaultRuleset?: RulesetRef;
  readonly disabled?: boolean;
  readonly existingFormat?: null | string;
  readonly fieldErrors?: DeckMetadataFieldErrors;
  readonly onChange?: (next: DeckMetadataValue) => void;
  readonly resetSignal?: number;
  readonly value?: DeckMetadataValue;
}

export interface DeckMetadataValue {
  readonly format: null | string;
  readonly ruleset: RulesetRef;
}

const formatCheckedDate = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  });

const uniqueLabels = (values: readonly (null | string)[]): string[] => {
  const labels = new Set<string>();
  for (const value of values) {
    if (value !== null && value !== "") labels.add(value);
  }
  return [...labels];
};

/**
 * Ruleset and format fields shared by the create form and the deck header.
 * Domain options come from `@pokedojo/types`; the client never imports the
 * decklist-tools catalog.
 */
export function DeckMetadataFields({
  candidateFormats = [],
  className,
  currentWindow,
  defaultFormat,
  defaultRuleset,
  disabled = false,
  existingFormat = null,
  fieldErrors = {},
  onChange,
  resetSignal,
  value,
}: DeckMetadataFieldsProps) {
  const idPrefix = useId();
  const controlled = value !== undefined;
  const fallbackRuleset: RulesetRef = defaultRuleset ?? {
    id: "standard",
    label: KNOWN_RULESET_LABELS.standard,
  };
  const initialKnownId = fallbackRuleset.id.toLowerCase();
  const initialKnown = isKnownRulesetId(initialKnownId);
  const currentLabel = currentWindow.window?.label ?? null;
  const formatOptions = uniqueLabels([currentLabel, ...candidateFormats, existingFormat]);
  const seededFormat =
    defaultFormat === undefined
      ? initialKnownId === "standard"
        ? currentLabel
        : null
      : defaultFormat;
  const seededInOptions = seededFormat === null || seededFormat === "" || formatOptions.includes(seededFormat);

  const [internalRulesetChoice, setInternalRulesetChoice] = useState(
    initialKnown ? initialKnownId : OPEN_RULESET,
  );
  const [internalOpenRulesetId, setInternalOpenRulesetId] = useState(initialKnown ? "" : fallbackRuleset.id);
  const [internalOpenRulesetLabel, setInternalOpenRulesetLabel] = useState(
    initialKnown ? "" : fallbackRuleset.label ?? "",
  );
  const [internalFormatChoice, setInternalFormatChoice] = useState(
    seededInOptions ? seededFormat ?? "" : CUSTOM_FORMAT,
  );
  const [internalCustomFormat, setInternalCustomFormat] = useState(seededInOptions ? "" : seededFormat ?? "");
  const [controlledCustomActive, setControlledCustomActive] = useState(false);
  const lastResetSignalRef = useRef(resetSignal);
  if (controlled && resetSignal !== lastResetSignalRef.current) {
    lastResetSignalRef.current = resetSignal;
    setControlledCustomActive(false);
    setInternalCustomFormat("");
  }

  const valueRulesetId = value?.ruleset.id.toLowerCase() ?? "";
  const valueRulesetKnown = value !== undefined && isKnownRulesetId(valueRulesetId);
  const rulesetChoice = controlled
    ? valueRulesetKnown
      ? valueRulesetId
      : OPEN_RULESET
    : internalRulesetChoice;
  const openRulesetId = controlled
    ? valueRulesetKnown
      ? ""
      : value?.ruleset.id ?? ""
    : internalOpenRulesetId;
  const openRulesetLabel = controlled
    ? valueRulesetKnown
      ? ""
      : value?.ruleset.label ?? ""
    : internalOpenRulesetLabel;
  const controlledFormat = value?.format ?? null;
  const hasControlledFormat = controlled && controlledFormat !== null && controlledFormat !== "";
  const controlledKey = controlled
    ? `${value?.ruleset.id ?? ""}|${value?.ruleset.label ?? ""}|${controlledFormat ?? ""}`
    : "";
  const lastAnchoredRef = useRef(controlledKey);
  if (controlled && controlledKey !== lastAnchoredRef.current) {
    lastAnchoredRef.current = controlledKey;
    setControlledCustomActive(false);
    setInternalCustomFormat("");
  }
  const formatChoice = controlled
    ? controlledCustomActive
      ? CUSTOM_FORMAT
      : hasControlledFormat
        ? formatOptions.includes(controlledFormat)
          ? controlledFormat
          : CUSTOM_FORMAT
        : ""
    : internalFormatChoice;
  const customFormat = controlled
    ? controlledCustomActive
      ? hasControlledFormat && !formatOptions.includes(controlledFormat)
        ? controlledFormat
        : internalCustomFormat
      : hasControlledFormat && !formatOptions.includes(controlledFormat)
        ? controlledFormat
        : ""
    : internalCustomFormat;

  const emit = (
    nextChoice: string,
    nextOpenId: string,
    nextOpenLabel: string,
    nextFormatChoice: string,
    nextCustomFormat: string,
  ) => {
    if (onChange === undefined) return;
    const ruleset =
      nextChoice === OPEN_RULESET
        ? { id: nextOpenId, label: nextOpenLabel }
        : normalizeRulesetRef({ id: nextChoice });
    const nextKnownNonStandard = isKnownRulesetId(nextChoice) && nextChoice !== "standard";
    const rawFormat = nextKnownNonStandard
      ? ""
      : nextFormatChoice === CUSTOM_FORMAT
        ? nextCustomFormat
        : nextFormatChoice;
    const nextFormatValue = rawFormat.trim() === "" ? null : rawFormat.trim();
    lastAnchoredRef.current = `${ruleset.id}|${ruleset.label ?? ""}|${nextFormatValue ?? ""}`;
    onChange({ format: nextFormatValue, ruleset });
  };

  const knownNonStandard = isKnownRulesetId(rulesetChoice) && rulesetChoice !== "standard";
  const formatValue = knownNonStandard ? "" : formatChoice;
  const safeFormatValue =
    formatValue === "" || formatValue === CUSTOM_FORMAT || formatOptions.includes(formatValue)
      ? formatValue
      : "";
  const customFormatVisible = formatChoice === CUSTOM_FORMAT && !knownNonStandard;
  const orphanedRulesetError =
    rulesetChoice === OPEN_RULESET ? undefined : fieldErrors.rulesetId ?? fieldErrors.rulesetLabel;
  const formatDescription = knownNonStandard
    ? "Not available for this ruleset."
    : currentWindow.status === "missing"
      ? "Current format unavailable."
      : currentWindow.status === "stale" && currentWindow.window !== null
        ? `Last checked ${formatCheckedDate(currentWindow.window.fetchedAt)}.`
        : "Advisory set window; never a legality check.";

  const changeRuleset = (next: string) => {
    const currentFormat = safeFormatValue === CUSTOM_FORMAT ? customFormat : safeFormatValue;
    const nextFormat =
      next === OPEN_RULESET
        ? currentFormat.trim() === ""
          ? null
          : currentFormat
        : resetFormatOnRulesetChange(
            rulesetChoice,
            next,
            currentFormat.trim() === "" ? null : currentFormat,
            currentLabel,
          );
    setInternalRulesetChoice(next);
    if (controlled) setControlledCustomActive(false);

    if (nextFormat === null || nextFormat === "") {
      setInternalFormatChoice("");
      setInternalCustomFormat("");
      emit(next, openRulesetId, openRulesetLabel, "", "");
      return;
    }
    if (formatOptions.includes(nextFormat)) {
      setInternalFormatChoice(nextFormat);
      setInternalCustomFormat("");
      emit(next, openRulesetId, openRulesetLabel, nextFormat, "");
      return;
    }
    setInternalFormatChoice(CUSTOM_FORMAT);
    setInternalCustomFormat(nextFormat);
    emit(next, openRulesetId, openRulesetLabel, CUSTOM_FORMAT, nextFormat);
  };

  const changeFormat = (next: string) => {
    if (next === CUSTOM_FORMAT) {
      const seed =
        controlled && safeFormatValue !== "" && safeFormatValue !== CUSTOM_FORMAT
          ? safeFormatValue
          : customFormat;
      setInternalFormatChoice(CUSTOM_FORMAT);
      setInternalCustomFormat(seed);
      if (controlled) setControlledCustomActive(true);
      emit(rulesetChoice, openRulesetId, openRulesetLabel, CUSTOM_FORMAT, seed);
      return;
    }
    setInternalFormatChoice(next);
    if (controlled) setControlledCustomActive(false);
    setInternalCustomFormat("");
    emit(rulesetChoice, openRulesetId, openRulesetLabel, next, "");
  };

  return (
    <div className={className}>
      {orphanedRulesetError !== undefined ? (
        <Callout className="mb-3" title="Couldn't use that ruleset" variant="critical">
          {orphanedRulesetError}
        </Callout>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field htmlFor={`${idPrefix}-ruleset`} label="Ruleset">
          <Select
            disabled={disabled}
            id={`${idPrefix}-ruleset`}
            name="ruleset"
            onChange={(event) => changeRuleset(event.target.value)}
            value={rulesetChoice}
          >
            {KNOWN_RULESET_IDS.map((id) => (
              <option key={id} value={id}>
                {KNOWN_RULESET_LABELS[id]}
              </option>
            ))}
            <option value={OPEN_RULESET}>Other…</option>
          </Select>
        </Field>

        <Field
          description={formatDescription}
          error={customFormatVisible ? undefined : fieldErrors.format}
          htmlFor={`${idPrefix}-format`}
          label="Format"
        >
          <Select
            disabled={disabled || knownNonStandard}
            id={`${idPrefix}-format`}
            name="format"
            onChange={(event) => changeFormat(event.target.value)}
            value={safeFormatValue}
          >
            {currentLabel !== null ? <option value={currentLabel}>{currentLabel} (current)</option> : null}
            {formatOptions
              .filter((label) => label !== currentLabel)
              .map((label) => (
                <option key={label} value={label}>
                  {label === existingFormat ? `${label} (saved)` : label}
                </option>
              ))}
            <option value="">Not set</option>
            <option value={CUSTOM_FORMAT}>Custom…</option>
          </Select>
        </Field>
      </div>

      {rulesetChoice === OPEN_RULESET ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field
            description="Stable across decks, e.g. trial:2024-worlds-rematch."
            error={fieldErrors.rulesetId}
            htmlFor={`${idPrefix}-ruleset-id`}
            label="Ruleset id"
          >
            <Input
              autoCapitalize="none"
              disabled={disabled}
              id={`${idPrefix}-ruleset-id`}
              name="rulesetId"
              onChange={(event) => {
                setInternalOpenRulesetId(event.target.value);
                emit(rulesetChoice, event.target.value, openRulesetLabel, formatChoice, customFormat);
              }}
              placeholder="trial:2024-worlds-rematch"
              required
              value={openRulesetId}
            />
          </Field>
          <Field error={fieldErrors.rulesetLabel} htmlFor={`${idPrefix}-ruleset-label`} label="Display name">
            <Input
              disabled={disabled}
              id={`${idPrefix}-ruleset-label`}
              name="rulesetLabel"
              onChange={(event) => {
                setInternalOpenRulesetLabel(event.target.value);
                emit(rulesetChoice, openRulesetId, event.target.value, formatChoice, customFormat);
              }}
              placeholder="Trainer Trial"
              required
              value={openRulesetLabel}
            />
          </Field>
        </div>
      ) : null}

      {customFormatVisible ? (
        <Field
          className="mt-3"
          description="A BASE-LATEST label, e.g. TEF-30C."
          error={fieldErrors.format}
          htmlFor={`${idPrefix}-custom-format`}
          label="Custom format"
        >
          <Input
            autoCapitalize="characters"
            disabled={disabled}
            id={`${idPrefix}-custom-format`}
            name="customFormat"
            onChange={(event) => {
              setInternalCustomFormat(event.target.value);
              emit(rulesetChoice, openRulesetId, openRulesetLabel, formatChoice, event.target.value);
            }}
            placeholder="TEF-30C"
            required
            value={customFormat}
          />
        </Field>
      ) : null}
    </div>
  );
}
