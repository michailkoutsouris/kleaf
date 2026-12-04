/*
 * kleaf-mcp: the bridge an agent's MCP client starts over stdio (spec stories
 * 125-135, docs/adr/0005-mcp-bridge-native-relay.md). It relays the client's
 * newline-delimited JSON-RPC messages to the running kleaf over the local
 * connector's Unix socket, <home>/.lm-korvin/agent.sock (LMK_CONNECTOR_DIR
 * overrides the folder), opening each connection with the agent grant's token
 * from LMK_GRANT. The MCP protocol itself is served by the app.
 *
 * It holds no keys and no records, and it never starts kleaf. While the
 * app can't be reached (closed, or its local connector off) or refuses the
 * connection, it answers by itself: the client can start and list the tools,
 * and every call gets the locked error (or the refusal). Each message tries
 * the app again, so a client started before the app needs no restart. When
 * the app goes away, the requests it had not answered get the same answers,
 * so a client never waits on a call that can't come back.
 */
#include <errno.h>
#include <poll.h>
#include <pwd.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <sys/un.h>
#include <unistd.h>

/* TOOLS_LIST, SERVER_INFO and LOCKED_MESSAGE, as JSON, from the app's tool registry. */
#include "kleaf-mcp-generated.h"

#define MAX_LINE (8 * 1024 * 1024)
#define READY_TIMEOUT_MS 5000

static char socket_path[sizeof(((struct sockaddr_un *)0)->sun_path)];
static char hello[512];
static int app = -1;           /* the connection to the app, or -1 */
static char last_out = '\n';   /* the last byte written to stdout */
static char refusal[1024];     /* the app's refusal, as a JSON string, or empty */

/* The requests relayed to the app and not yet answered, each a copy of its line. */
static struct pending { char *line; long length; } *pending;
static size_t pending_count, pending_capacity;
/* The app's output since its last newline: each whole line is checked for the request it answers. */
static char *app_line;
static size_t app_line_used, app_line_capacity;

static int write_all(int fd, const char *data, size_t length) {
  while (length > 0) {
    ssize_t n = write(fd, data, length);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return 0;
    data += n;
    length -= (size_t)n;
  }
  return 1;
}

static void to_client(const char *data, size_t length) {
  if (length == 0) return;
  if (!write_all(STDOUT_FILENO, data, length)) exit(0); /* the client is gone */
  last_out = data[length - 1];
}

/* ── a minimal JSON scanner: just enough to answer a request by its id ───── */

static long skip_space(const char *s, long i, long n) {
  while (i < n && (s[i] == ' ' || s[i] == '\t' || s[i] == '\r' || s[i] == '\n')) i++;
  return i;
}

/* s[i] is the opening quote; returns the index after the closing one, or -1. */
static long skip_string(const char *s, long i, long n) {
  for (i++; i < n; i++) {
    if (s[i] == '\\') i++;
    else if (s[i] == '"') return i + 1;
  }
  return -1;
}

/* Returns the index after the JSON value at s[i], or -1. */
static long skip_value(const char *s, long i, long n) {
  if (i >= n) return -1;
  if (s[i] == '"') return skip_string(s, i, n);
  if (s[i] == '{' || s[i] == '[') {
    int depth = 0;
    while (i < n) {
      if (s[i] == '"') {
        i = skip_string(s, i, n);
        if (i < 0) return -1;
        continue;
      }
      if (s[i] == '{' || s[i] == '[') depth++;
      else if ((s[i] == '}' || s[i] == ']') && --depth == 0) return i + 1;
      i++;
    }
    return -1;
  }
  long j = i;
  while (j < n && !strchr(",}] \t\r\n", s[j])) j++;
  return j > i ? j : -1;
}

/* Finds `key` among the members of the JSON object s[0..n): its raw value. */
static int member(const char *s, long n, const char *key, const char **value, long *length) {
  size_t key_length = strlen(key);
  long i = skip_space(s, 0, n);
  if (i >= n || s[i] != '{') return 0;
  for (i++;;) {
    i = skip_space(s, i, n);
    if (i >= n || s[i] != '"') return 0;
    long key_end = skip_string(s, i, n);
    if (key_end < 0) return 0;
    int match = key_end - i - 2 == (long)key_length && memcmp(s + i + 1, key, key_length) == 0;
    i = skip_space(s, key_end, n);
    if (i >= n || s[i] != ':') return 0;
    i = skip_space(s, i + 1, n);
    long end = skip_value(s, i, n);
    if (end < 0) return 0;
    if (match) {
      *value = s + i;
      *length = end - i;
      return 1;
    }
    i = skip_space(s, end, n);
    if (i >= n || s[i] != ',') return 0;
    i++;
  }
}

static int is(const char *value, long length, const char *literal) {
  return length == (long)strlen(literal) && memcmp(value, literal, (size_t)length) == 0;
}

/* ── answering without the app ──────────────────────────────────────────── */

static void reply(const char *id, long id_length, const char *member_name, const char *body) {
  char head[64];
  int n = snprintf(head, sizeof head, "{\"jsonrpc\":\"2.0\",\"id\":");
  to_client(head, (size_t)n);
  to_client(id, (size_t)id_length);
  n = snprintf(head, sizeof head, ",\"%s\":", member_name);
  to_client(head, (size_t)n);
  to_client(body, strlen(body));
  to_client("}\n", 2);
}

static void answer_offline(const char *line, long n) {
  const char *id, *method, *params, *version;
  long id_length, method_length, params_length, version_length;
  if (!member(line, n, "id", &id, &id_length)) return; /* a notification: nothing to answer */
  if (!(id[0] == '"' || id[0] == '-' || (id[0] >= '0' && id[0] <= '9'))) return;
  if (!member(line, n, "method", &method, &method_length)) return;
  const char *message = refusal[0] ? refusal : LOCKED_MESSAGE;
  char body[4096];

  if (is(method, method_length, "\"initialize\"")) {
    /* The version the client asked for: it is served once the app is reached. */
    if (!(member(line, n, "params", &params, &params_length) &&
          member(params, params_length, "protocolVersion", &version, &version_length) && version[0] == '"' &&
          version_length < 64)) {
      version = "\"2025-06-18\"";
      version_length = (long)strlen(version);
    }
    snprintf(body, sizeof body, "{\"protocolVersion\":%.*s,\"capabilities\":{\"tools\":{}},\"serverInfo\":%s}",
             (int)version_length, version, SERVER_INFO);
    reply(id, id_length, "result", body);
  } else if (is(method, method_length, "\"tools/list\"")) {
    reply(id, id_length, "result", TOOLS_LIST);
  } else if (is(method, method_length, "\"tools/call\"")) {
    snprintf(body, sizeof body, "{\"content\":[{\"type\":\"text\",\"text\":%s}],\"isError\":true}", message);
    reply(id, id_length, "result", body);
  } else if (is(method, method_length, "\"ping\"")) {
    reply(id, id_length, "result", "{}");
  } else {
    snprintf(body, sizeof body, "{\"code\":-32000,\"message\":%s}", message);
    reply(id, id_length, "error", body);
  }
}

/* ── the app ────────────────────────────────────────────────────────────── */

/* A relayed request (it has an id and a method) waits for the app's answer. */
static void remember_request(const char *line, long n) {
  const char *value;
  long length;
  if (!member(line, n, "id", &value, &length) || !member(line, n, "method", &value, &length)) return;
  if (pending_count == pending_capacity) {
    size_t capacity = pending_capacity ? pending_capacity * 2 : 16;
    struct pending *grown = realloc(pending, capacity * sizeof *pending);
    if (!grown) exit(1);
    pending = grown;
    pending_capacity = capacity;
  }
  char *copy = malloc((size_t)n);
  if (!copy) exit(1);
  memcpy(copy, line, (size_t)n);
  pending[pending_count++] = (struct pending){copy, n};
}

/* A line from the app that answers a request (an id and no method) settles it. */
static void settle(const char *line, long n) {
  const char *id, *method, *other;
  long id_length, method_length, other_length;
  if (!member(line, n, "id", &id, &id_length) || member(line, n, "method", &method, &method_length)) return;
  for (size_t i = 0; i < pending_count; i++) {
    if (!member(pending[i].line, pending[i].length, "id", &other, &other_length) || other_length != id_length ||
        memcmp(other, id, (size_t)id_length) != 0)
      continue;
    free(pending[i].line);
    pending[i] = pending[--pending_count];
    return;
  }
}

/* Relays the app's output as it comes, and settles each request a whole line answers. */
static void from_app(const char *data, size_t length) {
  to_client(data, length);
  for (size_t i = 0; i < length; i++) {
    if (data[i] == '\n') {
      settle(app_line, (long)app_line_used);
      app_line_used = 0;
      continue;
    }
    if (app_line_used == app_line_capacity) {
      if (app_line_capacity >= MAX_LINE) continue; /* too long to be an answer worth settling */
      size_t capacity = app_line_capacity ? app_line_capacity * 2 : 64 * 1024;
      char *grown = realloc(app_line, capacity);
      if (!grown) exit(1);
      app_line = grown;
      app_line_capacity = capacity;
    }
    app_line[app_line_used++] = data[i];
  }
}

static void drop_app(void) {
  if (app >= 0) close(app);
  app = -1;
  app_line_used = 0;
  if (last_out != '\n') to_client("\n", 1); /* never leave half a message */
  /* What the app never answered is answered as if it had not been reached. */
  for (size_t i = 0; i < pending_count; i++) {
    answer_offline(pending[i].line, pending[i].length);
    free(pending[i].line);
  }
  pending_count = 0;
}

/*
 * Connects and sends the token. The app answers {"ready":true} once it has
 * checked this process's OS user, or {"refused":"<why>"} and closes.
 */
static void connect_app(void) {
  struct sockaddr_un address;
  memset(&address, 0, sizeof address);
  address.sun_family = AF_UNIX;
  memcpy(address.sun_path, socket_path, strlen(socket_path) + 1);
  int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  if (fd < 0) return;
  if (connect(fd, (struct sockaddr *)&address, sizeof address) != 0 || !write_all(fd, hello, strlen(hello))) {
    close(fd);
    return;
  }
  char answer[1024];
  size_t length = 0;
  while (length < sizeof answer - 1) {
    struct pollfd wait = {fd, POLLIN, 0};
    if (poll(&wait, 1, READY_TIMEOUT_MS) <= 0) break;
    ssize_t got = read(fd, answer + length, 1); /* byte by byte: nothing after the line is consumed */
    if (got <= 0) break;
    if (answer[length++] == '\n') {
      const char *value;
      long value_length;
      if (member(answer, (long)length, "ready", &value, &value_length) && is(value, value_length, "true")) {
        app = fd;
        refusal[0] = '\0';
        return;
      }
      if (member(answer, (long)length, "refused", &value, &value_length) && value[0] == '"' &&
          value_length < (long)sizeof refusal) {
        memcpy(refusal, value, (size_t)value_length);
        refusal[value_length] = '\0';
      }
      break;
    }
  }
  close(fd);
}

static void handle_line(const char *line, long n) {
  if (app < 0) connect_app();
  if (app >= 0) {
    if (write_all(app, line, (size_t)n) && write_all(app, "\n", 1)) {
      remember_request(line, n);
      return;
    }
    drop_app();
  }
  answer_offline(line, n);
}

static void set_paths(void) {
  const char *dir = getenv("LMK_CONNECTOR_DIR");
  char home_dir[sizeof socket_path];
  if (!dir || !*dir) {
    struct passwd *user = getpwuid(getuid());
    if (!user || !user->pw_dir) {
      fprintf(stderr, "kleaf-mcp: this user account has no home folder\n");
      exit(1);
    }
    snprintf(home_dir, sizeof home_dir, "%s/.lm-korvin", user->pw_dir);
    dir = home_dir;
  }
  if ((size_t)snprintf(socket_path, sizeof socket_path, "%s/agent.sock", dir) >= sizeof socket_path) {
    fprintf(stderr, "kleaf-mcp: the connector folder's path is too long\n");
    exit(1);
  }
  /* A token is base64url: anything else is sent as no token, which the app refuses. */
  const char *token = getenv("LMK_GRANT");
  if (!token || strlen(token) > 200 || strspn(token, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-") != strlen(token))
    token = "";
  snprintf(hello, sizeof hello, "{\"token\":\"%s\"}\n", token);
}

int main(void) {
  signal(SIGPIPE, SIG_IGN);
  set_paths();
  size_t capacity = 64 * 1024, used = 0;
  char *input = malloc(capacity);
  char buffer[64 * 1024];
  if (!input) return 1;

  for (;;) {
    struct pollfd fds[2] = {{STDIN_FILENO, POLLIN, 0}, {app, POLLIN, 0}};
    if (poll(fds, app >= 0 ? 2 : 1, -1) < 0) {
      if (errno == EINTR) continue;
      return 1;
    }
    if (app >= 0 && fds[1].revents) {
      ssize_t got = read(app, buffer, sizeof buffer);
      if (got > 0) from_app(buffer, (size_t)got);
      else if (got == 0 || errno != EINTR) drop_app();
    }
    if (!fds[0].revents) continue;
    ssize_t got = read(STDIN_FILENO, buffer, sizeof buffer);
    if (got < 0 && errno == EINTR) continue;
    if (got <= 0) return 0; /* the client closed stdin: exit, as MCP's stdio transport asks */
    if (used + (size_t)got > capacity) {
      if (used + (size_t)got > MAX_LINE) return 1;
      while (capacity < used + (size_t)got) capacity *= 2;
      char *grown = realloc(input, capacity);
      if (!grown) return 1;
      input = grown;
    }
    memcpy(input + used, buffer, (size_t)got);
    used += (size_t)got;
    size_t start = 0;
    for (size_t i = 0; i < used; i++) {
      if (input[i] != '\n') continue;
      if (i > start) handle_line(input + start, (long)(i - start));
      start = i + 1;
    }
    memmove(input, input + start, used - start);
    used -= start;
  }
}
