import { describe, expect, it } from "vitest";
import {
  decideRoute,
  type Phase,
  type RouteDecision,
  validateNext,
} from "../../src/client/routeGuard";

interface Case {
  phase: Phase;
  pathname: string;
  search?: string;
  expected: RouteDecision;
}

const cases: Case[] = [
  // anonymous
  { phase: "anonymous", pathname: "/", expected: { view: "login", redirectTo: "/login" } },
  {
    phase: "anonymous",
    pathname: "/files/a%20b.jpg",
    search: "?x=1",
    expected: {
      view: "login",
      redirectTo: "/login?next=%2Ffiles%2Fa%2520b.jpg%3Fx%3D1",
    },
  },
  {
    phase: "anonymous",
    pathname: "/settings",
    expected: { view: "login", redirectTo: "/login?next=%2Fsettings" },
  },
  {
    phase: "anonymous",
    pathname: "/login",
    search: "?next=%2Fsettings",
    expected: { view: "login", next: "/settings" },
  },
  {
    phase: "anonymous",
    pathname: "/login",
    search: "?next=https%3A%2F%2Fevil.example",
    expected: { view: "login" },
  },
  {
    phase: "anonymous",
    pathname: "/login",
    search: "?next=%2Flogin",
    expected: { view: "login" },
  },

  // must-change
  {
    phase: "must-change",
    pathname: "/files",
    expected: { view: "set-password", redirectTo: "/set-password?next=%2Ffiles" },
  },
  {
    phase: "must-change",
    pathname: "/login",
    search: "?next=%2Fsettings",
    expected: { view: "set-password", redirectTo: "/set-password?next=%2Fsettings" },
  },
  {
    phase: "must-change",
    pathname: "/set-password",
    search: "?next=%2Ffiles%2FPhotos",
    expected: { view: "set-password", next: "/files/Photos" },
  },
  {
    phase: "must-change",
    pathname: "/",
    expected: { view: "set-password", redirectTo: "/set-password" },
  },

  // authed
  { phase: "authed", pathname: "/", expected: { view: "files", redirectTo: "/files" } },
  {
    phase: "authed",
    pathname: "/login",
    search: "?next=%2Fsettings",
    expected: { view: "files", redirectTo: "/settings" },
  },
  {
    phase: "authed",
    pathname: "/login",
    search: "?next=%2F%2Fevil.example",
    expected: { view: "files", redirectTo: "/files" },
  },
  {
    phase: "authed",
    pathname: "/set-password",
    expected: { view: "files", redirectTo: "/files" },
  },
  { phase: "authed", pathname: "/files/Photos", expected: { view: "files" } },
  { phase: "authed", pathname: "/settings", expected: { view: "settings" } },
  { phase: "authed", pathname: "/nonsense", expected: { view: "not-found" } },
];

describe("decideRoute", () => {
  it.each(cases)(
    "$phase $pathname$search -> $expected",
    ({ phase, pathname, search = "", expected }) => {
      expect(decideRoute(phase, pathname, search)).toEqual(expected);
    },
  );

  it("round-trips encoded next through login -> set-password -> target", () => {
    const target = "/files/Photos/a%20b.jpg?x=1";
    const encoded = encodeURIComponent(target);
    const loginSearch = `?next=${encoded}`;

    expect(decideRoute("anonymous", "/login", loginSearch)).toEqual({
      view: "login",
      next: target,
    });
    expect(decideRoute("must-change", "/login", loginSearch)).toEqual({
      view: "set-password",
      redirectTo: `/set-password?next=${encoded}`,
    });
    expect(decideRoute("must-change", "/set-password", `?next=${encoded}`)).toEqual({
      view: "set-password",
      next: target,
    });
    expect(decideRoute("authed", "/set-password", `?next=${encoded}`)).toEqual({
      view: "files",
      redirectTo: target,
    });
  });
});

describe("validateNext", () => {
  it.each([
    ["/files/Photos", "/files/Photos"],
    ["/settings?tab=account", "/settings?tab=account"],
    ["/", "/"],
    [null, undefined],
    ["https://evil.example", undefined],
    ["//evil.example", undefined],
    ["/\\evil", undefined],
    ["/files\r\nX: 1", undefined],
    ["/login", undefined],
    ["/login?next=%2Fsettings", undefined],
    ["/set-password", undefined],
  ])("validateNext(%s) -> %s", (raw, expected) => {
    expect(validateNext(raw)).toBe(expected);
  });
});
