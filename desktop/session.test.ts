import { afterEach, expect, it, vi } from "vitest";

vi.mock("./dialogs", () => ({}));
vi.mock("./windows", () => ({}));

import type { ServiceCall } from "./reply";
import { createSession } from "./session";

afterEach(() => vi.useRealTimers());

const session = (call: ServiceCall) => createSession({ call, idleLock: { disarm: vi.fn() } } as never);

it("quits once the lock and its backup are done", async () => {
  let locked!: () => void;
  const quitting = vi.fn();
  void session((() => new Promise((settle) => (locked = () => settle({ status: 200, body: null } as never)))) as ServiceCall).closeToQuit().then(quitting);
  await vi.waitFor(() => expect(locked).toBeDefined());
  expect(quitting).not.toHaveBeenCalled();
  locked();
  await vi.waitFor(() => expect(quitting).toHaveBeenCalled());
});

it("quits in the end when the backup's drive never answers", async () => {
  vi.useFakeTimers();
  const quitting = vi.fn();
  void session((() => new Promise(() => undefined)) as ServiceCall).closeToQuit().then(quitting);
  await vi.advanceTimersByTimeAsync(9 * 60_000);
  expect(quitting).not.toHaveBeenCalled(); // a slow drive gets its time
  await vi.advanceTimersByTimeAsync(60_000);
  expect(quitting).toHaveBeenCalled();
});
