import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {FocusTimer} from './components/FocusTimer';
import './index.css';

// ?focus=Deep%20Work opens only the Pomodoro, for embedding on a Notion page.
const focusBlock = new URLSearchParams(window.location.search).get('focus');

createRoot(document.getElementById('root')!).render(
  focusBlock ? <FocusTimer block={focusBlock.slice(0, 40)} /> : <App />,
);
