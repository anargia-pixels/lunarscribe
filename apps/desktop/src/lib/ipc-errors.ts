/** Electron prefixes main-process errors with the IPC channel; keep the message. */
export function withoutIpcPrefix(message: string) {
  return message.replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/u,
    "",
  );
}

/** Rethrows a rejected IPC call with only its own message, for dialogs that show it. */
export function rethrowWithoutIpcPrefix(error: Error): never {
  throw new Error(withoutIpcPrefix(error.message), { cause: error });
}
