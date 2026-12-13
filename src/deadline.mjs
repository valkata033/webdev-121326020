export class DeadlineError extends Error {
  constructor() {
    super('Provider timeout');
    this.name = 'DeadlineError';
  }
}

export async function withDeadline(timeoutMs, work) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new DeadlineError();
      reject(error);
      controller.abort(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([deadline, work(controller.signal)]);
  } finally {
    clearTimeout(timer);
  }
}
