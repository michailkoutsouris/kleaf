/**
 * A queue whose tasks run one after another: each starts once every earlier
 * one has settled, and one failing doesn't stop the next.
 */
export function serialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: () => T | Promise<T>): Promise<T> => {
    const run = tail.then(work);
    tail = run.catch(() => undefined);
    return run;
  };
}
