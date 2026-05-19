/**
 * Interface for the Loops.so API response
 */
export interface LoopsResponse {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * Subscribes a user to the Loops.so mailing list
 */
export async function subscribeToLoops(options: {
  email: string;
  apiKey: string;
  listId?: string;
}): Promise<LoopsResponse> {
  const { email, apiKey, listId } = options;

  try {
    const response = await fetch("https://app.loops.so/api/v1/contacts/update", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        subscribed: true,
        ...(listId ? { mailingLists: { [listId]: true } } : {}),
      }),
    });

    const data = (await response.json()) as any;

    if (!response.ok) {
      return {
        success: false,
        error: data.message || data.error || "Failed to subscribe to mailing list.",
      };
    }

    return { success: true };
  } catch (error) {
    console.error("Loops API error:", error);
    return {
      success: false,
      error: "An unexpected error occurred while connecting to the mailing service.",
    };
  }
}
