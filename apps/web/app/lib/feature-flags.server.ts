import { OpenFeature, InMemoryProvider } from "@openfeature/server-sdk";

export type FeatureFlag = "academy" | "gyms" | "card-search";

const FLAG_DEFINITIONS: Record<string, { defaultVariant: string; variants: Record<string, boolean>; disabled: boolean }> = {
  "academy": { defaultVariant: "off", variants: { off: false, on: true }, disabled: false },
  "card-search": { defaultVariant: "off", variants: { off: false, on: true }, disabled: false },
  "gyms": { defaultVariant: "off", variants: { off: false, on: true }, disabled: false },
};

const provider = new InMemoryProvider(FLAG_DEFINITIONS);
OpenFeature.setProvider(provider);
const client = OpenFeature.getClient();

function isDevContext(request?: Request): boolean {
  if (process.env.POKEDOJO_ENV === "dev") return true;
  if (process.env.NODE_ENV === "development") return true;
  if (request) {
    const url = new URL(request.url);
    if (url.hostname === "localhost" || url.hostname.startsWith("dev.")) {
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
    throw new Response("Not Found", { status: 404 });
  }
}

export interface NavItem {
  to: string;
  label: string;
  flag?: FeatureFlag;
}

const NAV_ITEMS: NavItem[] = [
  { flag: "academy", label: "Academy", to: "/academy" },
  { flag: "gyms", label: "Dojo", to: "/gyms" },
  { label: "Glossary", to: "/glossary" },
  { label: "Articles", to: "/articles" },
  { label: "Newsletter", to: "/newsletter" },
  { label: "Toolbelt", to: "/toolbelt" },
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
