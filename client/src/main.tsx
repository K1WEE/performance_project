import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { HomeLauncher } from './pages/HomeLauncher';
import { OperatorPage } from './pages/OperatorPage';
import { WallPage } from './pages/WallPage';
import { FloorPage } from './pages/FloorPage';
import { VotePage } from './pages/VotePage';
import { SceneBuilderPage } from './pages/SceneBuilderPage';

function AppRouter() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/operator') return <OperatorPage />;
  if (path === '/wall') return <WallPage />;
  if (path === '/floor') return <FloorPage />;
  if (path === '/vote') return <VotePage />;
  if (path === '/scene-builder') return <SceneBuilderPage />;
  return <HomeLauncher />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppRouter />
  </React.StrictMode>
);
