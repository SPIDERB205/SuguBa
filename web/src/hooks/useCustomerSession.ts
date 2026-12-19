import { useCallback, useRef } from 'react';
import type { FormEvent, Dispatch, SetStateAction } from 'react';
import { ApiError, request } from '../services/api/client';
import type { User, View } from '../types/marketplace';

type LoginResult = { access_token: string; user: User };

type UseCustomerSessionOptions = {
  token: string;
  identifier: string;
  password: string;
  registering: boolean;
  name: string;
  setToken: Dispatch<SetStateAction<string>>;
  setUser: Dispatch<SetStateAction<User | null>>;
  setLoginLoading: Dispatch<SetStateAction<boolean>>;
  setPassword: Dispatch<SetStateAction<string>>;
  setOrdersPage: Dispatch<SetStateAction<number>>;
  setNotice: Dispatch<SetStateAction<string>>;
  setError: Dispatch<SetStateAction<string>>;
  setView: Dispatch<SetStateAction<View>>;
  clearRelatedData: () => void;
};

export function useCustomerSession({
  token, identifier, password, registering, name,
  setToken, setUser, setLoginLoading, setPassword, setOrdersPage,
  setNotice, setError, setView, clearRelatedData,
}: UseCustomerSessionOptions) {
  const sessionToken = useRef('');

  const finishLogin = useCallback((result: LoginResult) => {
    if (result.user.role !== 'CLIENT' && result.user.role !== 'MERCHANT') {
      throw new Error('Utilisez un compte client ou marchand.');
    }
    clearRelatedData();
    sessionToken.current = result.access_token;
    window.localStorage.setItem('suguba.customer.access_token', result.access_token);
    setToken(result.access_token);
    setUser(result.user);
    setOrdersPage(1);
    setPassword('');
    setNotice(`Connecté : ${result.user.name}.`);
  }, [clearRelatedData, setToken, setUser, setOrdersPage, setPassword, setNotice]);

  const requireSession = async () => {
    if (!token) {
      setError('Connectez-vous ou créez un compte pour continuer.');
      setView('account');
      return false;
    }
    try {
      await request('/auth/me', { headers: { Authorization: `Bearer ${token}` } });
      return sessionToken.current === token;
    } catch (err) {
      if (sessionToken.current !== token) return false;
      if (err instanceof ApiError && err.status === 401) {
        sessionToken.current = '';
        window.localStorage.removeItem('suguba.customer.access_token');
        setToken('');
        setUser(null);
        clearRelatedData();
        setView('account');
      }
      setError(err instanceof Error ? err.message : 'Impossible de vérifier la session.');
      return false;
    }
  };

  const login = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginLoading(true);
    setError('');
    try {
      const value = identifier.trim();
      const result = await request<LoginResult>(registering ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify(registering ? { name: name.trim(), username: value, password } : {
          ...(/^[+0-9()\s-]+$/.test(value) ? { phone: value } : { username: value }),
          password,
        }),
      });
      finishLogin(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible.');
    } finally {
      setLoginLoading(false);
    }
  };

  return { sessionToken, finishLogin, requireSession, login };
}
