import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { startTheme } from './lib/theme.ts';
import { startLanguage } from './lib/language.ts';

startTheme();
startLanguage();

async function boot(): Promise<void> {
  // The mock API answers /api in development and for screenshots; a production build drops this import.
  if (import.meta.env.VITE_MOCK === '1') await import('./dev/mock.ts');
  const [{ App }, { startSession }] = await Promise.all([import('./app/App.tsx'), import('./client/session.ts')]);
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
  await startSession();
}

void boot();
