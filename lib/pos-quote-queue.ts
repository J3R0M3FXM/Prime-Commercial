export function createPosQuoteQueue<Input, Output>(execute: (input: Input) => Promise<Output>) {
  let running = false;
  let pending: { input: Input; resolve: (value: Output | undefined) => void; reject: (error: unknown) => void } | undefined;
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (pending) {
        const request = pending;
        pending = undefined;
        try { request.resolve(await execute(request.input)); }
        catch (error) { request.reject(error); }
      }
    } finally { running = false; }
  }
  return (input: Input): Promise<Output | undefined> => new Promise((resolve, reject) => {
    pending?.resolve(undefined);
    pending = { input, resolve, reject };
    void drain();
  });
}
