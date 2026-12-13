/*
 * The OS user at the other end of a connected Unix socket, for the local
 * connector's peer check (spec story 135). Node cannot read peer credentials,
 * so this small Node-API addon does: SO_PEERCRED on Linux, getpeereid() on
 * macOS. Built for each target by native/build.ts.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <node_api.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <unistd.h>

/* peerUid(fd): the peer's user id, or a thrown error when it can't be read. */
static napi_value peer_uid(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  int32_t fd;
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc < 1 ||
      napi_get_value_int32(env, argv[0], &fd) != napi_ok || fd < 0) {
    napi_throw_type_error(env, NULL, "peerUid needs a socket's file descriptor");
    return NULL;
  }
  uid_t uid;
#ifdef __linux__
  struct ucred cred;
  socklen_t length = sizeof cred;
  int failed = getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &cred, &length) != 0;
  uid = cred.uid;
#else
  gid_t gid;
  int failed = getpeereid(fd, &uid, &gid) != 0;
#endif
  if (failed) {
    napi_throw_error(env, "PEER_UNKNOWN", strerror(errno));
    return NULL;
  }
  napi_value result;
  napi_create_uint32(env, (uint32_t)uid, &result);
  return result;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "peerUid", NAPI_AUTO_LENGTH, peer_uid, NULL, &fn);
  napi_set_named_property(env, exports, "peerUid", fn);
  return exports;
}
