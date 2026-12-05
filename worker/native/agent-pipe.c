/*
 * agent-pipe: the app's end of the local connector on Windows
 * (docs/adr/0005-mcp-bridge-native-relay.md, spec story 135). Node can neither
 * set a named pipe's security nor tell who connected to one, so the local
 * service starts this program and talks to it over its standard input and
 * output, which nothing else can reach.
 *
 * It listens on one named pipe that only this Windows logon session may open
 * (other accounts, and this account signed in from elsewhere, are refused by
 * the pipe's security descriptor) and that refuses every client from the
 * network. It checks each client's user before it reads a byte from it. It
 * holds no keys and no records: it passes lines, which are the bridge's hello
 * and then MCP messages.
 *
 * To the app, one line each:   ready <pipe name>   once it listens
 *                              <id>+               a client of this user connected
 *                              <id>:<line>         a line the client sent
 *                              <id>-               the client is gone
 * From the app:                <id>:<line>         a line for the client
 *                              <id>-               close the client
 *
 * It exits when the app closes its standard input, and when the pipe can't be
 * made or kept as described: there is no other channel to fall back to.
 */
#include "win-pipe.h"

#include <stdlib.h>
#include <string.h>

/* OTHER_USER_MESSAGE, as JSON, from the app's own wording. */
#include "kleaf-mcp-generated.h"

#define MAX_LINE (8 * 1024 * 1024)
#define MAX_CLIENTS 64
#define WRITE_TIMEOUT_MS 10000

/* A connected client of this user. `pipe` is NULL in a free slot. */
struct client {
  HANDLE pipe, stop; /* `stop` is set to make its thread close it */
  unsigned id;
};
static struct client clients[MAX_CLIENTS];
static unsigned next_id = 1;
static CRITICAL_SECTION table;  /* guards `clients` and a write to a client */
static CRITICAL_SECTION output; /* one whole line at a time to the app */
static HANDLE out;
static user_buffer self;

static __declspec(noreturn) void fail(const char *what) {
  fprintf(stderr, "agent-pipe: %s (Windows error %lu)\n", what, GetLastError());
  exit(2);
}

static void to_app(unsigned id, char op, const char *line, size_t length) {
  char head[16];
  int n = snprintf(head, sizeof head, "%u%c", id, op);
  EnterCriticalSection(&output);
  if (!std_write(out, head, (size_t)n) || !std_write(out, line, length) || !std_write(out, "\n", 1)) ExitProcess(0); /* the app is gone */
  LeaveCriticalSection(&output);
}

/* One thread per client: passes the lines it sends, and is the one that closes it. */
static DWORD WINAPI serve_client(LPVOID slot) {
  struct client *client = slot;
  HANDLE event = CreateEventW(NULL, TRUE, FALSE, NULL);
  size_t capacity = 64 * 1024, used = 0;
  char *line = malloc(capacity);
  char buffer[16 * 1024];
  if (!event || !line) ExitProcess(1);
  to_app(client->id, '+', "", 0);
  for (int reading = 1; reading;) {
    DWORD got = pipe_read(client->pipe, event, client->stop, buffer, sizeof buffer, INFINITE);
    if (got == 0) break;
    for (DWORD i = 0; i < got; i++) {
      if (buffer[i] == '\n') {
        to_app(client->id, ':', line, used);
        used = 0;
        continue;
      }
      if (used == capacity) {
        if (capacity >= MAX_LINE) reading = 0; /* no message is this long */
        else if (!(line = realloc(line, capacity *= 2))) ExitProcess(1);
      }
      if (!reading) break;
      line[used++] = buffer[i];
    }
  }
  EnterCriticalSection(&table);
  unsigned id = client->id;
  CloseHandle(client->pipe);
  CloseHandle(client->stop);
  client->pipe = NULL;
  LeaveCriticalSection(&table);
  to_app(id, '-', "", 0);
  free(line);
  CloseHandle(event);
  return 0;
}

/* A line from the app: `line[length]` is its newline. */
static void from_app(const char *line, size_t length, HANDLE event) {
  unsigned id = 0;
  size_t i = 0;
  while (i < length && line[i] >= '0' && line[i] <= '9') id = id * 10 + (unsigned)(line[i++] - '0');
  if (i == 0 || i == length) return;
  char op = line[i++];
  EnterCriticalSection(&table);
  for (int k = 0; k < MAX_CLIENTS; k++) {
    struct client *client = &clients[k];
    if (!client->pipe || client->id != id) continue;
    if (WaitForSingleObject(client->stop, 0) == WAIT_OBJECT_0) continue; /* let go already: no second wait on it */
    /* A client that stopped reading is let go, as is one the app closes. */
    if (op != ':' || !pipe_write(client->pipe, event, line + i, length - i + 1, WRITE_TIMEOUT_MS)) SetEvent(client->stop);
  }
  LeaveCriticalSection(&table);
}

/* The app's lines, until it closes this program's standard input. */
static DWORD WINAPI read_app(LPVOID unused) {
  (void)unused;
  HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
  HANDLE event = CreateEventW(NULL, TRUE, FALSE, NULL);
  size_t capacity = 128 * 1024, used = 0;
  char *input = malloc(capacity);
  if (!event || !input) ExitProcess(1);
  for (;;) {
    if (capacity - used < 64 * 1024) {
      if (capacity > 2 * MAX_LINE || !(input = realloc(input, capacity *= 2))) ExitProcess(1);
    }
    DWORD got = 0;
    if (!ReadFile(in, input + used, 64 * 1024, &got, NULL) || got == 0) ExitProcess(0); /* the app turned the connector off, or is gone */
    used += got;
    size_t start = 0;
    for (size_t i = used - got; i < used; i++) {
      if (input[i] != '\n') continue;
      from_app(input + start, i - start, event);
      start = i + 1;
    }
    memmove(input, input + start, used - start);
    used -= start;
  }
}

/*
 * Whether the client at the other end of `pipe` is this user. The pipe's
 * security descriptor already keeps other accounts out; this is the app's own
 * check on top of it. Anything that can't be read counts as another user.
 */
static int same_user(HANDLE pipe) {
  user_buffer peer;
  HANDLE token = NULL;
  if (!ImpersonateNamedPipeClient(pipe)) return 0;
  BOOL opened = OpenThreadToken(GetCurrentThread(), TOKEN_QUERY, TRUE, &token);
  if (!RevertToSelf()) ExitProcess(3); /* never carry on as someone else */
  if (!opened) return 0;
  PSID user = token_user(token, &peer);
  int same = user && EqualSid(user, self.user.User.Sid);
  CloseHandle(token);
  return same;
}

static void admit(HANDLE pipe, HANDLE event) {
  if (!same_user(pipe)) {
    /* Told why, with nothing read from it. */
    static const char refused[] = "{\"refused\":" OTHER_USER_MESSAGE "}\n";
    pipe_write(pipe, event, refused, sizeof refused - 1, 2000);
    CloseHandle(pipe);
    return;
  }
  HANDLE stop = CreateEventW(NULL, TRUE, FALSE, NULL);
  struct client *slot = NULL;
  EnterCriticalSection(&table);
  for (int k = 0; stop && k < MAX_CLIENTS && !slot; k++)
    if (!clients[k].pipe) slot = &clients[k];
  if (slot) {
    slot->pipe = pipe;
    slot->stop = stop;
    slot->id = next_id++;
  }
  LeaveCriticalSection(&table);
  HANDLE thread = slot ? CreateThread(NULL, 0, serve_client, slot, 0, NULL) : NULL;
  if (thread) {
    CloseHandle(thread);
    return;
  }
  /* Too many clients at once, or no thread for this one. */
  EnterCriticalSection(&table);
  if (slot) slot->pipe = NULL;
  LeaveCriticalSection(&table);
  CloseHandle(pipe);
  if (stop) CloseHandle(stop);
}

static HANDLE new_instance(const wchar_t *name, SECURITY_ATTRIBUTES *security, DWORD first) {
  return CreateNamedPipeW(name, PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | first,
                          PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                          PIPE_UNLIMITED_INSTANCES, 64 * 1024, 64 * 1024, 0, security);
}

int main(void) {
  out = GetStdHandle(STD_OUTPUT_HANDLE);
  InitializeCriticalSection(&table);
  InitializeCriticalSection(&output);

  /* This user, and this logon session: the SID Windows gives each sign-in. */
  union {
    TOKEN_GROUPS groups;
    BYTE bytes[sizeof(TOKEN_GROUPS) + SECURITY_MAX_SID_SIZE];
  } logon;
  HANDLE token;
  DWORD needed;
  wchar_t *user_sid, *logon_sid;
  if (!own_user(&self) || !ConvertSidToStringSidW(self.user.User.Sid, &user_sid)) fail("this process's user could not be read");
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token) ||
      !GetTokenInformation(token, TokenLogonSid, &logon, sizeof logon, &needed) || logon.groups.GroupCount < 1 ||
      !ConvertSidToStringSidW(logon.groups.Groups[0].Sid, &logon_sid))
    fail("this Windows session has no logon SID to keep the pipe to");
  CloseHandle(token);

  /*
   * Owned by this user. Only this logon session may open it or add to it, and
   * the owner's usual right to rewrite these rules is taken away (OW).
   */
  wchar_t name[PIPE_NAME_MAX], sddl[512];
  SECURITY_ATTRIBUTES security = {sizeof security, NULL, FALSE};
  if (!pipe_name(name, user_sid)) fail("the pipe's name is too long");
#ifdef KLEAF_TEST_OPEN_PIPE
  /* The tests' build only (tests/local/native-setup.ts): anyone may open it, so the user check is all that stands. */
  (void)logon_sid;
  if (swprintf(sddl, 512, L"O:%lsD:P(A;;FRFW;;;WD)", user_sid) < 0) fail("the pipe's security could not be written");
#else
  if (swprintf(sddl, 512, L"O:%lsD:P(A;;FRFW;;;%ls)(A;;RC;;;OW)", user_sid, logon_sid) < 0) fail("the pipe's security could not be written");
#endif
  if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, SDDL_REVISION_1, &security.lpSecurityDescriptor, NULL))
    fail("the pipe's security could not be built");

  /*
   * The first instance fails if anything else already holds the name. A client that has not yet
   * let go of the last run's pipe holds it for a moment, so that refusal is waited out for 2s.
   */
  HANDLE listening = INVALID_HANDLE_VALUE;
  for (int waited = 0; listening == INVALID_HANDLE_VALUE; waited += 100) {
    listening = new_instance(name, &security, FILE_FLAG_FIRST_PIPE_INSTANCE);
    if (listening != INVALID_HANDLE_VALUE) break;
    if (GetLastError() != ERROR_ACCESS_DENIED) fail("the pipe could not be created");
    if (waited >= 2000) fail("the pipe could not be created: another program holds its name");
    Sleep(100);
  }
  if (!owned_by(listening, self.user.User.Sid)) fail("the pipe is not this user's");
  HANDLE event = CreateEventW(NULL, TRUE, FALSE, NULL);
  if (!event) fail("no event for the pipe");

  char ready[8 + PIPE_NAME_MAX * 4] = "ready ";
  int length = WideCharToMultiByte(CP_UTF8, 0, name, -1, ready + 6, (int)sizeof ready - 8, NULL, NULL);
  if (length <= 0) fail("the pipe's name could not be written");
  ready[6 + length - 1] = '\n';
  if (!std_write(out, ready, (size_t)(6 + length))) return 0;
  if (!CreateThread(NULL, 0, read_app, NULL, 0, NULL)) fail("no thread for the app's lines");

  for (;;) {
    OVERLAPPED io;
    DWORD ignored;
    memset(&io, 0, sizeof io);
    io.hEvent = event;
    int connected = ConnectNamedPipe(listening, &io) || GetLastError() == ERROR_PIPE_CONNECTED ||
                    (GetLastError() == ERROR_IO_PENDING && GetOverlappedResult(listening, &io, &ignored, TRUE));
    /* The next instance exists before this one can close: the name is never free for another program to take. */
    HANDLE client = listening;
    listening = new_instance(name, &security, 0);
    if (listening == INVALID_HANDLE_VALUE) fail("the pipe could not be kept");
    if (connected) {
      admit(client, event);
    } else {
      CloseHandle(client); /* a client that left before it was seen */
      Sleep(20);
    }
  }
}
