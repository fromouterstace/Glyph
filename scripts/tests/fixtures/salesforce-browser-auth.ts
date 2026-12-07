// Test-only Clerk boundary. The shipped application never imports this module.
export function useUser() {
  return { isLoaded: true, isSignedIn: true, user: { id: 'system_admin' } };
}
export function useAuth() {
  return { isLoaded: true, isSignedIn: true, getToken: async () => null };
}
