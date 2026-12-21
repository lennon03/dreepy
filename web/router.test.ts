import { describe, expect, test } from "bun:test";
import { docImage, docLink, docsPath, fullLoad, parseRoute, settingsPath } from "./router";

describe("router", () => {
  test("paths map to views", () => {
    expect(parseRoute("/")).toEqual({ view: "hub" });
    expect(parseRoute("")).toEqual({ view: "hub" });
    expect(parseRoute("/nothing/here")).toEqual({ view: "hub" });
    expect(parseRoute("/player")).toEqual({ view: "player" });
    expect(parseRoute("/player/")).toEqual({ view: "player" });
    expect(parseRoute("/docs")).toEqual({ view: "docs", page: "index" });
    expect(parseRoute("/docs/")).toEqual({ view: "docs", page: "index" });
    expect(parseRoute("/docs/helper")).toEqual({ view: "docs", page: "helper" });
    expect(parseRoute("/docs/helper?x=1#a")).toEqual({ view: "docs", page: "helper" });
  });
  test("settings paths", () => {
    expect(parseRoute("/settings")).toEqual({ view: "settings", section: null });
    expect(parseRoute("/settings/")).toEqual({ view: "settings", section: null });
    expect(parseRoute("/settings/peq?x=1")).toEqual({ view: "settings", section: "peq" });
    expect(settingsPath(null)).toBe("/settings");
    expect(parseRoute(settingsPath("gear"))).toEqual({ view: "settings", section: "gear" });
  });
  test("the player and the settings load whole", () => {
    expect(fullLoad("/player")).toBe(true);
    expect(fullLoad("/settings/mode")).toBe(true);
    expect(fullLoad("/docs/helper")).toBe(false);
    expect(fullLoad("/")).toBe(false);
  });
  test("docs paths", () => {
    expect(docsPath("index")).toBe("/docs");
    expect(docsPath("helper")).toBe("/docs/helper");
    expect(parseRoute(docsPath("set-by-ear"))).toEqual({ view: "docs", page: "set-by-ear" });
  });
  test("guide links stay in the app, repository files go to GitHub", () => {
    expect(docLink("modes.md")).toEqual({ href: "/docs/modes" });
    expect(docLink("README.md")).toEqual({ href: "/docs" });
    expect(docLink("helper.md#linux")).toEqual({ href: "/docs/helper#linux" });
    expect(docLink("#top")).toEqual({ href: "#top", external: false });
    expect(docLink("../../README.md")).toEqual({ href: "https://github.com/lennon03/dreepy/blob/main/README.md", external: true });
    expect(docLink("../../extension/README.md").href).toBe("https://github.com/lennon03/dreepy/blob/main/extension/README.md");
    expect(docLink("https://example.com")).toEqual({ href: "https://example.com", external: true });
  });
  test("guide images", () => {
    expect(docImage("../screenshots/where-tabs.webp")).toBe("/docs-img/where-tabs.webp");
  });
});
