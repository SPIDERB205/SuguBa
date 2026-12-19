import type { FormEvent } from 'react';
import type { User } from '../types/marketplace';

type AccountSectionProps = {
  token: string;
  user: User | null;
  submitting: boolean;
  registering: boolean;
  onRegisteringChange: (value: boolean) => void;
  name: string;
  onNameChange: (value: string) => void;
  identifier: string;
  onIdentifierChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  loginLoading: boolean;
  onLogin: (event: FormEvent<HTMLFormElement>) => void;
  onLogout: () => void;
  googleClientId?: string;
};

export default function AccountSection({
  token,
  user,
  submitting,
  registering,
  onRegisteringChange,
  name,
  onNameChange,
  identifier,
  onIdentifierChange,
  password,
  onPasswordChange,
  loginLoading,
  onLogin,
  onLogout,
  googleClientId,
}: AccountSectionProps) {
  return (
    <main className="section-block">
      <h3>Mon compte</h3>
      {token ? (
        <p className="session">
          Connecté : {user?.name}{' '}
          <button type="button" disabled={submitting} onClick={onLogout}>Déconnexion</button>
        </p>
      ) : (
        <>
          <form className="login-form" onSubmit={onLogin}>
            <h4>{registering ? 'Créer un compte' : 'Connexion'}</h4>
            {registering && (
              <label className="field">
                Nom
                <input value={name} onChange={(event) => onNameChange(event.target.value)} minLength={2} maxLength={100} required />
              </label>
            )}
            <label className="field">
              {registering ? 'Nom d’utilisateur' : 'Téléphone ou nom d’utilisateur'}
              <input value={identifier} onChange={(event) => onIdentifierChange(event.target.value)} autoComplete="username" required />
            </label>
            <label className="field">
              Mot de passe
              <input type="password" value={password} onChange={(event) => onPasswordChange(event.target.value)} autoComplete={registering ? 'new-password' : 'current-password'} minLength={8} required />
            </label>
            <button type="submit" disabled={loginLoading}>
              {loginLoading ? 'Veuillez patienter…' : registering ? 'Créer mon compte' : 'Se connecter'}
            </button>
            <button type="button" className="text-button" onClick={() => onRegisteringChange(!registering)}>
              {registering ? 'J’ai déjà un compte' : 'Créer un compte'}
            </button>
          </form>
          {googleClientId ? <div id="google-signin" /> : <p className="muted">La connexion Google n’est pas encore configurée.</p>}
        </>
      )}
    </main>
  );
}
