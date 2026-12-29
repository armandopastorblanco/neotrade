// Read once at load: the sign-in client clears the URL hash as soon as it starts.
export const openedFromRecoveryLink =
  typeof window !== "undefined" && window.location.hash.includes("type=recovery");
