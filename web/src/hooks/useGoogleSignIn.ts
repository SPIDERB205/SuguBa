import { useEffect } from 'react';
import { request } from '../services/api/client';
import type { User, View } from '../types/marketplace';

type LoginResult = { access_token: string; user: User };

export function useGoogleSignIn(
  view: View,
  token: string,
  googleClientId: string | undefined,
  finishLogin: (result: LoginResult) => void,
  setError: (message: string) => void,
) {
    useEffect(() => {
      if (view !== 'account' || token || !googleClientId) return;
      let active = true;
      const render = () => {
        const element = document.getElementById('google-signin');
        if (!active || !element || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (result) => {
            setError('');
            request<{ access_token: string; user: User }>('/auth/google', {
              method: 'POST', body: JSON.stringify({ idToken: result.credential }),
            }).then(finishLogin).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Connexion Google impossible.'));
          },
        });
        element.replaceChildren();
        window.google.accounts.id.renderButton(element, { theme: 'outline', size: 'large' });
      };
      if (window.google) render();
      else {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.onload = render;
        script.onerror = () => { if (active) setError('Impossible de charger la connexion Google.'); };
        document.head.appendChild(script);
      }
      return () => { active = false; };
    }, [view, token, googleClientId, finishLogin]);
}
