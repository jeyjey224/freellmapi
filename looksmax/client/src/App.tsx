import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AppProvider, useApp } from './lib/app';
import { Shell, MockBanner } from './components/Layout';
import { Spinner, ToastProvider } from './components/ui';
import Auth from './pages/Auth';

const Studio = lazy(() => import('./pages/Studio'));
const Face = lazy(() => import('./pages/Face'));
const Roadmap = lazy(() => import('./pages/Roadmap'));
const Grooming = lazy(() => import('./pages/Grooming'));
const Wardrobe = lazy(() => import('./pages/Wardrobe'));
const Tryon = lazy(() => import('./pages/Tryon'));
const Lookbook = lazy(() => import('./pages/Lookbook'));
const Progress = lazy(() => import('./pages/Progress'));
const Lifestyle = lazy(() => import('./pages/Lifestyle'));
const StyleProfile = lazy(() => import('./pages/StyleProfile'));
const Status = lazy(() => import('./pages/Status'));
const Settings = lazy(() => import('./pages/Settings'));

function Guard({ children }: { children: ReactNode }) {
  const { ready, user } = useApp();
  if (!ready) return <div className="grid min-h-[60dvh] place-items-center"><Spinner /></div>;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AppProvider>
      <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<div className="grid min-h-[60dvh] place-items-center"><Spinner /></div>}>
            <Routes>
              <Route path="/login" element={<><MockBanner /><Auth /></>} />
              <Route element={<Guard><Shell /></Guard>}>
                <Route index element={<Studio />} />
                <Route path="face" element={<Face />} />
                <Route path="roadmap" element={<Roadmap />} />
                <Route path="grooming" element={<Grooming />} />
                <Route path="wardrobe" element={<Wardrobe />} />
                <Route path="tryon" element={<Tryon />} />
                <Route path="lookbook" element={<Lookbook />} />
                <Route path="progress" element={<Progress />} />
                <Route path="lifestyle" element={<Lifestyle />} />
                <Route path="style" element={<StyleProfile />} />
                <Route path="status" element={<Status />} />
                <Route path="settings" element={<Settings />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </AppProvider>
  );
}
