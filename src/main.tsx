import '@fontsource-variable/big-shoulders';
import '@fontsource-variable/instrument-sans';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SERVER } from './server';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);

// A free server sleeps when nobody uses it. Wake it now, while the front page is being read.
if (SERVER) void fetch(`${SERVER}/api/config`, { cache: 'no-store' }).catch(() => {});
