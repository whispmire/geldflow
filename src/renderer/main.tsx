import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

window.addEventListener('error', (e) => console.error('UI error', e.error));
createRoot(document.getElementById('root')!).render(<App />);
