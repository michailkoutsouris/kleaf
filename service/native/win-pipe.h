/*
 * What the bridge (kleaf-mcp.c) and the app's pipe server (agent-pipe.c) share on
 * Windows: the pipe's name, who a token and a pipe belong to, and reads and writes
 * on a pipe handle opened for overlapped I/O (a read and a write on a synchronous
 * handle would wait for each other).
 */
#define WIN32_LEAN_AND_MEAN
#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <sddl.h>
#include <stdio.h>
#include <wchar.h>

/* CONNECTOR_DIR_ENV_W and PIPE_PREFIX_W, written by build.ts. */
#include "kleaf-mcp-generated.h"

#define PIPE_NAME_MAX 256 /* Windows' limit for a pipe's whole name */

/*
 * The pipe's name: one per Windows user, by the user's SID. KLEAF_CONNECTOR_DIR, the
 * override both ends share with macOS and Linux, names another one (the tests' own).
 */
static int pipe_name(wchar_t *out, const wchar_t *user_sid) {
  wchar_t dir[PIPE_NAME_MAX];
  DWORD length = GetEnvironmentVariableW(CONNECTOR_DIR_ENV_W, dir, PIPE_NAME_MAX);
  if (length >= PIPE_NAME_MAX) return 0;
  if (length == 0) return swprintf(out, PIPE_NAME_MAX, PIPE_PREFIX_W L"%ls", user_sid) > 0;
  for (wchar_t *c = dir; *c; c++)
    if (*c == L'\\' || *c == L'/' || *c == L':') *c = L'_';
  return swprintf(out, PIPE_NAME_MAX, PIPE_PREFIX_W L"%ls", dir) > 0;
}

typedef union {
  TOKEN_USER user;
  BYTE bytes[sizeof(TOKEN_USER) + SECURITY_MAX_SID_SIZE];
} user_buffer;

/* The user `token` belongs to, kept in `buffer`, or NULL. */
static PSID token_user(HANDLE token, user_buffer *buffer) {
  DWORD needed;
  return GetTokenInformation(token, TokenUser, buffer, sizeof *buffer, &needed) ? buffer->user.User.Sid : NULL;
}

/* This process's user, kept in `buffer`, or NULL. */
static PSID own_user(user_buffer *buffer) {
  HANDLE token;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return NULL;
  PSID user = token_user(token, buffer);
  CloseHandle(token);
  return user;
}

/* Whether `user` owns the pipe behind `pipe`: a pipe made by anyone else under the name is not kleaf's. */
static int owned_by(HANDLE pipe, PSID user) {
  union {
    SECURITY_DESCRIPTOR descriptor;
    BYTE bytes[512];
  } security;
  DWORD needed;
  PSID owner = NULL;
  BOOL defaulted;
  return GetKernelObjectSecurity(pipe, OWNER_SECURITY_INFORMATION, &security, sizeof security, &needed) &&
         GetSecurityDescriptorOwner(&security, &owner, &defaulted) && owner && EqualSid(owner, user);
}

/* Waits for the operation `io` on `pipe`, cancelling it after `timeout` ms or once `stop` (if any) is set: the bytes moved, or 0. */
static DWORD pipe_wait(HANDLE pipe, OVERLAPPED *io, HANDLE stop, DWORD timeout) {
  HANDLE events[2] = {io->hEvent, stop};
  DWORD moved = 0;
  if (WaitForMultipleObjects(stop ? 2 : 1, events, FALSE, timeout) != WAIT_OBJECT_0) CancelIoEx(pipe, io);
  return GetOverlappedResult(pipe, io, &moved, TRUE) ? moved : 0;
}

/* Reads up to `size` bytes: 0 at the end, on an error, after `timeout` ms or once `stop` is set. `event` is the calling thread's own. */
static DWORD pipe_read(HANDLE pipe, HANDLE event, HANDLE stop, char *data, DWORD size, DWORD timeout) {
  OVERLAPPED io;
  memset(&io, 0, sizeof io);
  io.hEvent = event;
  if (!ReadFile(pipe, data, size, NULL, &io) && GetLastError() != ERROR_IO_PENDING) return 0;
  return pipe_wait(pipe, &io, stop, timeout);
}

/* Writes all of `data`, or returns 0: a reader that takes nothing for `timeout` ms is given up on. */
static int pipe_write(HANDLE pipe, HANDLE event, const char *data, size_t length, DWORD timeout) {
  while (length > 0) {
    OVERLAPPED io;
    memset(&io, 0, sizeof io);
    io.hEvent = event;
    DWORD chunk = length > 65536 ? 65536 : (DWORD)length;
    if (!WriteFile(pipe, data, chunk, NULL, &io) && GetLastError() != ERROR_IO_PENDING) return 0;
    DWORD wrote = pipe_wait(pipe, &io, NULL, timeout);
    if (wrote == 0) return 0;
    data += wrote;
    length -= wrote;
  }
  return 1;
}

/* Writes all of `data` to a standard handle (a pipe, a file or the console). */
static int std_write(HANDLE out, const char *data, size_t length) {
  while (length > 0) {
    DWORD wrote = 0;
    if (!WriteFile(out, data, length > 65536 ? 65536 : (DWORD)length, &wrote, NULL) || wrote == 0) return 0;
    data += wrote;
    length -= wrote;
  }
  return 1;
}
