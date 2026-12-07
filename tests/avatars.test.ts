import { existsSync } from "fs";
import { describe, expect, it } from "vitest";
import { AVATARS, avatarSrc, isJpeg } from "../lib/avatarList";

describe("built-in avatars", () => {
  it("has 40 pictures with unique names, each with its file", () => {
    expect(AVATARS).toHaveLength(40);
    expect(new Set(AVATARS.map((a) => a.slug)).size).toBe(40);
    for (const a of AVATARS) expect(existsSync(`public/avatars/${a.slug}.jpg`), a.slug).toBe(true);
  });
  it("shows the built-in picture, else the upload, else nothing (the star)", () => {
    expect(avatarSrc({ id: "u1", avatarPreset: "zen-frog", avatarUpload: false, avatarVer: 0 })).toBe("/avatars/zen-frog.jpg");
    expect(avatarSrc({ id: "u1", avatarPreset: null, avatarUpload: true, avatarVer: 3 })).toBe("/api/avatar/u1?v=3");
    expect(avatarSrc({ id: "u1", avatarPreset: null, avatarUpload: false, avatarVer: 3 })).toBeNull();
    expect(avatarSrc({ id: "u1", avatarPreset: "not-a-real-one", avatarUpload: false, avatarVer: 0 })).toBeNull();
  });
  it("only accepts JPEG bytes for uploads", () => {
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe(true);
    expect(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0]))).toBe(false);
  });
});
