// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  appUrl,
  AUTH_END_ROUTE,
  AUTH_START_ROUTE,
  BASE_PATH,
  CHANNEL_TAB_ROUTE,
  engineUrl,
  GRAPH_SCOPES,
  PDFCRAFT_VERSION,
  TAB_ROUTE,
} from "./config";
import { channelOf } from "./teams";

interface Manifest {
  developer: Record<"websiteUrl" | "privacyUrl" | "termsOfUseUrl", string>;
  staticTabs: { contentUrl: string; websiteUrl: string }[];
  configurableTabs: { configurationUrl: string }[];
  validDomains: string[];
  webApplicationInfo: { nestedAppAuthInfo: { redirectUri: string; scopes: string[] }[] };
}

const manifest = JSON.parse(
  readFileSync(new URL("../../teams-app/manifest.json", import.meta.url), "utf8"),
) as Manifest;
const ORIGIN = "https://simardwtf.github.io";

describe("site routes", () => {
  it("live under the project base path", () => {
    expect(BASE_PATH).toBe("/teams-pdfcraft/");
    expect(appUrl(AUTH_START_ROUTE, ORIGIN)).toBe(`${ORIGIN}/teams-pdfcraft/auth-start/`);
    expect(appUrl(AUTH_END_ROUTE, ORIGIN)).toBe(`${ORIGIN}/teams-pdfcraft/auth-end/`);
    expect(appUrl(CHANNEL_TAB_ROUTE, ORIGIN)).toBe(`${ORIGIN}/teams-pdfcraft/tab/?mode=channel`);
    expect(engineUrl(ORIGIN)).toBe(`${ORIGIN}/teams-pdfcraft/pdfcraft/${PDFCRAFT_VERSION}/?host=parent`);
  });
});

describe("teams-app/manifest.json", () => {
  const host = new URL(ORIGIN).host;

  it("points the tabs at the base-path pages the build serves", () => {
    expect(manifest.staticTabs[0]?.contentUrl).toBe(appUrl(TAB_ROUTE, ORIGIN));
    expect(manifest.staticTabs[0]?.websiteUrl).toBe(appUrl(TAB_ROUTE, ORIGIN));
    expect(manifest.configurableTabs[0]?.configurationUrl).toBe(appUrl("config/", ORIGIN));
    expect(manifest.developer.privacyUrl).toBe(appUrl("privacy/", ORIGIN));
    expect(manifest.developer.termsOfUseUrl).toBe(appUrl("terms/", ORIGIN));
    expect(manifest.developer.websiteUrl).toBe(appUrl("", ORIGIN));
  });

  it("declares the NAA broker redirect as the bare origin of a valid domain, with the runtime scopes", () => {
    const naa = manifest.webApplicationInfo.nestedAppAuthInfo[0];
    expect(naa?.redirectUri).toBe(`brk-multihub://${host}`);
    expect(manifest.validDomains).toEqual([host]);
    expect(naa?.scopes).toEqual(GRAPH_SCOPES);
  });
});

describe("channelOf", () => {
  it("uses the channel's host team in shared and private channels", () => {
    expect(
      channelOf({ team: { internalId: "t", groupId: "viewing-team" }, channel: { id: "c", ownerGroupId: "host-team" } }),
    ).toEqual({ groupId: "host-team", channelId: "c" });
  });

  it("falls back to the team group id in standard channels", () => {
    expect(channelOf({ team: { internalId: "t", groupId: "g" }, channel: { id: "c" } })).toEqual({
      groupId: "g",
      channelId: "c",
    });
  });

  it("is null outside a channel", () => {
    expect(channelOf({ team: { internalId: "t", groupId: "g" } })).toBeNull();
  });
});
