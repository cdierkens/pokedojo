import { Button, Callout, ConfirmDialog, CopyButton, EmptyState, Field, Input, Panel } from "@pokedojo/ui";
import { MonitorSmartphone, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useFetcher } from "react-router";

import type { ConnectActionData, MintSucceeded, TrackerConnectLoaderData, TrackerDeviceRow } from "./connect-actions";

export const SAVE_WARNING = "You won't see this again. If you lose it, revoke and add the device again.";

const formatDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const formatHour = (ms: number) => `${new Date(ms).toISOString().slice(0, 13).replace("T", " ")}:00 UTC`;

export function TrackerConnectPage({ devices, maxDevices, signedIn }: TrackerConnectLoaderData) {
  return (
    <div className="container mx-auto max-w-2xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Connect PTCGL Tracker</h1>
      {signedIn ? (
        <>
          <p className="mt-2 text-content-secondary">
            Add a device to get a config for PTCGL Tracker. Battle logs it sends are saved to your account.
          </p>
          <AddDeviceForm atLimit={devices.length >= maxDevices} maxDevices={maxDevices} />
          <section className="mt-8">
            <h2 className="text-xl font-semibold">Connected devices</h2>
            {devices.length === 0 ? (
              <EmptyState
                className="mt-4"
                description="Add a device above to start syncing battle logs."
                icon={<MonitorSmartphone aria-hidden="true" className="h-6 w-6" />}
                title="No devices connected"
              />
            ) : (
              <ul className="mt-4 space-y-3">
                {devices.map((device) => (
                  <DeviceItem device={device} key={device.id} />
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <Callout className="mt-6" title="Sign in to connect PTCGL Tracker" variant="info">
          Tracker tokens belong to a signed-in account.{" "}
          <Link className="text-brand hover:underline" to="/account">
            Sign in on your account page
          </Link>{" "}
          first.
        </Callout>
      )}
    </div>
  );
}

function AddDeviceForm({ atLimit, maxDevices }: { readonly atLimit: boolean; readonly maxDevices: number }) {
  const fetcher = useFetcher<ConnectActionData>();
  const [label, setLabel] = useState("");
  const pending = fetcher.state !== "idle";
  const result = fetcher.data;
  const minted = result?.ok === true && result.intent === "mint" ? result : null;
  const failure = result?.ok === false ? result : null;

  useEffect(() => {
    if (result?.ok === true && result.intent === "mint") setLabel("");
  }, [result]);

  return (
    <Panel className="mt-6">
      <fetcher.Form className="space-y-3" method="post">
        <Input name="intent" type="hidden" value="mint" />
        <Field
          description="A name you'll recognise later, like “Gaming PC”."
          error={failure?.reason === "invalid" ? failure.message : undefined}
          htmlFor="tracker-device-label"
          label="Device label"
        >
          <Input
            disabled={atLimit || pending}
            id="tracker-device-label"
            maxLength={40}
            name="label"
            onChange={(event) => setLabel(event.target.value)}
            required
            value={label}
          />
        </Field>
        <Button disabled={atLimit} isLoading={pending} type="submit">
          <Plus aria-hidden="true" className="mr-2 h-4 w-4" />
          Add device
        </Button>
        {atLimit ? (
          <Callout variant="info">
            You've connected the maximum of {maxDevices} devices. Revoke one to add another.
          </Callout>
        ) : null}
        {failure !== null && failure.reason !== "invalid" ? (
          <Callout title="Couldn't add the device" variant="critical">
            {failure.message}
          </Callout>
        ) : null}
      </fetcher.Form>
      {minted !== null ? <MintedConfig minted={minted} /> : null}
    </Panel>
  );
}

function DeviceItem({ device }: { readonly device: TrackerDeviceRow }) {
  const fetcher = useFetcher<ConnectActionData>();
  const [confirming, setConfirming] = useState(false);
  const failure = fetcher.data?.ok === false ? fetcher.data : null;
  const lastUsed = device.lastUsedAt === null ? "never" : formatHour(device.lastUsedAt);

  return (
    <li className="rounded-lg border border-border bg-surface-raised p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-medium text-content-primary">{device.label}</p>
          <p className="text-sm text-content-subtle">
            Added {formatDay(device.createdAt)} · Last used {lastUsed}
          </p>
        </div>
        <Button
          aria-label={`Revoke ${device.label}`}
          isLoading={fetcher.state !== "idle"}
          onClick={() => setConfirming(true)}
          size="sm"
          type="button"
          variant="outline"
        >
          <Trash2 aria-hidden="true" className="mr-2 h-4 w-4" />
          Revoke
        </Button>
      </div>
      {failure !== null ? (
        <Callout className="mt-3" variant="critical">
          {failure.message}
        </Callout>
      ) : null}
      <ConfirmDialog
        confirmLabel="Revoke"
        description="PTCGL Tracker on this device will stop syncing. Logs already received stay in your account."
        destructive
        onConfirm={() => {
          setConfirming(false);
          void fetcher.submit({ id: device.id, intent: "revoke" }, { method: "post" });
        }}
        onOpenChange={setConfirming}
        open={confirming}
        title={`Revoke ${device.label}?`}
      />
    </li>
  );
}

function MintedConfig({ minted }: { readonly minted: MintSucceeded }) {
  const [shown, setShown] = useState(false);
  const json = JSON.stringify(minted.config, null, 2);

  return (
    <div className="mt-6 space-y-3">
      <Callout title={`Config for ${minted.label}`} variant="caution">
        {SAVE_WARNING}
      </Callout>
      <p className="text-sm text-content-secondary">
        In PTCGL Tracker, add a destination and paste this config.
      </p>
      <div className="flex flex-wrap gap-3">
        <CopyButton failedLabel="Copy failed" label="Copy config" value={json} variant="brand" />
        <Button aria-expanded={shown} onClick={() => setShown((open) => !open)} size="sm" type="button" variant="ghost">
          {shown ? "Hide" : "Show"}
        </Button>
      </div>
      {shown ? (
        <pre
          className="overflow-x-auto rounded-md border border-border bg-surface-sunken p-3 text-xs text-content-primary"
          data-testid="tracker-config"
        >
          {json}
        </pre>
      ) : null}
      {minted.httpsWarning ? (
        <Callout variant="caution">
          PTCGL Tracker only accepts https destination URLs, so this config is for local testing only. The tracker
          won't accept it.
        </Callout>
      ) : null}
    </div>
  );
}
