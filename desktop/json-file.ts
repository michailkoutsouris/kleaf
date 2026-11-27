// A small JSON settings file in the user-data folder. Each save writes a
// temporary file, flushes it and renames it over the old one, so a save cut
// short never leaves half a file (which would read as empty and, for example,
// turn a switched-off update check back on). Saves run one after another, so a
// read-modify-write never loses another save's field.
import { readFile, rename, writeFile } from "node:fs/promises";

export function createJsonFile<T extends object>(file: string) {
  let saving: Promise<unknown> = Promise.resolve();

  async function read(): Promise<T> {
    try {
      return JSON.parse(await readFile(file, "utf8")) ?? ({} as T);
    } catch {
      return {} as T;
    }
  }

  /** Runs `save` after every earlier one; one failing doesn't stop the next. */
  function queue(save: () => Promise<void>) {
    const done = saving.then(save, save);
    saving = done.catch(() => {});
    return done;
  }

  const replace = async (value: T) => {
    await writeFile(`${file}.tmp`, JSON.stringify(value, null, 2), { mode: 0o600, flush: true });
    await rename(`${file}.tmp`, file);
  };

  return {
    read,
    /** Replaces the whole file. */
    write: (value: T) => queue(() => replace(value)),
    /** Merges `change` into what the file holds. */
    update: (change: Partial<T>) => queue(async () => replace({ ...(await read()), ...change })),
  };
}
