import '@fontsource-variable/geologica/index.css';
import '@fontsource-variable/unbounded/index.css';
import './tokens.css';
import './app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no root element');

Promise.all([window.office.getAppInfo(), window.office.listConnections(), window.office.getOffice()]).then(
  ([info, connections, office]) => { createRoot(root).render(<StrictMode><App info={info} connections={connections} office={office} /></StrictMode>); },
  (error: unknown) => { console.error('The app information is not available:', error); },
);
