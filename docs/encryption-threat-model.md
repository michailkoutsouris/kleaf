# What encryption of the business file protects

kleaf encrypts every business file on your computer. This page says
plainly what that protects you from and what it does not, so you can judge
your own risk. It describes the app as it is in this repository today; a
feature that is planned but not in the app yet is marked as such.

## How a business file is protected

- A business file is a folder (`<name>.korvin`). Its database, `business.db`,
  is encrypted with a random 256-bit **data key** in the SQLCipher 4 format:
  each page is encrypted with AES-256 and authenticated with HMAC-SHA512.
  Attachments are rows inside that database, so they are encrypted too. The
  journal (`business.db-wal`) holds encrypted pages, and temporary storage stays
  in memory.
- The data key is never written to disk as it is. `key-envelope.json` holds it
  wrapped with AES-256-GCM once per **key slot** (see below). Anyone who can
  open one slot gets the data key.
- While the business file is unlocked, the data key is in the app's memory.
  Locking drops it and closes the database. The app locks when you choose
  File > Lock, after the idle period (15 minutes unless you change it), when the
  computer sleeps and, on macOS and Windows, when the screen locks.
- A backup is one file: the encrypted database, its key slots (never a device
  unlock) and a checksum.
- The app's one outbound request is its update check, which sends no business
  data ([updates.md](updates.md)), so nothing from the business file is sent
  anywhere by kleaf. Before an update installs, the open business file is
  backed up and locked.

## What encryption protects

- **A stolen disk or computer.** Someone who takes the computer, its disk or
  an old disk you threw away, while kleaf is locked or closed, cannot read
  the records without your passphrase or recovery key.
- **A stolen backup.** A backup on an external drive, a NAS or a folder your
  cloud app syncs is encrypted the same way. Whoever copies it, the cloud
  provider included, sees only encrypted data.
- **Other OS accounts.** Other people with their own account on the same
  computer, and administrators who copy your files, cannot read the business
  file without one of its secrets, whatever the folder permissions are.
- **Quiet changes to the file.** A page changed without the data key fails its
  authentication, so reading it fails with an error instead of returning
  altered records. A backup also carries a checksum, and restore refuses one
  that does not match.

## What encryption does not protect

- **Malware running while the app is unlocked.** A program running under your
  account can read the app's memory, its window or your keystrokes, and with
  them the records, the data key or your passphrase as you type it. Keep the
  operating system updated and do not run software you do not trust.
- **Someone at the unlocked computer.** While the business file is unlocked,
  anyone using the computer sees what you see. Lock the app (File > Lock) or
  the computer when you step away, and keep the idle period short.
- **An agent with a grant sending what it reads online, or changing records.**
  With the local connector on (Settings > Agents, off by default), an agent
  grant lets an AI agent you choose work with the open business file as far as
  the grant's switches go: a new grant reads the catalog and stock levels
  without prices, and you can switch on other areas, prices, and adding and
  changing records. An agent never deletes, and its changes are in History
  under its name, where you can reverse them. Rows and calls are limited, and
  so are changes in a day.
  kleaf itself sends nothing online, but what the agent does with
  what it reads, such as sending it to its own online model, is up to the
  agent and its provider. Grant access only to agents you trust, and revoke
  grants you no longer use.
- **A grant's token in the agent's settings.** The token is shown once and the
  business file keeps only its hash, but the agent's client keeps it in its own
  settings, usually as plain text. Any program running under your account that
  reads it can use the grant while the business file is unlocked and the
  connector is on. Programs of other OS accounts cannot: the connector listens
  only on a socket in a folder of your account (on Windows, on a named pipe that
  only your Windows session can open and that refuses clients from the network)
  and refuses a connection from another account. Revoking the grant or opening another business file makes
  the token useless.
- **Files you export.** PDFs, CSV exports, printouts, email drafts, files you
  save from the app and copies you make with SQLCipher tools are ordinary files.
  kleaf does not encrypt them once they leave the business file.
- **A weak passphrase.** Someone with a copy of the business file or a backup
  can try passphrases on their own computer, with no limit on attempts. The
  passphrase slot makes every guess slow, but a short or common passphrase can
  still be guessed.
- **A revealed database key.** The key shown by Settings > Business file
  security > Reveal database key opens the business file and every copy and
  backup of it, without any passphrase, for good. Changing the passphrase or
  issuing a new recovery key does not change it.
- **Losing every secret.** If you lose the passphrase and the recovery key,
  nobody can open the business file or its backups. There is no back door.
- **Deleting or replacing the file.** Encryption does not stop someone with
  access to your files from deleting the business file, encrypting it for
  ransom or putting an older copy in its place. Keep backups.
- **Copies of memory on disk.** While the business file is unlocked, the
  operating system can write parts of the app's memory to its swap or
  hibernation file. Turn on full-disk encryption (FileVault, BitLocker or LUKS)
  so those are encrypted too.
- **What the files reveal by themselves.** File and folder names, sizes, dates,
  the number of backups and the backup folder's path in `backups.json` are not
  encrypted. Give business files and backups neutral names if their names
  matter.

## Key slots

Each slot wraps the same data key independently. Changing one slot rewraps
only that slot; the database is not re-encrypted and the data key stays the
same. These are the slots the app offers today.

### The passphrase slot

You choose the passphrase when you create the business file. It is stretched
with Argon2id (at least 64 MiB of memory, 3 passes and 4 lanes, the RFC 9106
recommendation, raised until one attempt takes about 0.5 to 1 second on your
computer) and the result unwraps the data key. Every backup carries the
passphrase slot as it was when the backup was written, so an older backup
still opens with the passphrase you had then, even after you change it.

### The recovery key slot

The recovery key is a printed 256-bit secret, shown once when you create the
business file. It opens the business file and its backups when the passphrase
is lost, and it can set a new passphrase. It cannot be guessed, but anyone who
finds the printout can use it: keep it away from the computer and the backups.
Issuing a new recovery key (Settings > Business file security) retires the old
one for the business file, but backups written before then still open with the
old key.

### The keyring slot

"Remember on this computer" (Settings > Business file security, Linux only)
adds this slot after you type the passphrase. It wraps the data key with a
key derived (HKDF-SHA256) from a random 256-bit secret that your desktop
keyring keeps, encrypted by Electron's `safeStorage`. It is offered only when
a real keyring (GNOME Keyring or KWallet) answers, never Chromium's built-in
fallback key. It trades some protection for speed: anyone who can use your
desktop session, and any program you run in it, can open the business file
without the passphrase. kleaf tries the keyring only when it starts;
after a lock it asks for the passphrase. The slot stays on that computer and
is never written into backups, so backups still open only with the
passphrase or the recovery key. Turning it off removes the slot, then the
keyring entry. Leave it off on shared or untrusted computers.

### Device unlock

Touch ID or the macOS password and Windows Hello are not offered yet. When
they arrive, their slot will stay on that computer and never be written into
backups, and this page will describe what each one protects.

## Habits that keep the protection meaningful

- Use a long passphrase that you use nowhere else.
- Print the recovery key and keep it somewhere safe, apart from the computer
  and the backups.
- Turn on full-disk encryption and lock the computer when you leave it.
- Keep backups in a second place, and test a restore now and then.
- Keep the update check on and choose Restart to update when it offers a new
  version ([docs/updates.md](updates.md)); with the check off, install new
  releases yourself.

Found a way around any of this? Report it privately as described in
[SECURITY.md](../SECURITY.md).
