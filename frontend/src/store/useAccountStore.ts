import { create } from 'zustand';
import { getMe, Me } from '../utils/accountClient';
import { registerAccessExpiredHandler, registerPasswordChangeHandler } from '../utils/apiClient';

// Who is signed in (role, company) and whether a temporary password must be changed before anything else.
// Loaded after the login and when the page opens with a session; cleared at logout.

interface AccountState {
  me: Me | null;
  loading: boolean;
  /** The server answered that the password must be changed (login with a temporary one, or a 403 on any call) */
  mustChangePassword: boolean;
  /** The access period of the company is over (said by /api/me, or by a 403 on any call) */
  accessExpired: boolean;
  load(): Promise<void>;
  /** Asks the server again; true when the company has access */
  recheckAccess(): Promise<boolean>;
  passwordChanged(): void;
  clear(): void;
}

export const useAccountStore = create<AccountState>((set, get) => ({
  me: null,
  loading: false,
  mustChangePassword: false,
  accessExpired: false,
  async load() {
    if (get().loading) return;
    set({ loading: true });
    try {
      const me = await getMe();
      set({ me, mustChangePassword: me.mustChangePassword, accessExpired: !!me.company.accessExpired });
    } catch {
      /* a session that ended is handled by the 401 handler (logout) */
    } finally {
      set({ loading: false });
    }
  },
  async recheckAccess() {
    try {
      const me = await getMe();
      set({ me, mustChangePassword: me.mustChangePassword, accessExpired: !!me.company.accessExpired });
      return !me.company.accessExpired;
    } catch {
      return false;
    }
  },
  passwordChanged() {
    const me = get().me;
    set({ mustChangePassword: false, me: me ? { ...me, mustChangePassword: false } : me });
  },
  clear() {
    set({ me: null, mustChangePassword: false, accessExpired: false, loading: false });
  },
}));

// Any call refused because the password must be changed brings the screen of the change
registerPasswordChangeHandler(() => useAccountStore.setState({ mustChangePassword: true }));
registerAccessExpiredHandler(() => useAccountStore.setState({ accessExpired: true }));
