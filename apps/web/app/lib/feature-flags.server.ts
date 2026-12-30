import { InMemoryProvider, OpenFeature } from "@openfeature/server-sdk";

export type FeatureFlag = "academy" | "card-search" | "deck-radar" | "dojo" | "tracker-sync";

const FLAG_DEFINITIONS: Record<string, { defaultVariant: string; disabled: boolean; variants: Record<string, boolean>; }> = {
  "academy": { defaultVariant: "on", disabled: false, variants: { off: false, on: true } },
  "card-search": { defaultVariant: "on", disabled: false, variants: { off: false, on: true } },
  "deck-radar": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
  "dojo": { defaultVariant: "off", disabled: false, variants: { off: false, on: true } },
  "tracker-sync": { defaultVariant: "on", disabled: false, variants: { off: false, on: true } },
};

const provider = new InMemoryProvider(FLAG_DEFINITIONS);
OpenFeature.setProvider(provider);
const client = OpenFeature.getClient();

export interface NavItem {
  flag?: FeatureFlag;
  label: string;
  to: string;
}

export function isDevContext(request?: Request): boolean {
  const environment = process.env.POKEDOJO_ENV;
  if (environment === "dev") return true;
  if (environment === "prod" || environment === "production") return false;
  if (process.env.NODE_ENV === "development") return true;
  if (process.env.NODE_ENV === "production") return false;
  if (request) {
    const url = new URL(request.url);
    if (
      url.hostname === "localhost" ||
      (url.hostname.startsWith("dev.") && url.hostname.split(".").length === 3)
    ) {
      return true;
    }
  }
  return false;
}

export async function isEnabled(flag: FeatureFlag, request?: Request): Promise<boolean> {
  if (isDevContext(request)) return true;
  return client.getBooleanValue(flag, false);
}

export async function requireFlag(flag: FeatureFlag, request: Request): Promise<void> {
  const enabled = await isEnabled(flag, request);
  if (!enabled) {
    // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for route-level 404s
    throw new Response("Not Found", { status: 404 });
  }
}

const NAV_ITEMS: NavItem[] = [
  { flag: "academy", label: "Academy", to: "/academy" },
  { label: "Articles", to: "/articles" },
  { label: "Newsletter", to: "/newsletter" },
  { label: "Toolbelt", to: "/toolbelt" },
  { flag: "dojo", label: "Dojo", to: "/dojo" },
];

export async function getVisibleNavItems(request?: Request): Promise<NavItem[]> {
  const results: NavItem[] = [];
  for (const item of NAV_ITEMS) {
    if (!item.flag || await isEnabled(item.flag, request)) {
      results.push(item);
    }
  }
  return results;
}
