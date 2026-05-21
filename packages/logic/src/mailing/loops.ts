/**
 * Interface for the Loops.so API response
 */
export interface LoopsResponse {
  error?: string;
  message?: string;
  success: boolean;
}

/**
 * Subscribes a user to the Loops.so mailing list
 */
export async function subscribeToLoops(options: {
  apiKey: string;
  email: string;
  listId?: string;
}): Promise<LoopsResponse> {
  const { apiKey, email, listId } = options;

  try {
    const response = await fetch("https://app.loops.so/api/v1/contacts/update", {
      body: JSON.stringify({
        email,
        subscribed: true,
        ...(listId ? { mailingLists: { [listId]: true } } : {}),
      }),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      method: "PUT",
    });

    const raw: unknown = await response.json();
    const data = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {}; // eslint-disable-line @typescript-eslint/consistent-type-assertions

    if (!response.ok) {
      return {
        error: data.message ?? data.error ?? "Failed to subscribe to mailing list.",
        success: false,
      };
    }

    return { success: true };
  } catch (error) {
    console.error("Loops API error:", error);
    return {
      error: "An unexpected error occurred while connecting to the mailing service.",
      success: false,
    };
  }
}
