import { describe, expect, it } from "vitest";

import { readShellEnv } from "./env";

describe("the shell's environment", () => {
  const env = {
    KLEAF_USER_DATA_DIR: "/tmp/data",
    KLEAF_UPDATE_FEED: "http://127.0.0.1:9/",
    KLEAF_WINDOW_CONTROLS: "custom",
    KLEAF_BACKGROUND_WINDOWS: "1",
  };

  it("honours the test knobs only in a test build", () => {
    expect(readShellEnv(env, true)).toEqual({
      testBuild: true,
      userDataDir: "/tmp/data",
      connectorDir: undefined,
      updateFeed: "http://127.0.0.1:9/",
      customWindowControls: true,
      backgroundWindows: true,
    });
    expect(readShellEnv(env, false)).toEqual({
      testBuild: false,
      userDataDir: "/tmp/data",
      connectorDir: undefined,
      updateFeed: undefined,
      customWindowControls: false,
      backgroundWindows: false,
    });
  });
});
