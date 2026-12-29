let availability: Promise<boolean> | null = null;

const checkAvailability = async (): Promise<boolean> => {
  try {
    const response = await fetch('/api/ai');
    return response.ok && (await response.json()).available === true;
  } catch {
    // A static host has no /api, and answers with a page or an error.
    return false;
  }
};

/** Whether the server has a Gemini key. Everything else works without one. */
export const isAiAvailable = (): Promise<boolean> => (availability ??= checkAvailability());

export const callAi = async <T>(action: string, input: Record<string, unknown>): Promise<T> => {
  const response = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...input }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error ?? 'The AI service is unavailable right now.');
  return data as T;
};
