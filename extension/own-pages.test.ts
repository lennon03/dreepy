import { expect, test } from "bun:test";
import { isOwnPage } from "./own-pages";

test("only Dreepy's own website counts as its own page", () => {
  expect(isOwnPage("https://dreepy-inky.vercel.app/player")).toBe(true);
  for (const u of [undefined, "", "chrome://newtab", "http://localhost:8096/", "http://dreepy-inky.vercel.app/", "https://dreepy-inky.vercel.app.example.com/", "https://example.com/?u=https://dreepy-inky.vercel.app/"])
    expect(isOwnPage(u)).toBe(false);
});
