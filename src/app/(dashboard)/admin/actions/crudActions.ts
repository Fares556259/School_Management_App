"use server";

/** Older browser bundles must reopen the review workflow before posting an action. */
export async function executeAICommand(_command: unknown) {
  return {
    success: false,
    error: 'CONFIRMATION_REQUIRED',
    message: 'Rouvrez Hnia et confirmez la proposition sur sa carte.',
  };
}
