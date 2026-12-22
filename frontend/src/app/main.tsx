import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '@/app/App';
import { configureLocalMonaco } from '@/utils/monacoSetup';
import '@/styles/index.css';

configureLocalMonaco();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
